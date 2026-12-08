import type { Config, Context } from '@netlify/functions';
import { choice, noul, TypeSafeClient } from '@typesafe-ai/sdk';
import OpenAI from 'openai';
import type { ApiErrorResponse } from '../../src/shared/types';
import { type AuditRepo, createAuditRepo } from '../lib/audit-repo';
import { getEnv as defaultGetEnv } from '../lib/env';
import { createFallbackStore } from '../lib/fallback-store';
import { timingSafeStringEqual } from '../lib/security';

export interface OpenAILikeClient {
  chat: {
    completions: {
      create: (args: any) => Promise<any>;
    };
  };
}

export interface TypeSafeLikeClient {
  systemOne: (request: any, options?: any) => Promise<{
    answers: Record<string, any>;
    model?: string;
  }>;
}

export const MAX_AI_ASSIST_RUNS = 30;

export interface AiAssistDeps {
  repo?: AuditRepo;
  auditRepo?: AuditRepo;
  getEnv?: (key: string) => string | undefined;
  createOpenAI?: () => OpenAILikeClient;
  createTypeSafe?: () => TypeSafeLikeClient;
  maxRuns?: number;
}

const JEV_TRIAGE_REASONS: Record<string, string> = {
  PRODUCTION_BLOCKER:
    'Active outage or critical blocker that directly breaks this week’s Weekly Goal — swap into Today’s 3.',
  WEEKLY_GOAL_CRITICAL:
    'Directly required to hit this week’s Weekly Goal before deadline — worth swapping into Today’s 3.',
  SCOPE_CREEP:
    'New feature or expansion outside this week’s Weekly Goal — park safely in the Icebox.',
  BUSYWORK_POLISH:
    'Low-leverage polish or refactoring that can wait without hurting this week’s Weekly Goal.',
  CAN_WAIT_TOMORROW:
    'Useful task, but safely deferrable to tomorrow so today’s top 3 stay protected.',
};

function errorResponse(status: number, body: ApiErrorResponse): Response {
  return Response.json(body, { status });
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; code?: unknown; status?: unknown; message?: unknown };
  return (
    e.name === 'AbortError' ||
    e.name === 'APIConnectionTimeoutError' ||
    e.code === 'ETIMEDOUT' ||
    e.status === 408 ||
    e.status === 504 ||
    (typeof e.message === 'string' && /timeout|timed out|abort/i.test(e.message))
  );
}

export function extractJsonContent(raw: string): unknown {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced && fenced[1]) cleaned = fenced[1].trim();
  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  let start = -1;
  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) start = firstBrace;
  else if (firstBracket !== -1) start = firstBracket;
  if (start > 0) cleaned = cleaned.slice(start);
  try {
    return JSON.parse(cleaned);
  } catch {
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (end > 0) return JSON.parse(cleaned.slice(0, end + 1));
    throw new Error('Unparseable JSON');
  }
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const t = value.trim();
  return t ? t.slice(0, max) : undefined;
}

function textList(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const v of value.slice(0, maxItems)) {
    const t = text(v, maxLen);
    if (t) out.push(t);
  }
  return out;
}

interface ModeSpec {
  system: string;
  user: unknown;
  schema: Record<string, unknown>;
  schemaName: string;
  normalize: (parsed: any) => Record<string, unknown> | null;
}

function buildSpec(body: Record<string, unknown>): ModeSpec | { error: string } {
  const mode = body.mode;
  if (mode === 'sharpen_goal') {
    const draftGoal = text(body.draftGoal, 300);
    if (!draftGoal) return { error: 'draftGoal is required.' };
    const memberRole = text(body.memberRole, 100);
    return {
      schemaName: 'sharpen_goal',
      system:
        'You are NotToday, a focus coach. Rewrite the draft goal into ONE sharp, outcome-oriented, verifiable team Weekly Goal (max 140 chars). Write it directly as an imperative goal (e.g. "Launch...") — never start with "As a [role],". Return ONLY JSON: {"sharpenedGoal":"...","reason":"one short sentence why this is sharper"}.',
      user: { draftGoal, ...(memberRole ? { memberRole } : {}) },
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['sharpenedGoal', 'reason'],
        properties: { sharpenedGoal: { type: 'string' }, reason: { type: 'string' } },
      },
      normalize: (p) => {
        const sharpenedGoal = text(p?.sharpenedGoal, 300);
        if (!sharpenedGoal) return null;
        return {
          mode: 'sharpen_goal',
          sharpenedGoal,
          reason: text(p?.reason, 300) ?? 'Made more specific and verifiable.',
        };
      },
    };
  }
  if (mode === 'midday_triage') {
    const idea = text(body.idea, 300);
    const weeklyNorthStar = text(body.weeklyNorthStar, 280);
    if (!idea) return { error: 'idea is required.' };
    if (!weeklyNorthStar) return { error: 'weeklyNorthStar is required.' };
    const currentSlots = textList(body.currentSlots, 4, 100);
    return {
      schemaName: 'midday_triage',
      system:
        'You are NotToday, a midday scope-creep bouncer. Decide whether a new idea deserves to replace today\'s plan. URGENT_SWAP only if it is directly critical to the Weekly Goal and more important than the current slots; otherwise PARK_ICEBOX. Refer to it as "Weekly Goal" in plain English (never "North Star"). Return ONLY JSON: {"decision":"PARK_ICEBOX"|"URGENT_SWAP","score":0-100 alignment score,"reason":"one crisp sentence"}.',
      user: { idea, weeklyGoal: weeklyNorthStar, currentSlots },
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['decision', 'score', 'reason'],
        properties: {
          decision: { type: 'string', enum: ['PARK_ICEBOX', 'URGENT_SWAP'] },
          score: { type: 'integer' },
          reason: { type: 'string' },
        },
      },
      normalize: (p) => {
        const decision = p?.decision;
        if (decision !== 'PARK_ICEBOX' && decision !== 'URGENT_SWAP') return null;
        const score = Number(p?.score);
        if (!Number.isFinite(score)) return null;
        return {
          mode: 'midday_triage',
          decision,
          score: Math.max(0, Math.min(100, Math.round(score))),
          reason: text(p?.reason, 300) ?? 'Evaluated against your Weekly Goal.',
        };
      },
    };
  }
  if (mode === 'eod_brief') {
    const weeklyNorthStar = text(body.weeklyNorthStar, 280);
    if (!weeklyNorthStar) return { error: 'weeklyNorthStar is required.' };
    const mates: Array<{ memberName: string; memberRole: string; title: string }> = [];
    if (Array.isArray(body.teammateSlots)) {
      for (const s of body.teammateSlots.slice(0, 12)) {
        if (!s || typeof s !== 'object') continue;
        const r = s as Record<string, unknown>;
        const title = text(r.title, 100);
        if (!title) continue;
        mates.push({
          memberName: text(r.memberName, 100) ?? '',
          memberRole: text(r.memberRole, 100) ?? '',
          title,
        });
      }
    }
    return {
      schemaName: 'eod_brief',
      system:
        'You are NotToday, an end-of-day handoff writer. Write a concise handoff note (max 3 sentences) summarising what was completed and what remains, and suggest up to 3 teammates to tag for handoff with a short reason each (only from the provided teammateSlots). Return ONLY JSON: {"handoffNote":"...","suggestedTags":[{"name":"teammate name","reason":"short reason"}]}.',
      user: {
        weeklyGoal: weeklyNorthStar,
        memberName: text(body.memberName, 100),
        memberRole: text(body.memberRole, 100),
        completedSlots: textList(body.completedSlots, 4, 100),
        unfinishedSlots: textList(body.unfinishedSlots, 4, 100),
        teammateSlots: mates,
      },
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['handoffNote', 'suggestedTags'],
        properties: {
          handoffNote: { type: 'string' },
          suggestedTags: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'reason'],
              properties: { name: { type: 'string' }, reason: { type: 'string' } },
            },
          },
        },
      },
      normalize: (p) => {
        const handoffNote = text(p?.handoffNote, 600);
        if (!handoffNote) return null;
        const tags: Array<{ name: string; reason: string }> = [];
        if (Array.isArray(p?.suggestedTags)) {
          for (const t of p.suggestedTags.slice(0, 3)) {
            const name = text(t?.name, 80);
            if (name) tags.push({ name, reason: text(t?.reason, 200) ?? 'Related work.' });
          }
        }
        return { mode: 'eod_brief', handoffNote, suggestedTags: tags };
      },
    };
  }
  return { error: "mode must be 'sharpen_goal', 'midday_triage', or 'eod_brief'." };
}

export function createAiAssistHandler(deps?: AiAssistDeps) {
  const envGet = deps?.getEnv ?? defaultGetEnv;
  const maxAssistRuns = deps?.maxRuns ?? MAX_AI_ASSIST_RUNS;
  // Use injected repo, or isolated store when maxRuns/createOpenAI is injected in unit tests, else durable Postgres repo
  const quotaRepo: AuditRepo =
    deps?.repo ??
    deps?.auditRepo ??
    (deps?.createOpenAI || deps?.createTypeSafe || deps?.maxRuns !== undefined
      ? createAuditRepo(createFallbackStore())
      : createAuditRepo());

  return async (req: Request, _context?: Context): Promise<Response> => {
    if (req.method !== 'POST') {
      return errorResponse(405, { error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' });
    }

    const expected = envGet('ADMIN_PASSCODE')?.trim();
    const provided = req.headers.get('x-admin-passcode')?.trim();
    if (!expected || !provided || !timingSafeStringEqual(provided, expected)) {
      return errorResponse(401, {
        error: 'Unauthorized: Valid Access Passcode required to trigger live Netlify AI Gateway.',
        code: 'INVALID_PASSCODE',
      });
    }

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return errorResponse(400, { error: 'Request body must be valid JSON.', code: 'INVALID_INPUT' });
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return errorResponse(400, { error: 'Request body must be a JSON object.', code: 'INVALID_INPUT' });
    }
    const spec = buildSpec(raw as Record<string, unknown>);
    if ('error' in spec) {
      return errorResponse(400, { error: spec.error, code: 'INVALID_INPUT' });
    }

    const start = Date.now();
    const isMiddayTriage = (raw as Record<string, unknown>).mode === 'midday_triage';
    const hasTypeSafe = Boolean(deps?.createTypeSafe || envGet('TYPESAFE_API_KEY')?.trim());
    const hasOpenAI = Boolean(deps?.createOpenAI || envGet('OPENAI_API_KEY')?.trim());

    if (!hasOpenAI && !(isMiddayTriage && hasTypeSafe)) {
      return errorResponse(503, {
        error:
          'Netlify AI Gateway is not active in this local environment. Deploy to Netlify or configure gateway credentials.',
        code: 'GATEWAY_UNAVAILABLE',
      });
    }

    // Atomic durable quota reservation (counts attempts BEFORE calling AI Gateway)
    if (typeof quotaRepo.reserveQuota === 'function') {
      const reservation = await quotaRepo.reserveQuota('ai-assist:global', maxAssistRuns);
      if (!reservation.allowed) {
        return errorResponse(429, {
          error: `AI Copilot safety cap reached (${maxAssistRuns}/${maxAssistRuns} calls) to protect free-tier credits.`,
          code: 'QUOTA_EXCEEDED',
          maxRuns: maxAssistRuns,
          currentRuns: reservation.usedCount,
        });
      }
    }

    let lastError: unknown = null;
    let lastPayloadError: string | null = null;

    // Hybrid System One path: TypeSafe Jev for ultra-fast, calibrated midday triage
    if (isMiddayTriage && hasTypeSafe) {
      try {
        const tsClient: TypeSafeLikeClient = deps?.createTypeSafe
          ? deps.createTypeSafe()
          : new TypeSafeClient();
        const jevModel = envGet('TYPESAFE_MODEL')?.trim() || 'jev-latest';
        const res = await tsClient.systemOne(
          {
            model: jevModel,
            state: spec.user,
            questions: {
              decision: choice(
                'Should this midday task be parked in the Icebox or urgently swapped into today’s top 3?',
                {
                  PARK_ICEBOX:
                    'Non-urgent idea, scope creep, cosmetic polish, or can wait for tomorrow without breaking this week’s Weekly Goal.',
                  URGENT_SWAP:
                    'True production outage, critical customer blocker, or hard deadline that directly breaks this week’s Weekly Goal if not handled today.',
                }
              ),
              urgency: noul(
                'Does this midday task directly block or break the team’s Weekly Goal if not resolved today?'
              ),
              reasonCategory: choice(
                'Pick the single best reason for this midday triage decision.',
                {
                  PRODUCTION_BLOCKER:
                    'Active outage, broken checkout/auth, or severe bug blocking users today.',
                  WEEKLY_GOAL_CRITICAL:
                    'Directly required to hit this week’s Weekly Goal before deadline.',
                  SCOPE_CREEP:
                    'New feature or expansion outside this week’s Weekly Goal.',
                  BUSYWORK_POLISH:
                    'Cosmetic polish, refactoring, or low-leverage task that can wait.',
                  CAN_WAIT_TOMORROW:
                    'Useful task, but safely deferrable to tomorrow without hurting today’s focus.',
                }
              ),
            },
          },
          { timeout: 10_000 }
        );

        const picked = res?.answers?.decision?.choice;
        const urgencyProb = Number(res?.answers?.urgency?.noul);
        const category = String(res?.answers?.reasonCategory?.choice ?? '');
        if (
          (picked === 'PARK_ICEBOX' || picked === 'URGENT_SWAP') &&
          Number.isFinite(urgencyProb)
        ) {
          const score = Math.max(0, Math.min(100, Math.round(urgencyProb * 100)));
          const confidencePct = Math.max(
            1,
            Math.min(100, Math.round(Number(res?.answers?.decision?.confidence ?? urgencyProb) * 100))
          );
          const baseReason =
            JEV_TRIAGE_REASONS[category] ??
            (picked === 'URGENT_SWAP'
              ? 'High-urgency blocker impacting this week’s Weekly Goal.'
              : 'Park in the Icebox to protect today’s committed focus slots.');
          return Response.json(
            {
              mode: 'midday_triage',
              decision: picked,
              score,
              reason: `System One triage (${confidencePct}% confidence): ${baseReason}`,
              modelUsed: typeof res?.model === 'string' && res.model.trim() ? res.model.trim() : jevModel,
              latencyMs: Math.max(1, Date.now() - start),
            },
            { status: 200 }
          );
        }
        lastPayloadError = 'TypeSafe Jev returned an incomplete triage response.';
      } catch (err) {
        lastError = err;
      }

      if (!hasOpenAI) {
        if (lastError && isTimeoutError(lastError)) {
          return errorResponse(504, { error: 'Netlify AI Gateway request timed out.', code: 'GATEWAY_TIMEOUT' });
        }
        return errorResponse(502, {
          error: lastPayloadError ?? 'Netlify AI Gateway upstream request failed.',
          code: 'GATEWAY_UPSTREAM_ERROR',
        });
      }
    }

    const models = (envGet('BOUNCER_MODEL')?.trim() || 'gpt-4.1-mini,gpt-4o-mini')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    if (models.length === 0) models.push('gpt-4.1-mini', 'gpt-4o-mini');

    const openai: OpenAILikeClient = deps?.createOpenAI ? deps.createOpenAI() : new OpenAI();
    let result: Record<string, unknown> | null = null;
    let modelUsed = models[0];

    const FUNCTION_DEADLINE_MS = 25_000;
    for (let idx = 0; idx < models.length; idx += 1) {
      const model = models[idx];
      const remainingMs = FUNCTION_DEADLINE_MS - (Date.now() - start);
      if (remainingMs < 3_000) {
        break;
      }
      const perAttemptMs =
        idx === 0 && models.length > 1
          ? Math.min(17_000, remainingMs)
          : remainingMs;
      modelUsed = model;
      try {
        const requestOptions = { timeout: perAttemptMs, maxRetries: 0 };
        const completion = await (openai.chat.completions.create as (a: any, b?: any) => Promise<any>)(
          {
            model,
            temperature: 0.3,
            messages: [
              { role: 'system', content: spec.system },
              { role: 'user', content: JSON.stringify(spec.user) },
            ],
            response_format: {
              type: 'json_schema',
              json_schema: { name: spec.schemaName, strict: true, schema: spec.schema },
            },
          },
          requestOptions
        );
        const content = completion?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          lastPayloadError = 'AI Gateway returned an empty response.';
          continue;
        }
        const normalized = spec.normalize(extractJsonContent(content));
        if (!normalized) {
          lastPayloadError = 'AI Gateway returned a malformed payload.';
          continue;
        }
        result = normalized;
        lastError = null;
        lastPayloadError = null;
        break;
      } catch (err) {
        lastError = err;
        lastPayloadError = null;
      }
    }

    if (!result) {
      if (lastError && isTimeoutError(lastError)) {
        return errorResponse(504, { error: 'Netlify AI Gateway request timed out.', code: 'GATEWAY_TIMEOUT' });
      }
      return errorResponse(502, {
        error: lastPayloadError ?? 'Netlify AI Gateway upstream request failed.',
        code: 'GATEWAY_UPSTREAM_ERROR',
      });
    }

    return Response.json(
      { ...result, modelUsed, latencyMs: Math.max(1, Date.now() - start) },
      { status: 200 }
    );
  };
}

export default createAiAssistHandler();

export const config: Config = {
  path: '/api/ai-assist',
  method: 'POST',
};
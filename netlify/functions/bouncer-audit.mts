import type { Config, Context } from '@netlify/functions';
import OpenAI from 'openai';
import type {
  ApiErrorResponse,
  AuditItemResult,
  AuditVerdict,
} from '../../src/shared/types';
import { type AuditRepo, createAuditRepo } from '../lib/audit-repo';
import { getEnv as defaultGetEnv } from '../lib/env';
import { timingSafeStringEqual } from '../lib/security';

export const MAX_LIVE_RUNS = 20;

const VALID_VERDICTS = new Set<AuditVerdict>([
  'ALIGNED',
  'SCOPE_CREEP',
  'BUSYWORK',
]);

export interface OpenAILikeClient {
  chat: {
    completions: {
      create: (args: any) => Promise<any>;
    };
  };
}

export interface BouncerAuditDeps {
  repo?: AuditRepo;
  auditRepo?: AuditRepo;
  getEnv?: (key: string) => string | undefined;
  createOpenAI?: () => OpenAILikeClient;
}

function errorResponse(
  status: number,
  body: ApiErrorResponse
): Response {
  return Response.json(body, { status });
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const e = err as { name?: unknown; code?: unknown; status?: unknown; message?: unknown };
  if (e.name === 'AbortError' || e.name === 'APIConnectionTimeoutError') {
    return true;
  }
  if (e.code === 'ETIMEDOUT' || e.code === 'UND_ERR_CONNECT_TIMEOUT') {
    return true;
  }
  if (e.status === 408 || e.status === 504) {
    return true;
  }
  if (typeof e.message === 'string' && /timeout|timed out|abort/i.test(e.message)) {
    return true;
  }
  return false;
}

function validateAuditPayload(
  raw: unknown
):
  | {
      ok: true;
      sessionLabel: string;
      weeklyNorthStar: string;
      tasks: string[];
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const body = raw as Record<string, unknown>;

  if (typeof body.weeklyNorthStar !== 'string') {
    return { ok: false, error: 'weeklyNorthStar must be a string.' };
  }
  const weeklyNorthStar = body.weeklyNorthStar.trim();
  if (weeklyNorthStar.length < 1 || weeklyNorthStar.length > 280) {
    return {
      ok: false,
      error: 'weeklyNorthStar must be between 1 and 280 characters.',
    };
  }

  if (!Array.isArray(body.tasks)) {
    return { ok: false, error: 'tasks must be an array of task titles.' };
  }
  if (body.tasks.length < 1 || body.tasks.length > 15) {
    return {
      ok: false,
      error: 'tasks must contain between 1 and 15 items.',
    };
  }

  const tasks: string[] = [];
  for (let i = 0; i < body.tasks.length; i += 1) {
    const item = body.tasks[i];
    if (typeof item !== 'string') {
      return { ok: false, error: `tasks[${i}] must be a string.` };
    }
    const trimmed = item.trim();
    if (trimmed.length < 1 || trimmed.length > 240) {
      return {
        ok: false,
        error: `tasks[${i}] must be between 1 and 240 characters.`,
      };
    }
    tasks.push(trimmed);
  }

  let sessionLabel = 'Live Proof Run';
  if (body.sessionLabel !== undefined) {
    if (typeof body.sessionLabel !== 'string') {
      return { ok: false, error: 'sessionLabel must be a string.' };
    }
    const trimmedLabel = body.sessionLabel.trim();
    if (trimmedLabel.length > 120) {
      return {
        ok: false,
        error: 'sessionLabel must be at most 120 characters.',
      };
    }
    if (trimmedLabel.length > 0) {
      sessionLabel = trimmedLabel;
    }
  }

  return {
    ok: true,
    sessionLabel,
    weeklyNorthStar,
    tasks,
  };
}

function extractJsonContent(raw: string): unknown {
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced && fenced[1]) {
    cleaned = fenced[1].trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  let start = -1;
  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    start = firstBrace;
  } else if (firstBracket !== -1) {
    start = firstBracket;
  }
  if (start > 0) {
    cleaned = cleaned.slice(start);
  }
  return JSON.parse(cleaned);
}

function normalizeGatewayAudits(
  parsed: unknown,
  inputTasks: string[],
  roleAware = false
): AuditItemResult[] | null {
  let auditsRaw: unknown;
  if (Array.isArray(parsed)) {
    auditsRaw = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    auditsRaw = obj.audits ?? obj.tasks ?? obj.results ?? obj.items;
  }
  if (!Array.isArray(auditsRaw) || auditsRaw.length === 0) {
    return null;
  }

  const normalized: AuditItemResult[] = [];
  for (let i = 0; i < auditsRaw.length; i += 1) {
    const item = auditsRaw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const record = item as Record<string, unknown>;
    const rawScore = Number(record.alignment_score);
    if (!Number.isFinite(rawScore)) {
      return null;
    }
    const alignment_score = Math.max(0, Math.min(100, Math.round(rawScore)));

    if (
      typeof record.verdict !== 'string' ||
      !VALID_VERDICTS.has(record.verdict as AuditVerdict)
    ) {
      return null;
    }
    const verdict = record.verdict as AuditVerdict;

    const rawTitle =
      typeof record.title === 'string' && record.title.trim().length > 0
        ? record.title.trim()
        : inputTasks[i];
    if (!rawTitle) {
      return null;
    }

    const diagnosis =
      typeof record.diagnosis === 'string' && record.diagnosis.trim().length > 0
        ? record.diagnosis.trim()
        : 'Evaluated against your Weekly Goal.';

    const auditItem: AuditItemResult = {
      title: rawTitle,
      alignment_score,
      verdict,
      diagnosis,
    };
    if (roleAware) {
      auditItem.recommended_for_today = record.recommended_for_today === true && verdict === 'ALIGNED';
      auditItem.overlap_with = typeof record.overlap_with === 'string' && record.overlap_with.trim() ? record.overlap_with.trim() : null;
      auditItem.suggested_owner_role = typeof record.suggested_owner_role === 'string' && record.suggested_owner_role.trim() ? record.suggested_owner_role.trim() : null;
    }
    normalized.push(auditItem);
  }

  return normalized;
}

interface TeammateSlotInput {
  memberName: string;
  memberRole: string;
  title: string;
  completed?: boolean;
}

function clip(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 100) : '';
}

function parseRoleContext(raw: unknown): {
  memberRole?: string;
  teammateSlots?: TeammateSlotInput[];
} {
  if (!raw || typeof raw !== 'object') return {};
  const body = raw as Record<string, unknown>;
  const memberRole = clip(body.memberRole) || undefined;
  let teammateSlots: TeammateSlotInput[] | undefined;
  if (Array.isArray(body.teammateSlots)) {
    teammateSlots = [];
    for (const item of body.teammateSlots.slice(0, 12)) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Record<string, unknown>;
      const title = clip(s.title);
      if (!title) continue;
      teammateSlots.push({
        memberName: clip(s.memberName),
        memberRole: clip(s.memberRole),
        title,
        ...(typeof s.completed === 'boolean' ? { completed: s.completed } : {}),
      });
    }
    if (teammateSlots.length === 0) teammateSlots = undefined;
  }
  return { memberRole, teammateSlots };
}

export function createBouncerAuditHandler(deps?: BouncerAuditDeps) {
  const repo = deps?.repo ?? deps?.auditRepo ?? createAuditRepo();
  const envGet = deps?.getEnv ?? defaultGetEnv;

  return async (req: Request, _context?: Context): Promise<Response> => {
    // 1. Method check
    if (req.method !== 'POST') {
      return errorResponse(405, {
        error: 'Method Not Allowed',
        code: 'METHOD_NOT_ALLOWED',
      });
    }

    // 2. Passcode guard (BEFORE DB or AI Gateway)
    const expectedPasscode = envGet('ADMIN_PASSCODE')?.trim();
    const providedPasscode = req.headers.get('x-admin-passcode')?.trim();
    if (
      !expectedPasscode ||
      !providedPasscode ||
      !timingSafeStringEqual(providedPasscode, expectedPasscode)
    ) {
      return errorResponse(401, {
        error:
          'Unauthorized: Valid Access Passcode required to trigger live Netlify AI Gateway.',
        code: 'INVALID_PASSCODE',
      });
    }

    // 3. Input validation (before reserving quota so malformed payloads never consume attempts)
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return errorResponse(400, {
        error: 'Request body must be valid JSON.',
        code: 'INVALID_INPUT',
      });
    }

    const validated = validateAuditPayload(rawBody);
    if (!validated.ok) {
      return errorResponse(400, {
        error: validated.error,
        code: 'INVALID_INPUT',
      });
    }

    const roleContext = parseRoleContext(rawBody);
    const roleAware = Boolean(roleContext.memberRole || roleContext.teammateSlots);

    // 4. Gateway credential guard (before reserving quota)
    if (!deps?.createOpenAI && !envGet('OPENAI_API_KEY')?.trim()) {
      return errorResponse(503, {
        error:
          'Netlify AI Gateway is not active in this local environment. Deploy to Netlify or configure gateway credentials.',
        code: 'GATEWAY_UNAVAILABLE',
      });
    }

    // 5. Atomic durable DB quota reservation (counts attempts BEFORE calling AI Gateway)
    let usedCountAfterReserve = 0;
    if (typeof repo.reserveQuota === 'function') {
      const reservation = await repo.reserveQuota('bouncer-audit:global', MAX_LIVE_RUNS);
      if (!reservation.allowed) {
        return errorResponse(429, {
          error: 'Live AI quota cap (20 runs) reached to protect credits.',
          code: 'QUOTA_EXCEEDED',
          maxRuns: MAX_LIVE_RUNS,
          currentRuns: reservation.usedCount,
        });
      }
      usedCountAfterReserve = reservation.usedCount;
    } else {
      const { count } = await repo.countRuns();
      if (count >= MAX_LIVE_RUNS) {
        return errorResponse(429, {
          error: 'Live AI quota cap (20 runs) reached to protect credits.',
          code: 'QUOTA_EXCEEDED',
          maxRuns: MAX_LIVE_RUNS,
          currentRuns: count,
        });
      }
      usedCountAfterReserve = count + 1;
    }

    // 6. Netlify AI Gateway call (supports comma-separated fallback models in BOUNCER_MODEL)
    const rawModels = envGet('BOUNCER_MODEL')?.trim() || 'gpt-4.1-mini,gpt-4o-mini';
    const modelCandidates = rawModels
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    if (modelCandidates.length === 0) {
      modelCandidates.push('gpt-4.1-mini', 'gpt-4o-mini');
    }

    const startTime = Date.now();
    let audits: AuditItemResult[] | null = null;
    let modelName = modelCandidates[0];
    let lastError: unknown = null;
    let lastPayloadError: string | null = null;

    const openai: OpenAILikeClient = deps?.createOpenAI
      ? deps.createOpenAI()
      : new OpenAI();

    const FUNCTION_DEADLINE_MS = 25_000;
    for (let idx = 0; idx < modelCandidates.length; idx += 1) {
      const candidateModel = modelCandidates[idx];
      const remainingMs = FUNCTION_DEADLINE_MS - (Date.now() - startTime);
      if (remainingMs < 3_000) {
        break;
      }
      const perAttemptMs =
        idx === 0 && modelCandidates.length > 1
          ? Math.min(17_000, remainingMs)
          : remainingMs;
      modelName = candidateModel;
      try {
        const requestOptions = { timeout: perAttemptMs, maxRetries: 0 };
        const completion = await (openai.chat.completions.create as (a: any, b?: any) => Promise<any>)(
          {
            model: candidateModel,
            temperature: 0.2,
            messages: [
            {
              role: 'system',
              content:
                'You are NotToday, a strict Morning Scope-Creep Bouncer. Evaluate each candidate task against the team Weekly Goal. Classify each task as ALIGNED (directly advances this week’s Weekly Goal), SCOPE_CREEP (net-new feature or future expansion outside current milestone), or BUSYWORK (low-leverage cosmetic polish, refactoring, or premature optimization). Always refer to it as "Weekly Goal" in plain English (never "North Star" or "Objective"). Return ONLY valid JSON with this exact shape: {"audits":[{"title":"exact task title","alignment_score":85,"verdict":"ALIGNED","diagnosis":"One crisp sentence explaining why."}]}.' +
                (roleAware
                  ? ' Because memberRole/teammateSlots are provided, ALSO return per task: recommended_for_today (boolean; true for at most 3 highest-impact ALIGNED tasks for this memberRole), overlap_with (teammate memberName string if a teammate already handles or overlaps this task, otherwise null), and suggested_owner_role (short role string best suited to own it, or null).'
                  : ''),
            },
            {
              role: 'user',
              content: JSON.stringify({
                weeklyGoal: validated.weeklyNorthStar,
                tasks: validated.tasks,
                ...(roleContext.memberRole ? { memberRole: roleContext.memberRole } : {}),
                ...(roleContext.teammateSlots ? { teammateSlots: roleContext.teammateSlots } : {}),
              }),
            },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'bouncer_audit_result',
              strict: true,
              schema: {
                type: 'object',
                additionalProperties: false,
                required: ['audits'],
                properties: {
                  audits: {
                    type: 'array',
                    items: {
                      type: 'object',
                      additionalProperties: false,
                      required: [
                        'title',
                        'alignment_score',
                        'verdict',
                        'diagnosis',
                        ...(roleAware ? ['recommended_for_today', 'overlap_with', 'suggested_owner_role'] : []),
                      ],
                      properties: {
                        title: { type: 'string' },
                        alignment_score: { type: 'integer' },
                        verdict: {
                          type: 'string',
                          enum: ['ALIGNED', 'SCOPE_CREEP', 'BUSYWORK'],
                        },
                        diagnosis: { type: 'string' },
                        ...(roleAware
                          ? {
                              recommended_for_today: { type: 'boolean' },
                              overlap_with: { type: ['string', 'null'] },
                              suggested_owner_role: { type: ['string', 'null'] },
                            }
                          : {}),
                      },
                    },
                  },
                },
              },
            },
          },
          },
          requestOptions
        );

        const content = completion?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          lastPayloadError = 'AI Gateway returned an empty response.';
          continue;
        }

        const parsed: unknown = extractJsonContent(content);
        const normalized = normalizeGatewayAudits(parsed, validated.tasks, roleAware);
        if (!normalized) {
          lastPayloadError = 'AI Gateway returned a malformed audit payload.';
          continue;
        }

        audits = normalized;
        lastError = null;
        lastPayloadError = null;
        break;
      } catch (err) {
        lastError = err;
        lastPayloadError = null;
      }
    }

    if (!audits) {
      if (lastError && isTimeoutError(lastError)) {
        return errorResponse(504, {
          error: 'Netlify AI Gateway request timed out.',
          code: 'GATEWAY_TIMEOUT',
        });
      }
      return errorResponse(502, {
        error: lastPayloadError ?? 'Netlify AI Gateway upstream request failed.',
        code: 'GATEWAY_UPSTREAM_ERROR',
      });
    }

    const latencyMs = Math.max(1, Date.now() - startTime);

    // 7. Atomic DB insert
    const { dbStatus, run } = await repo.insertAuditRun({
      sessionLabel: validated.sessionLabel,
      weeklyNorthStar: validated.weeklyNorthStar,
      modelUsed: modelName,
      latencyMs,
      audits,
    });

    const remainingQuota = Math.max(0, MAX_LIVE_RUNS - usedCountAfterReserve);

    return Response.json(
      {
        dbStatus,
        runId: run.id,
        sessionLabel: run.session_label,
        weeklyNorthStar: run.weekly_north_star,
        createdAt: run.created_at,
        modelUsed: run.model_used,
        latencyMs: run.latency_ms,
        totalTasks: run.total_tasks,
        alignedCount: run.aligned_count,
        bouncedCount: run.bounced_count,
        remainingQuota,
        maxRuns: MAX_LIVE_RUNS,
        audits,
      },
      { status: 200 }
    );
  };
}

export default createBouncerAuditHandler();

export const config: Config = {
  path: '/api/bouncer-audit',
  method: 'POST',
};

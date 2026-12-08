import { describe, expect, it, vi } from 'vitest';
import {
  createBouncerAuditHandler,
  type OpenAILikeClient,
} from '../netlify/functions/bouncer-audit.mts';
import { createProofLogsHandler } from '../netlify/functions/proof-logs.mts';
import { createAuditRepo } from '../netlify/lib/audit-repo.ts';
import { createFallbackStore } from '../netlify/lib/fallback-store.ts';
import type { AuditItemResult, HydratedAuditRun } from '../src/shared/types.ts';

function makeOpenAIMock(audits: AuditItemResult[]): () => OpenAILikeClient {
  const create = vi.fn().mockResolvedValue({
    choices: [
      {
        message: {
          content: JSON.stringify({ audits }),
        },
      },
    ],
  });

  return () => ({
    chat: {
      completions: {
        create,
      },
    },
  });
}

describe('GET /api/proof-logs', () => {
  it('returns empty initial ledger with quota 20/20', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);
    const proofLogsHandler = createProofLogsHandler({ repo: auditRepo });

    const res = await proofLogsHandler(
      new Request('https://nottoday.test/api/proof-logs', { method: 'GET' })
    );
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json).toEqual({
      dbStatus: 'LOCAL_FALLBACK',
      totalRunsStored: 0,
      maxRuns: 20,
      remainingQuota: 20,
      runs: [],
    });
  });

  it('rejects non-GET requests with 405 METHOD_NOT_ALLOWED', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);
    const proofLogsHandler = createProofLogsHandler({ repo: auditRepo });

    const res = await proofLogsHandler(
      new Request('https://nottoday.test/api/proof-logs', { method: 'POST' })
    );
    expect(res.status).toBe(405);
    expect((await res.json()).code).toBe('METHOD_NOT_ALLOWED');
  });

  it('hydrates runs in descending created_at order with child items sorted by alignment_score DESC and accurate remainingQuota', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);
    const proofLogsHandler = createProofLogsHandler({ repo: auditRepo });

    const env = (key: string) =>
      ({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
        BOUNCER_MODEL: 'gpt-4o-mini',
      })[key];

    const run1Handler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: env,
      createOpenAI: makeOpenAIMock([
        {
          title: 'Low-score busywork item',
          alignment_score: 14,
          verdict: 'BUSYWORK',
          diagnosis: 'Cosmetic polish.',
        },
        {
          title: 'High-score core task',
          alignment_score: 94,
          verdict: 'ALIGNED',
          diagnosis: 'Core MVP blocker.',
        },
        {
          title: 'Mid-score drift item',
          alignment_score: 38,
          verdict: 'SCOPE_CREEP',
          diagnosis: 'Secondary feature.',
        },
      ]),
    });

    const firstRes = await run1Handler(
      new Request('https://nottoday.test/api/bouncer-audit', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-admin-passcode': 'secret-123',
        },
        body: JSON.stringify({
          sessionLabel: 'First Audit Run',
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: [
            'Low-score busywork item',
            'High-score core task',
            'Mid-score drift item',
          ],
        }),
      })
    );
    expect(firstRes.status).toBe(200);

    // Ensure distinct created_at timestamps for deterministic DESC sorting
    await new Promise((resolve) => setTimeout(resolve, 10));

    const run2Handler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: env,
      createOpenAI: makeOpenAIMock([
        {
          title: 'Analytics dashboard idea',
          alignment_score: 22,
          verdict: 'SCOPE_CREEP',
          diagnosis: 'Defer post-launch.',
        },
        {
          title: 'Fix Safari checkout CTA',
          alignment_score: 91,
          verdict: 'ALIGNED',
          diagnosis: 'Protects checkout conversion.',
        },
      ]),
    });

    const secondRes = await run2Handler(
      new Request('https://nottoday.test/api/bouncer-audit', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-admin-passcode': 'secret-123',
        },
        body: JSON.stringify({
          sessionLabel: 'Second Audit Run',
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Analytics dashboard idea', 'Fix Safari checkout CTA'],
        }),
      })
    );
    expect(secondRes.status).toBe(200);

    const logsRes = await proofLogsHandler(
      new Request('https://nottoday.test/api/proof-logs', { method: 'GET' })
    );
    expect(logsRes.status).toBe(200);
    const logs = (await logsRes.json()) as {
      dbStatus: string;
      totalRunsStored: number;
      maxRuns: number;
      remainingQuota: number;
      runs: HydratedAuditRun[];
    };

    expect(logs.dbStatus).toBe('LOCAL_FALLBACK');
    expect(logs.totalRunsStored).toBe(2);
    expect(logs.maxRuns).toBe(20);
    expect(logs.remainingQuota).toBe(18);
    expect(logs.runs).toHaveLength(2);

    // Runs sorted by created_at DESC
    expect(logs.runs[0].session_label).toBe('Second Audit Run');
    expect(logs.runs[1].session_label).toBe('First Audit Run');
    expect(
      logs.runs[0].created_at.localeCompare(logs.runs[1].created_at)
    ).toBeGreaterThan(0);

    // Items inside each run sorted by alignment_score DESC
    expect(logs.runs[0].items.map((i) => i.alignment_score)).toEqual([91, 22]);
    expect(logs.runs[1].items.map((i) => i.alignment_score)).toEqual([
      94, 38, 14,
    ]);

    // Verify limit query parameter caps returned runs while keeping accurate totalRunsStored/remainingQuota
    const limitedRes = await proofLogsHandler(
      new Request('https://nottoday.test/api/proof-logs?limit=1', {
        method: 'GET',
      })
    );
    expect(limitedRes.status).toBe(200);
    const limited = (await limitedRes.json()) as typeof logs;
    expect(limited.totalRunsStored).toBe(2);
    expect(limited.remainingQuota).toBe(18);
    expect(limited.runs).toHaveLength(1);
    expect(limited.runs[0].session_label).toBe('Second Audit Run');
  });
});

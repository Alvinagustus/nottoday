import { describe, expect, it, vi } from 'vitest';
import {
  createBouncerAuditHandler,
  type OpenAILikeClient,
} from '../netlify/functions/bouncer-audit.mts';
import { type AuditRepo, createAuditRepo } from '../netlify/lib/audit-repo.ts';
import { createFallbackStore } from '../netlify/lib/fallback-store.ts';

function makeEnv(values: Record<string, string | undefined>) {
  return (key: string): string | undefined => values[key];
}

function makePostRequest(
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  const serialized = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request('https://nottoday.test/api/bouncer-audit', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: serialized,
  });
}

function makeMockOpenAI(
  createImpl: (args: unknown) => Promise<any>
): () => OpenAILikeClient {
  return () => ({
    chat: {
      completions: {
        create: createImpl,
      },
    },
  });
}

describe('POST /api/bouncer-audit', () => {
  it('returns 405 METHOD_NOT_ALLOWED for non-POST requests', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);
    const handler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({ ADMIN_PASSCODE: 'secret-123' }),
    });

    const res = await handler(
      new Request('https://nottoday.test/api/bouncer-audit', { method: 'GET' })
    );
    expect(res.status).toBe(405);
    const json = await res.json();
    expect(json.code).toBe('METHOD_NOT_ALLOWED');
  });

  it('returns 401 INVALID_PASSCODE when x-admin-passcode is missing or wrong BEFORE DB count or OpenAI call', async () => {
    const store = createFallbackStore();
    const realRepo = createAuditRepo(store);
    const countRuns = vi.fn(realRepo.countRuns);
    const insertAuditRun = vi.fn(realRepo.insertAuditRun);
    const spiedRepo: AuditRepo = {
      countRuns,
      insertAuditRun,
      listProofLogs: realRepo.listProofLogs,
    };

    const openAICreate = vi.fn();
    const createOpenAI = vi.fn(makeMockOpenAI(openAICreate));

    const handler = createBouncerAuditHandler({
      repo: spiedRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
      }),
      createOpenAI,
    });

    const missingHeaderRes = await handler(
      makePostRequest({
        weeklyNorthStar: 'Ship Stripe Checkout MVP',
        tasks: ['Wire webhook'],
      })
    );
    expect(missingHeaderRes.status).toBe(401);
    expect((await missingHeaderRes.json()).code).toBe('INVALID_PASSCODE');

    const wrongHeaderRes = await handler(
      makePostRequest(
        {
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Wire webhook'],
        },
        { 'x-admin-passcode': 'wrong-passcode' }
      )
    );
    expect(wrongHeaderRes.status).toBe(401);
    expect((await wrongHeaderRes.json()).code).toBe('INVALID_PASSCODE');

    expect(countRuns).not.toHaveBeenCalled();
    expect(insertAuditRun).not.toHaveBeenCalled();
    expect(createOpenAI).not.toHaveBeenCalled();
    expect(openAICreate).not.toHaveBeenCalled();
  });

  it('returns 401 INVALID_PASSCODE when ADMIN_PASSCODE env var is unset or empty', async () => {
    const store = createFallbackStore();
    const realRepo = createAuditRepo(store);
    const countRuns = vi.fn(realRepo.countRuns);
    const createOpenAI = vi.fn(makeMockOpenAI(vi.fn()));

    const handler = createBouncerAuditHandler({
      repo: {
        ...realRepo,
        countRuns,
      },
      getEnv: makeEnv({ ADMIN_PASSCODE: undefined }),
      createOpenAI,
    });

    const res = await handler(
      makePostRequest(
        {
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Wire webhook'],
        },
        { 'x-admin-passcode': '' }
      )
    );
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe('INVALID_PASSCODE');
    expect(countRuns).not.toHaveBeenCalled();
    expect(createOpenAI).not.toHaveBeenCalled();
  });

  it('returns 429 QUOTA_EXCEEDED BEFORE OpenAI call when 20 runs already exist in ai_audit_runs', async () => {
    const store = createFallbackStore();
    for (let i = 0; i < 20; i += 1) {
      store.aiAuditRuns.push({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        session_label: `Existing Run ${i + 1}`,
        weekly_north_star: 'Ship Stripe Checkout MVP',
        model_used: 'gpt-4o-mini',
        latency_ms: 120,
        total_tasks: 1,
        aligned_count: 1,
        bounced_count: 0,
        created_at: new Date(2026, 11, 5, 8, i, 0).toISOString(),
      });
    }

    const auditRepo = createAuditRepo(store);
    const openAICreate = vi.fn();
    const createOpenAI = vi.fn(makeMockOpenAI(openAICreate));

    const handler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
      }),
      createOpenAI,
    });

    const res = await handler(
      makePostRequest(
        {
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Wire webhook'],
        },
        { 'x-admin-passcode': 'secret-123' }
      )
    );

    expect(res.status).toBe(429);
    const json = await res.json();
    expect(json.code).toBe('QUOTA_EXCEEDED');
    expect(json.maxRuns).toBe(20);
    expect(json.currentRuns).toBe(20);
    expect(createOpenAI).not.toHaveBeenCalled();
    expect(openAICreate).not.toHaveBeenCalled();
  });

  it('returns 400 INVALID_INPUT on malformed JSON and invalid weeklyNorthStar or tasks', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);
    const createOpenAI = vi.fn(makeMockOpenAI(vi.fn()));
    const handler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
      }),
      createOpenAI,
    });

    const headers = { 'x-admin-passcode': 'secret-123' };

    const malformedRes = await handler(makePostRequest('{bad json', headers));
    expect(malformedRes.status).toBe(400);
    expect((await malformedRes.json()).code).toBe('INVALID_INPUT');

    const emptyNorthStarRes = await handler(
      makePostRequest({ weeklyNorthStar: '   ', tasks: ['Task A'] }, headers)
    );
    expect(emptyNorthStarRes.status).toBe(400);
    expect((await emptyNorthStarRes.json()).code).toBe('INVALID_INPUT');

    const emptyTasksRes = await handler(
      makePostRequest(
        { weeklyNorthStar: 'Valid North Star', tasks: [] },
        headers
      )
    );
    expect(emptyTasksRes.status).toBe(400);
    expect((await emptyTasksRes.json()).code).toBe('INVALID_INPUT');

    const blankTaskItemRes = await handler(
      makePostRequest(
        { weeklyNorthStar: 'Valid North Star', tasks: ['Valid', '   '] },
        headers
      )
    );
    expect(blankTaskItemRes.status).toBe(400);
    expect((await blankTaskItemRes.json()).code).toBe('INVALID_INPUT');

    const tooManyTasksRes = await handler(
      makePostRequest(
        {
          weeklyNorthStar: 'Valid North Star',
          tasks: Array.from({ length: 16 }, (_, idx) => `Task ${idx + 1}`),
        },
        headers
      )
    );
    expect(tooManyTasksRes.status).toBe(400);
    expect((await tooManyTasksRes.json()).code).toBe('INVALID_INPUT');

    expect(createOpenAI).not.toHaveBeenCalled();
  });

  it('returns 503 GATEWAY_UNAVAILABLE when OPENAI_API_KEY is missing and no createOpenAI override is supplied', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);
    const handler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: undefined,
      }),
    });

    const res = await handler(
      makePostRequest(
        {
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Wire webhook'],
        },
        { 'x-admin-passcode': 'secret-123' }
      )
    );

    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('GATEWAY_UNAVAILABLE');
  });

  it('returns 200, computes latencyMs >= 1, counts, remainingQuota, and persists run + items to fallback store', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);

    const openAICreate = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              audits: [
                {
                  title: 'Wire Stripe PaymentIntent webhook',
                  alignment_score: 95,
                  verdict: 'ALIGNED',
                  diagnosis: 'Directly unblocks Friday MVP checkout.',
                },
                {
                  title: 'Build multi-currency PDF receipt generator',
                  alignment_score: 18,
                  verdict: 'SCOPE_CREEP',
                  diagnosis: 'Post-MVP scope expansion.',
                },
                {
                  title: 'Audit 14 sidebar SVG icons',
                  alignment_score: 12,
                  verdict: 'BUSYWORK',
                  diagnosis: 'Cosmetic polish with low sprint leverage.',
                },
              ],
            }),
          },
        },
      ],
    });

    const handler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
        BOUNCER_MODEL: 'gpt-4o-mini',
      }),
      createOpenAI: makeMockOpenAI(openAICreate),
    });

    const res = await handler(
      makePostRequest(
        {
          sessionLabel: 'Morning Gate Verification',
          weeklyNorthStar: 'Ship Stripe Checkout MVP before Friday',
          tasks: [
            'Wire Stripe PaymentIntent webhook',
            'Build multi-currency PDF receipt generator',
            'Audit 14 sidebar SVG icons',
          ],
        },
        { 'x-admin-passcode': 'secret-123' }
      )
    );

    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.dbStatus).toBe('LOCAL_FALLBACK');
    expect(typeof json.runId).toBe('string');
    expect(json.runId.length).toBeGreaterThan(0);
    expect(json.sessionLabel).toBe('Morning Gate Verification');
    expect(json.weeklyNorthStar).toBe(
      'Ship Stripe Checkout MVP before Friday'
    );
    expect(json.modelUsed).toBe('gpt-4o-mini');
    expect(json.latencyMs).toBeGreaterThanOrEqual(1);
    expect(json.totalTasks).toBe(3);
    expect(json.alignedCount).toBe(1);
    expect(json.bouncedCount).toBe(2);
    expect(json.remainingQuota).toBe(19);
    expect(json.maxRuns).toBe(20);
    expect(json.audits).toHaveLength(3);

    expect(store.aiAuditRuns).toHaveLength(1);
    expect(store.aiAuditRuns[0].id).toBe(json.runId);
    expect(store.aiAuditRuns[0].aligned_count).toBe(1);
    expect(store.aiAuditRuns[0].bounced_count).toBe(2);
    expect(store.aiAuditItems).toHaveLength(3);
    expect(
      store.aiAuditItems.every((item) => item.run_id === json.runId)
    ).toBe(true);
  });

  it('returns 502 GATEWAY_UPSTREAM_ERROR on OpenAI error or malformed JSON and 504 GATEWAY_TIMEOUT on timeout', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);

    const failingClient = vi.fn().mockRejectedValue(new Error('Upstream 500'));
    const errorHandler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
      }),
      createOpenAI: makeMockOpenAI(failingClient),
    });

    const upstreamErrRes = await errorHandler(
      makePostRequest(
        {
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Wire webhook'],
        },
        { 'x-admin-passcode': 'secret-123' }
      )
    );
    expect(upstreamErrRes.status).toBe(502);
    expect((await upstreamErrRes.json()).code).toBe('GATEWAY_UPSTREAM_ERROR');
    expect(store.aiAuditRuns).toHaveLength(0);

    const malformedOutputClient = vi.fn().mockResolvedValue({
      choices: [{ message: { content: 'not valid json output' } }],
    });
    const malformedHandler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
      }),
      createOpenAI: makeMockOpenAI(malformedOutputClient),
    });

    const malformedRes = await malformedHandler(
      makePostRequest(
        {
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Wire webhook'],
        },
        { 'x-admin-passcode': 'secret-123' }
      )
    );
    expect(malformedRes.status).toBe(502);
    expect((await malformedRes.json()).code).toBe('GATEWAY_UPSTREAM_ERROR');
    expect(store.aiAuditRuns).toHaveLength(0);

    const timeoutError = Object.assign(new Error('Request timed out'), {
      name: 'APIConnectionTimeoutError',
    });
    const timeoutClient = vi.fn().mockRejectedValue(timeoutError);
    const timeoutHandler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: makeEnv({
        ADMIN_PASSCODE: 'secret-123',
        OPENAI_API_KEY: 'sk-test',
      }),
      createOpenAI: makeMockOpenAI(timeoutClient),
    });

    const timeoutRes = await timeoutHandler(
      makePostRequest(
        {
          weeklyNorthStar: 'Ship Stripe Checkout MVP',
          tasks: ['Wire webhook'],
        },
        { 'x-admin-passcode': 'secret-123' }
      )
    );
    expect(timeoutRes.status).toBe(504);
    expect((await timeoutRes.json()).code).toBe('GATEWAY_TIMEOUT');
    expect(store.aiAuditRuns).toHaveLength(0);
  });
});

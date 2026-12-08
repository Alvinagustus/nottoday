import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createBouncerAuditHandler,
  type OpenAILikeClient,
} from '../netlify/functions/bouncer-audit.mts';
import { createIceboxHandler } from '../netlify/functions/icebox.mts';
import { createManifestsHandler } from '../netlify/functions/manifests.mts';
import { createWorkspacesHandler } from '../netlify/functions/workspaces.mts';
import { createAuditRepo } from '../netlify/lib/audit-repo.ts';
import { createFallbackStore } from '../netlify/lib/fallback-store.ts';
import { signMemberSessionToken } from '../netlify/lib/security.ts';
import { createWorkspaceRepo } from '../netlify/lib/workspace-repo.ts';

function makeEnv(values: Record<string, string | undefined>) {
  return (key: string): string | undefined => values[key];
}

function makePostRequest(
  url: string,
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  const serialized = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: serialized,
  });
}

function makeJsonRequest(
  url: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Request {
  const finalHeaders: Record<string, string> = {
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...headers,
  };
  if (
    (url.includes('/api/manifests') || url.includes('/api/icebox')) &&
    !finalHeaders['x-member-token'] &&
    typeof body === 'object' &&
    body !== null &&
    typeof (body as Record<string, unknown>).workspaceSlug === 'string'
  ) {
    const b = body as Record<string, unknown>;
    finalHeaders['x-member-token'] = signMemberSessionToken({
      slug: String(b.workspaceSlug),
      memberName: typeof b.memberName === 'string' ? b.memberName : 'Tester',
      memberRole: typeof b.memberRole === 'string' ? b.memberRole : 'BUILDER',
    });
  }
  return new Request(url, {
    method,
    headers: finalHeaders,
    body:
      body !== undefined
        ? typeof body === 'string'
          ? body
          : JSON.stringify(body)
        : undefined,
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

describe('Boundary & Adversarial Probes: POST /api/bouncer-audit', () => {
  const validHeaders = { 'x-admin-passcode': 'Secret-Pass-123' };
  const baseEnv = makeEnv({
    ADMIN_PASSCODE: 'Secret-Pass-123',
    OPENAI_API_KEY: 'sk-test',
    BOUNCER_MODEL: 'gpt-4o-mini',
  });

  it('rejects malformed, empty, non-object JSON bodies with 400 INVALID_INPUT', async () => {
    const store = createFallbackStore();
    const openAICreate = vi.fn();
    const handler = createBouncerAuditHandler({
      repo: createAuditRepo(store),
      getEnv: baseEnv,
      createOpenAI: makeMockOpenAI(openAICreate),
    });

    for (const badBody of ['{not-json', '', 'null', '[1, 2, 3]', '"hello"', '42']) {
      const res = await handler(
        makePostRequest('https://nottoday.test/api/bouncer-audit', badBody, validHeaders)
      );
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('INVALID_INPUT');
    }

    expect(openAICreate).not.toHaveBeenCalled();
  });

  it('enforces tasks count (1..15), task title length (1..240), and weeklyNorthStar (1..280)', async () => {
    const store = createFallbackStore();
    const openAICreate = vi.fn().mockImplementation(async (args: any) => {
      const userMsg = JSON.parse(args.messages[1].content) as { tasks: string[] };
      return {
        choices: [
          {
            message: {
              content: JSON.stringify({
                audits: userMsg.tasks.map((title) => ({
                  title,
                  alignment_score: 90,
                  verdict: 'ALIGNED',
                  diagnosis: 'Aligned with weekly milestone.',
                })),
              }),
            },
          },
        ],
      };
    });

    const handler = createBouncerAuditHandler({
      repo: createAuditRepo(store),
      getEnv: baseEnv,
      createOpenAI: makeMockOpenAI(openAICreate),
    });

    // Empty tasks
    const emptyTasks = await handler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        { weeklyNorthStar: 'Ship MVP', tasks: [] },
        validHeaders
      )
    );
    expect(emptyTasks.status).toBe(400);
    expect((await emptyTasks.json()).code).toBe('INVALID_INPUT');

    // > 15 tasks (16)
    const sixteenTasks = await handler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        {
          weeklyNorthStar: 'Ship MVP',
          tasks: Array.from({ length: 16 }, (_, i) => `Task ${i + 1}`),
        },
        validHeaders
      )
    );
    expect(sixteenTasks.status).toBe(400);
    expect((await sixteenTasks.json()).code).toBe('INVALID_INPUT');

    // > 240 char task title (241)
    const longTask = await handler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        {
          weeklyNorthStar: 'Ship MVP',
          tasks: ['x'.repeat(241)],
        },
        validHeaders
      )
    );
    expect(longTask.status).toBe(400);
    expect((await longTask.json()).code).toBe('INVALID_INPUT');

    // Whitespace-only weeklyNorthStar
    const wsNorthStar = await handler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        {
          weeklyNorthStar: '   \t\n  ',
          tasks: ['Valid task'],
        },
        validHeaders
      )
    );
    expect(wsNorthStar.status).toBe(400);
    expect((await wsNorthStar.json()).code).toBe('INVALID_INPUT');

    // > 280 char weeklyNorthStar (281)
    const longNorthStar = await handler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        {
          weeklyNorthStar: 'n'.repeat(281),
          tasks: ['Valid task'],
        },
        validHeaders
      )
    );
    expect(longNorthStar.status).toBe(400);
    expect((await longNorthStar.json()).code).toBe('INVALID_INPUT');

    // Exact upper boundaries: 15 tasks, 240-char task title, 280-char northStar
    const boundaryOk = await handler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        {
          weeklyNorthStar: 'n'.repeat(280),
          tasks: Array.from({ length: 15 }, (_, i) =>
            i === 0 ? 't'.repeat(240) : `Task ${i + 1}`
          ),
        },
        validHeaders
      )
    );
    expect(boundaryOk.status).toBe(200);
    const json = await boundaryOk.json();
    expect(json.totalTasks).toBe(15);
    expect(json.audits[0].title).toHaveLength(240);
  });

  it('rejects wrong x-admin-passcode case and internal whitespace with 401', async () => {
    const store = createFallbackStore();
    const openAICreate = vi.fn();
    const handler = createBouncerAuditHandler({
      repo: createAuditRepo(store),
      getEnv: baseEnv,
      createOpenAI: makeMockOpenAI(openAICreate),
    });

    for (const badPasscode of [
      'secret-pass-123', // wrong case
      'SECRET-PASS-123', // wrong case
      'Secret Pass 123', // internal whitespace mismatch
      '   ', // whitespace only
    ]) {
      const res = await handler(
        makePostRequest(
          'https://nottoday.test/api/bouncer-audit',
          { weeklyNorthStar: 'Ship MVP', tasks: ['Task 1'] },
          { 'x-admin-passcode': badPasscode }
        )
      );
      expect(res.status).toBe(401);
      expect((await res.json()).code).toBe('INVALID_PASSCODE');
    }

    expect(openAICreate).not.toHaveBeenCalled();
  });

  it('clamps out-of-range alignment_score (150 -> 100, -5 -> 0) and rejects invalid verdicts or missing/empty audits with 502', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);

    // 1. Out-of-range scores clamped cleanly
    const clampClient = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              audits: [
                {
                  title: 'Over-scored task',
                  alignment_score: 150,
                  verdict: 'ALIGNED',
                  diagnosis: 'Clamped to 100.',
                },
                {
                  title: 'Negative-scored task',
                  alignment_score: -5,
                  verdict: 'BUSYWORK',
                  diagnosis: 'Clamped to 0.',
                },
              ],
            }),
          },
        },
      ],
    });

    const clampHandler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: baseEnv,
      createOpenAI: makeMockOpenAI(clampClient),
    });

    const clampRes = await clampHandler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        {
          weeklyNorthStar: 'Ship MVP',
          tasks: ['Over-scored task', 'Negative-scored task'],
        },
        validHeaders
      )
    );
    expect(clampRes.status).toBe(200);
    const clampJson = await clampRes.json();
    expect(clampJson.audits[0].alignment_score).toBe(100);
    expect(clampJson.audits[1].alignment_score).toBe(0);

    // 2. Invalid verdict string -> 502
    const badVerdictClient = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              audits: [
                {
                  title: 'Task',
                  alignment_score: 50,
                  verdict: 'MAYBE_LATER',
                  diagnosis: 'Invalid verdict.',
                },
              ],
            }),
          },
        },
      ],
    });
    const badVerdictHandler = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: baseEnv,
      createOpenAI: makeMockOpenAI(badVerdictClient),
    });
    const badVerdictRes = await badVerdictHandler(
      makePostRequest(
        'https://nottoday.test/api/bouncer-audit',
        { weeklyNorthStar: 'Ship MVP', tasks: ['Task'] },
        validHeaders
      )
    );
    expect(badVerdictRes.status).toBe(502);
    expect((await badVerdictRes.json()).code).toBe('GATEWAY_UPSTREAM_ERROR');

    // 3. Missing or empty audits array -> 502
    for (const payload of [{}, { audits: [] }, { audits: 'not-an-array' }]) {
      const missingAuditsHandler = createBouncerAuditHandler({
        repo: auditRepo,
        getEnv: baseEnv,
        createOpenAI: makeMockOpenAI(
          vi.fn().mockResolvedValue({
            choices: [{ message: { content: JSON.stringify(payload) } }],
          })
        ),
      });

      const res = await missingAuditsHandler(
        makePostRequest(
          'https://nottoday.test/api/bouncer-audit',
          { weeklyNorthStar: 'Ship MVP', tasks: ['Task'] },
          validHeaders
        )
      );
      expect(res.status).toBe(502);
      expect((await res.json()).code).toBe('GATEWAY_UPSTREAM_ERROR');
    }
  });
});

describe('Boundary & Adversarial Probes: Workspaces, Manifests & Icebox', () => {
  it('rejects invalid workspace slug formats and accepts valid 3-32 char boundary slugs', async () => {
    const store = createFallbackStore();
    const handler = createWorkspacesHandler({ repo: createWorkspaceRepo(store) });

    const invalidSlugs = [
      'A',
      'ab',
      '-bad',
      'bad-',
      'too_long_slug_exceeding_32_characters_here',
      'a'.repeat(33),
      'bad_slug',
      'bad slug',
    ];

    for (const slug of invalidSlugs) {
      const res = await handler(
        makeJsonRequest('https://nottoday.test/api/workspaces', 'POST', {
          mode: 'create',
          slug,
          memberName: 'Alex Rivera',
        })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('INVALID_INPUT');
    }

    for (const validSlug of ['abc', `a${'b'.repeat(30)}c`]) {
      const res = await handler(
        makeJsonRequest('https://nottoday.test/api/workspaces', 'POST', {
          mode: 'create',
          slug: validSlug,
          memberName: 'Alex Rivera',
        })
      );
      expect(res.status).toBe(201);
    }
  });

  it('safely persists SQL-like strings in memberName, title, and weeklyNorthStar without injection or corruption', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo });
    const manifestsHandler = createManifestsHandler({ repo });
    const iceboxHandler = createIceboxHandler({ repo });

    const sqlMember = "Robert'); DROP TABLE daily_manifests;--";
    const sqlNorthStar = "1=1; DELETE FROM workspaces WHERE 'a'='a';--";
    const sqlTitle = "'; INSERT INTO icebox_items VALUES ('hacked'); --";

    const createRes = await workspacesHandler(
      makeJsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'create',
        slug: 'sql-probe-team',
        weeklyNorthStar: sqlNorthStar,
        memberName: sqlMember,
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.workspace.weekly_north_star).toBe(sqlNorthStar);
    expect(created.currentMemberManifest.member_name).toBe(sqlMember);

    const sealRes = await manifestsHandler(
      makeJsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'sql-probe-team',
        memberName: sqlMember,
        isSealed: true,
        bouncedCount: 1,
        slots: [{ title: sqlTitle, alignmentScore: 90, completed: false }],
      })
    );
    expect(sealRes.status).toBe(200);
    const sealed = await sealRes.json();
    expect(sealed.manifest.slots[0].task_title).toBe(sqlTitle);

    const iceRes = await iceboxHandler(
      makeJsonRequest('https://nottoday.test/api/icebox', 'POST', {
        workspaceSlug: 'sql-probe-team',
        title: sqlTitle,
        bounceCategory: 'SCOPE_CREEP',
        alignmentScore: 15,
      })
    );
    expect(iceRes.status).toBe(201);
    expect((await iceRes.json()).item.title).toBe(sqlTitle);

    const fetchRes = await workspacesHandler(
      new Request('https://nottoday.test/api/workspaces?slug=sql-probe-team', {
        method: 'GET',
      })
    );
    expect(fetchRes.status).toBe(200);
    const bundle = await fetchRes.json();
    expect(bundle.workspace.weekly_north_star).toBe(sqlNorthStar);
    expect(bundle.manifests).toHaveLength(1);
    expect(bundle.iceboxItems).toHaveLength(1);
  });

  it('enforces manifest slot limits (0..3), rejects invalid/non-existent PATCH slotOrder, and enforces workspaceSlug scope on DELETE /api/icebox', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo });
    const manifestsHandler = createManifestsHandler({ repo });
    const iceboxHandler = createIceboxHandler({ repo });

    // Create a second workspace
    await workspacesHandler(
      makeJsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'create',
        slug: 'other-team-w50',
        memberName: 'Jordan',
      })
    );

    // Seal with 4 slots -> 400
    const fourSlotsRes = await manifestsHandler(
      makeJsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Jordan',
        isSealed: true,
        bouncedCount: 0,
        slots: [
          { title: 'Slot 1', alignmentScore: 90, completed: false },
          { title: 'Slot 2', alignmentScore: 90, completed: false },
          { title: 'Slot 3', alignmentScore: 90, completed: false },
          { title: 'Slot 4', alignmentScore: 90, completed: false },
        ],
      })
    );
    expect(fourSlotsRes.status).toBe(400);
    expect((await fourSlotsRes.json()).code).toBe('MAX_SLOTS_EXCEEDED');

    // Seal with 0 slots -> 400 EMPTY_SEAL_REJECTED
    const zeroSlotsRes = await manifestsHandler(
      makeJsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Jordan',
        isSealed: true,
        bouncedCount: 0,
        slots: [],
      })
    );
    expect(zeroSlotsRes.status).toBe(400);
    expect((await zeroSlotsRes.json()).code).toBe('EMPTY_SEAL_REJECTED');

    // Seal with 1 slot, then toggle non-existent slotOrder 2 -> 404, invalid slotOrder 4 -> 400
    await manifestsHandler(
      makeJsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Jordan',
        isSealed: true,
        bouncedCount: 0,
        slots: [{ title: 'Only Slot', alignmentScore: 92, completed: false }],
      })
    );

    const missingSlotToggle = await manifestsHandler(
      makeJsonRequest('https://nottoday.test/api/manifests', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Jordan',
        slotOrder: 2,
        completed: true,
      })
    );
    expect(missingSlotToggle.status).toBe(404);
    expect((await missingSlotToggle.json()).code).toBe('NOT_FOUND');

    const badSlotOrderToggle = await manifestsHandler(
      makeJsonRequest('https://nottoday.test/api/manifests', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Jordan',
        slotOrder: 5,
        completed: true,
      })
    );
    expect(badSlotOrderToggle.status).toBe(400);
    expect((await badSlotOrderToggle.json()).code).toBe('INVALID_INPUT');

    // Add icebox item to core-product-w50, try deleting via wrong workspaceSlug
    const addRes = await iceboxHandler(
      makeJsonRequest('https://nottoday.test/api/icebox', 'POST', {
        workspaceSlug: 'core-product-w50',
        title: 'Protected item',
        bounceCategory: 'BUSYWORK',
        alignmentScore: 12,
      })
    );
    const createdItem = (await addRes.json()).item;

    const badUuidDelete = await iceboxHandler(
      new Request(
        'https://nottoday.test/api/icebox?id=bad-uuid&workspaceSlug=core-product-w50',
        { method: 'DELETE' }
      )
    );
    expect(badUuidDelete.status).toBe(400);
    expect((await badUuidDelete.json()).code).toBe('INVALID_INPUT');

    const wrongSlugDelete = await iceboxHandler(
      new Request(
        `https://nottoday.test/api/icebox?id=${createdItem.id}&workspaceSlug=other-team-w50`,
        {
          method: 'DELETE',
          headers: {
            'x-member-token': signMemberSessionToken({
              slug: 'other-team-w50',
              memberName: 'Attacker',
              memberRole: 'BUILDER',
            }),
          },
        }
      )
    );
    expect(wrongSlugDelete.status).toBe(404);
    expect((await wrongSlugDelete.json()).code).toBe('NOT_FOUND');
    // Verify item was NOT deleted from core-product-w50
    expect(store.iceboxItems.some((i) => i.id === createdItem.id)).toBe(true);
  });
});

describe('Schema & Migration Consistency Check', () => {
  it('ensures db/schema.sql matches migration DDL and all repository SQL references valid tables, columns, and casts', () => {
    const rootDir = path.resolve(__dirname, '..');
    const schemaSql = fs
      .readFileSync(path.join(rootDir, 'db/schema.sql'), 'utf8')
      .trim();
    const migrationSql = fs.readFileSync(
      path.join(rootDir, 'netlify/database/migrations/20261205000000_init.sql'),
      'utf8'
    );
    const migrationDdl = migrationSql
      .split('-- Idempotent seed data')[0]
      .trim();

    expect(migrationDdl).toBe(schemaSql);

    // Parse table -> Set<column> from schema.sql
    const tableColumns = new Map<string, Set<string>>();
    const tableRegex = /CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\);/g;
    for (const match of schemaSql.matchAll(tableRegex)) {
      const tableName = match[1];
      const body = match[2];
      const cols = new Set<string>();
      for (const rawLine of body.split('\n')) {
        const line = rawLine.trim();
        if (!line || line.startsWith('UNIQUE') || line.startsWith('CHECK')) {
          continue;
        }
        const colMatch = line.match(/^([a-z_][a-z0-9_]*)\s+/);
        if (colMatch) {
          cols.add(colMatch[1]);
        }
      }
      tableColumns.set(tableName, cols);
    }

    expect(Array.from(tableColumns.keys()).sort()).toEqual([
      'ai_audit_items',
      'ai_audit_runs',
      'ai_quota_usage',
      'daily_manifests',
      'icebox_items',
      'manifest_slots',
      'team_notifications',
      'workspace_members',
      'workspaces',
    ]);

    const auditRepoSrc = fs.readFileSync(
      path.join(rootDir, 'netlify/lib/audit-repo.ts'),
      'utf8'
    );
    const workspaceRepoSrc = fs.readFileSync(
      path.join(rootDir, 'netlify/lib/workspace-repo.ts'),
      'utf8'
    );
    const combinedSqlSrc = `${auditRepoSrc}\n${workspaceRepoSrc}`;

    // Verify all table references in SQL statements exist in schema.sql
    const tableRefRegex = /\b(?:FROM|INTO|UPDATE)\s+([a-z_][a-z0-9_]*)\b/g;
    for (const match of combinedSqlSrc.matchAll(tableRefRegex)) {
      const refTable = match[1];
      expect(tableColumns.has(refTable)).toBe(true);
    }

    // Verify key explicit Postgres parameter casts are present
    expect(auditRepoSrc).toContain('COUNT(*)::int');
    expect(auditRepoSrc).toContain('::uuid[]');
    expect(workspaceRepoSrc).toContain('manifest_date::text AS manifest_date');
    expect(workspaceRepoSrc).toContain('ANY(${manifestIds}::uuid[])');
    expect(workspaceRepoSrc).toContain('WHERE id = ${id}::uuid');
  });
});

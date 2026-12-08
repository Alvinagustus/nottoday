import { describe, expect, it, vi } from 'vitest';
import { createAiAssistHandler } from '../netlify/functions/ai-assist.mts';
import { createBouncerAuditHandler } from '../netlify/functions/bouncer-audit.mts';
import { createEodWrapupHandler } from '../netlify/functions/eod-wrapup.mts';
import { createIceboxHandler } from '../netlify/functions/icebox.mts';
import { createManifestsHandler } from '../netlify/functions/manifests.mts';
import { createProofLogsHandler } from '../netlify/functions/proof-logs.mts';
import { createTeamActionsHandler } from '../netlify/functions/team-actions.mts';
import { createWorkspacesHandler } from '../netlify/functions/workspaces.mts';
import { createAuditRepo } from '../netlify/lib/audit-repo.ts';
import { createFallbackStore } from '../netlify/lib/fallback-store.ts';
import {
  MissingSigningSecretError,
  signMemberSessionToken,
} from '../netlify/lib/security.ts';
import { createWorkspaceRepo } from '../netlify/lib/workspace-repo.ts';

const env = (values: Record<string, string | undefined>) => (k: string) => values[k];
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://nottoday.test${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const mockAI = (create: (args: any) => Promise<any>) => () => ({
  chat: { completions: { create } },
});
const reply = (obj: unknown, wrap = false) =>
  Promise.resolve({
    choices: [{ message: { content: wrap ? '```json\n' + JSON.stringify(obj) + '\n```' : JSON.stringify(obj) } }],
  });

describe('POST /api/ai-assist', () => {
  const auth = { 'x-admin-passcode': 'pw' };

  it('401 without a valid passcode and never calls OpenAI', async () => {
    const create = vi.fn();
    const h = createAiAssistHandler({ getEnv: env({ ADMIN_PASSCODE: 'pw' }), createOpenAI: mockAI(create) });
    const body = { mode: 'sharpen_goal', draftGoal: 'x' };
    expect((await h(post('/api/ai-assist', body))).status).toBe(401);
    expect((await h(post('/api/ai-assist', body, { 'x-admin-passcode': 'bad' }))).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it('sharpen_goal returns sharpened goal', async () => {
    const h = createAiAssistHandler({
      getEnv: env({ ADMIN_PASSCODE: 'pw' }),
      createOpenAI: mockAI(() => reply({ sharpenedGoal: 'Ship login by 5pm', reason: 'Specific' }, true)),
    });
    const res = await h(post('/api/ai-assist', { mode: 'sharpen_goal', draftGoal: 'work on login', memberRole: 'DEV' }, auth));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ mode: 'sharpen_goal', sharpenedGoal: 'Ship login by 5pm', reason: 'Specific' });
    expect(json.latencyMs).toBeGreaterThan(0);
    expect(typeof json.modelUsed).toBe('string');
  });

  it('midday_triage clamps score and validates decision', async () => {
    const h = createAiAssistHandler({
      getEnv: env({ ADMIN_PASSCODE: 'pw' }),
      createOpenAI: mockAI(() => reply({ decision: 'URGENT_SWAP', score: 140, reason: 'Blocks launch' })),
    });
    const res = await h(post('/api/ai-assist', { mode: 'midday_triage', idea: 'fix prod', weeklyNorthStar: 'Launch', currentSlots: ['a'] }, auth));
    expect(await res.json()).toMatchObject({ mode: 'midday_triage', decision: 'URGENT_SWAP', score: 100 });
  });

  it('eod_brief returns note and tags; falls back across BOUNCER_MODEL chain', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockImplementationOnce(() => reply({ handoffNote: 'Done A, B left.', suggestedTags: [{ name: 'Sam', reason: 'QA' }] }));
    const h = createAiAssistHandler({
      getEnv: env({ ADMIN_PASSCODE: 'pw', BOUNCER_MODEL: 'm1, m2' }),
      createOpenAI: mockAI(create),
    });
    const res = await h(
      post('/api/ai-assist', { mode: 'eod_brief', weeklyNorthStar: 'Launch', completedSlots: ['A'], unfinishedSlots: ['B'] }, auth)
    );
    const json = await res.json();
    expect(json).toMatchObject({ mode: 'eod_brief', handoffNote: 'Done A, B left.', modelUsed: 'm2' });
    expect(json.suggestedTags).toEqual([{ name: 'Sam', reason: 'QA' }]);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('400 on unknown mode', async () => {
    const h = createAiAssistHandler({ getEnv: env({ ADMIN_PASSCODE: 'pw' }), createOpenAI: mockAI(vi.fn()) });
    expect((await h(post('/api/ai-assist', { mode: 'nope' }, auth))).status).toBe(400);
  });
});

describe('POST /api/team-actions', () => {
  const slug = 'core-product-w50';
  const base = { workspaceSlug: slug, actorName: 'Lead', actorRole: 'TEAM LEADER' };

  async function run(store: ReturnType<typeof createFallbackStore>, body: Record<string, unknown>) {
    const h = createTeamActionsHandler({ repo: createWorkspaceRepo(store) });
    const merged = { ...base, ...body };
    const token = signMemberSessionToken({
      slug: String(merged.workspaceSlug),
      memberName: String(merged.actorName),
      memberRole: String(merged.actorRole),
    });
    const res = await h(post('/api/team-actions', merged, { 'x-member-token': token }));
    return { res, json: await res.json() };
  }

  it('ASSIGN adds a slot and nudges the target; full manifest yields TASK_AVAILABLE', async () => {
    const store = createFallbackStore();
    const { res, json } = await run(store, { action: 'ASSIGN', targetName: 'Dana', targetRole: 'DEV', taskTitle: 'Write docs' });
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    const dana = json.manifests.find((m: any) => m.member_name === 'Dana');
    expect(dana.slots.map((s: any) => s.task_title)).toEqual(['Write docs']);
    expect(json.notifications.some((n: any) => n.kind === 'LEADER_NUDGE' && n.recipient_name === 'Dana (DEV)')).toBe(true);

    for (const t of ['T2', 'T3', 'T4', 'T5']) {
      await run(store, { action: 'ASSIGN', targetName: 'Dana', targetRole: 'DEV', taskTitle: t });
    }
    const final = await run(store, { action: 'ASSIGN', targetName: 'Dana', targetRole: 'DEV', taskTitle: 'T6' });
    const d = final.json.manifests.find((m: any) => m.member_name === 'Dana');
    expect(d.slots).toHaveLength(4);
    expect(final.json.notifications.some((n: any) => n.kind === 'TASK_AVAILABLE')).toBe(true);
  });

  async function seedCompleted(store: ReturnType<typeof createFallbackStore>) {
    await run(store, { action: 'ASSIGN', targetName: 'Dana', targetRole: 'DEV', taskTitle: 'Ship API' });
    await createWorkspaceRepo(store).toggleSlotCompletion({
      workspaceSlug: slug, memberName: 'Dana', slotOrder: 1, completed: true, proofNote: 'done',
    });
  }

  it('REVISION reopens the completed slot', async () => {
    const store = createFallbackStore();
    await seedCompleted(store);
    const { json } = await run(store, { action: 'REVISION', targetName: 'Dana', taskTitle: 'Ship API', note: 'add tests' });
    const slot = json.manifests.find((m: any) => m.member_name === 'Dana').slots[0];
    expect(slot.completed).toBe(false);
    expect(slot.completed_at).toBeNull();
    expect(slot.proof_note).toBe('Revision requested by Lead: add tests');
    expect(json.notifications.some((n: any) => n.kind === 'LEADER_NUDGE')).toBe(true);
  });

  it('FLAG_BUG reopens slot, tags target and CCs TEAM_LEAD', async () => {
    const store = createFallbackStore();
    await seedCompleted(store);
    const { json } = await run(store, { action: 'FLAG_BUG', targetName: 'Dana', slotOrder: 1, note: '500 error' });
    expect(json.manifests.find((m: any) => m.member_name === 'Dana').slots[0].completed).toBe(false);
    const kinds = json.notifications.map((n: any) => `${n.kind}>${n.recipient_name}`);
    expect(kinds).toContain('HANDOFF_TAG>Dana');
    expect(kinds).toContain('OVERLAP_ALERT>TEAM_LEAD');
  });

  it('NUDGE inserts LEADER_NUDGE; validates input and missing workspace', async () => {
    const store = createFallbackStore();
    const { json } = await run(store, { action: 'NUDGE', targetName: 'ALL_TEAM' });
    expect(json.notifications[0]).toMatchObject({ kind: 'LEADER_NUDGE', recipient_name: 'ALL_TEAM' });
    expect((await run(store, { action: 'BOGUS', targetName: 'x' })).res.status).toBe(400);
    expect((await run(store, { action: 'NUDGE', targetName: 'x', workspaceSlug: 'nope-w1' })).res.status).toBe(404);
  });

  it('manifests PATCH completed=true writes idempotent downstream HANDOFF_TAG notifications', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const ws = store.workspaces[0];
    await repo.saveOrSealManifest({
      workspaceSlug: ws.slug, memberName: 'Lena', memberRole: 'TEAM LEADER', isSealed: true,
      bouncedCount: 0, focusScore: 90, slots: [{ title: 'Plan sprint', alignmentScore: 90, completed: false }],
    });
    const h = createManifestsHandler({ repo });
    const lenaToken = signMemberSessionToken({
      slug: ws.slug,
      memberName: 'Lena',
      memberRole: 'TEAM LEADER',
    });
    const patch = () =>
      h(new Request('https://nottoday.test/api/manifests', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-member-token': lenaToken,
        },
        body: JSON.stringify({ workspaceSlug: ws.slug, memberName: 'Lena', slotOrder: 1, completed: true }),
      }));
    expect((await patch()).status).toBe(200);
    await patch();
    const tags = store.teamNotifications.filter((n) => n.kind === 'HANDOFF_TAG' && n.sender_name === 'Lena');
    const keys = tags.map((n) => n.recipient_name);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('role-aware POST /api/bouncer-audit', () => {
  it('passes role + teammate context to the prompt and returns recommendation fields', async () => {
    const create = vi.fn(() =>
      reply({
        audits: [
          { title: 'Build login', alignment_score: 90, verdict: 'ALIGNED', diagnosis: 'Core.', recommended_for_today: true, overlap_with: 'Sam', suggested_owner_role: 'DEV' },
          { title: 'Logo polish', alignment_score: 20, verdict: 'BUSYWORK', diagnosis: 'Cosmetic.', recommended_for_today: true, overlap_with: null, suggested_owner_role: null },
        ],
      })
    );
    const h = createBouncerAuditHandler({
      repo: createAuditRepo(createFallbackStore()),
      getEnv: env({ ADMIN_PASSCODE: 'pw' }),
      createOpenAI: mockAI(create),
    });
    const slots = Array.from({ length: 20 }, (_, i) => ({ memberName: 'Sam', memberRole: 'DEV', title: 'x'.repeat(150) + i }));
    const res = await h(
      post('/api/bouncer-audit', { weeklyNorthStar: 'Launch', tasks: ['Build login', 'Logo polish'], memberRole: 'DEV', teammateSlots: slots }, { 'x-admin-passcode': 'pw' })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.audits[0]).toMatchObject({ recommended_for_today: true, overlap_with: 'Sam', suggested_owner_role: 'DEV' });
    expect(json.audits[1].recommended_for_today).toBe(false); // only ALIGNED may be recommended
    const sent = JSON.parse((create.mock.calls[0] as any)[0].messages[1].content);
    expect(sent.memberRole).toBe('DEV');
    expect(sent.teammateSlots).toHaveLength(12);
    expect(sent.teammateSlots[0].title.length).toBe(100);
  });

  it('stays backward compatible without role context', async () => {
    const create = vi.fn(() => reply({ audits: [{ title: 'A', alignment_score: 80, verdict: 'ALIGNED', diagnosis: 'ok' }] }));
    const h = createBouncerAuditHandler({
      repo: createAuditRepo(createFallbackStore()),
      getEnv: env({ ADMIN_PASSCODE: 'pw' }),
      createOpenAI: mockAI(create),
    });
    const res = await h(post('/api/bouncer-audit', { weeklyNorthStar: 'L', tasks: ['A'] }, { 'x-admin-passcode': 'pw' }));
    const json = await res.json();
    expect(json.audits[0]).not.toHaveProperty('recommended_for_today');
  });

  it('enforces optional Room Passcode on join and never leaks passcode in API responses', async () => {
    const store = createFallbackStore();
    const h = createWorkspacesHandler({ repo: createWorkspaceRepo(store) });

    const createRes = await h(
      post('/api/workspaces', {
        mode: 'create',
        slug: 'locked-room-99',
        name: 'Locked Live Team',
        memberName: 'Dr. Nadia',
        memberRole: 'TEAM LEADER',
        roomPasscode: 'clinic-4829',
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.workspace.has_passcode).toBe(true);
    expect(JSON.stringify(created)).not.toContain('clinic-4829');

    // Join without passcode -> 403
    const missingPassRes = await h(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'locked-room-99',
        memberName: 'Stranger',
        memberRole: 'MEMBER',
      })
    );
    expect(missingPassRes.status).toBe(403);
    expect((await missingPassRes.json()).code).toBe('ROOM_PASSCODE_REQUIRED');

    // Join with wrong passcode -> 403
    const wrongPassRes = await h(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'locked-room-99',
        memberName: 'Stranger',
        memberRole: 'MEMBER',
        roomPasscode: 'wrong-pin',
      })
    );
    expect(wrongPassRes.status).toBe(403);

    // Join with correct passcode -> 200
    const validJoinRes = await h(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'locked-room-99',
        memberName: 'Raka',
        memberRole: 'BACKEND ENG',
        roomPasscode: 'clinic-4829',
      })
    );
    expect(validJoinRes.status).toBe(200);
    const joined = await validJoinRes.json();
    expect(joined.workspace.slug).toBe('locked-room-99');
    expect(JSON.stringify(joined)).not.toContain('clinic-4829');
  });

  it('persists SHARE_IDEA as TASK_AVAILABLE, labels peer NUDGE as HANDOFF_TAG, and re-notifies after a bug fix', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const actionsHandler = createTeamActionsHandler({ repo });
    const manifestsHandler = createManifestsHandler({ repo });

    // Seed workspace with Bram (BACKEND ENG) and Tio (QA AUDITOR)
    await repo.createWorkspace({
      slug: 'ev-retest',
      name: 'EV Retest',
      weeklyNorthStar: 'Launch EV charger beta',
      memberName: 'Hendra',
      memberRole: 'TEAM LEADER',
    });
    await repo.joinWorkspace({
      slug: 'ev-retest',
      memberName: 'Bram',
      memberRole: 'BACKEND ENG',
    });
    await repo.joinWorkspace({
      slug: 'ev-retest',
      memberName: 'Tio',
      memberRole: 'QA AUDITOR',
    });
    await repo.saveOrSealManifest({
      workspaceSlug: 'ev-retest',
      memberName: 'Bram',
      memberRole: 'BACKEND ENG',
      isSealed: true,
      bouncedCount: 0,
      focusScore: 95,
      slots: [{ title: 'Implement OCPP webhook lock', alignmentScore: 95, completed: false }],
    });

    const bramToken = signMemberSessionToken({
      slug: 'ev-retest',
      memberName: 'Bram',
      memberRole: 'BACKEND ENG',
    });
    const tioToken = signMemberSessionToken({
      slug: 'ev-retest',
      memberName: 'Tio',
      memberRole: 'QA AUDITOR',
    });

    // 1. SHARE_IDEA -> TASK_AVAILABLE
    const shareRes = await actionsHandler(
      post(
        '/api/team-actions',
        {
          workspaceSlug: 'ev-retest',
          actorName: 'Bram',
          actorRole: 'BACKEND ENG',
          action: 'SHARE_IDEA',
          targetName: 'Tio',
          targetRole: 'QA AUDITOR',
          taskTitle: 'Test OCPP reconnect on flaky 4G',
        },
        { 'x-member-token': bramToken }
      )
    );
    expect(shareRes.status).toBe(200);
    const shareJson = await shareRes.json();
    expect(shareJson.notifications.some((n: any) => n.kind === 'TASK_AVAILABLE')).toBe(true);

    // 2. Peer NUDGE -> HANDOFF_TAG (NOT LEADER_NUDGE!)
    const peerRes = await actionsHandler(
      post(
        '/api/team-actions',
        {
          workspaceSlug: 'ev-retest',
          actorName: 'Bram',
          actorRole: 'BACKEND ENG',
          action: 'NUDGE',
          targetName: 'Tio',
          note: 'Ready for your staging check!',
        },
        { 'x-member-token': bramToken }
      )
    );
    const peerJson = await peerRes.json();
    expect(
      peerJson.notifications.some(
        (n: any) =>
          n.kind === 'HANDOFF_TAG' && n.message.includes('Ready for your staging check!')
      )
    ).toBe(true);

    // 3. Complete -> Flag Bug -> Re-complete -> must re-notify Tio & TEAM_LEAD!
    await manifestsHandler(
      new Request('https://nottoday.test/api/manifests', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-member-token': bramToken,
        },
        body: JSON.stringify({
          workspaceSlug: 'ev-retest',
          memberName: 'Bram',
          slotOrder: 1,
          completed: true,
          proofNote: 'First pass done',
        }),
      })
    );
    const afterFirstCount = store.teamNotifications.length;
    expect(
      store.teamNotifications.some(
        (n) => n.recipient_name === 'TEAM_LEAD' && n.kind === 'EOD_SUMMARY'
      )
    ).toBe(true);

    // Slight timestamp separation so revision is strictly after initial handoff
    await new Promise((r) => setTimeout(r, 15));
    await actionsHandler(
      post(
        '/api/team-actions',
        {
          workspaceSlug: 'ev-retest',
          actorName: 'Tio',
          actorRole: 'QA AUDITOR',
          action: 'FLAG_BUG',
          targetName: 'Bram',
          targetRole: 'BACKEND ENG',
          slotOrder: 1,
          note: '10s timeout bug',
        },
        { 'x-member-token': tioToken }
      )
    );
    const afterBugCount = store.teamNotifications.length;

    await new Promise((r) => setTimeout(r, 15));
    await manifestsHandler(
      new Request('https://nottoday.test/api/manifests', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-member-token': bramToken,
        },
        body: JSON.stringify({
          workspaceSlug: 'ev-retest',
          memberName: 'Bram',
          slotOrder: 1,
          completed: true,
          proofNote: 'Fixed 10s timeout',
        }),
      })
    );
    expect(store.teamNotifications.length).toBeGreaterThan(afterBugCount);
    expect(store.teamNotifications.length).toBeGreaterThan(afterFirstCount);
    expect(
      store.teamNotifications.some((n) => n.message.includes('fixed & re-completed'))
    ).toBe(true);
  });

  it('keeps OpenAI strict JSON schema properties identical to required for both roleAware=false and roleAware=true', async () => {
    const store = createFallbackStore();
    const capturedSchemas: Array<{ required: string[]; propKeys: string[] }> = [];
    const create = vi.fn().mockImplementation(async (args: any) => {
      const itemSchema = args.response_format.json_schema.schema.properties.audits.items;
      capturedSchemas.push({
        required: [...itemSchema.required].sort(),
        propKeys: Object.keys(itemSchema.properties).sort(),
      });
      return reply({
        audits: [
          {
            title: 'Ship checkout fix',
            alignment_score: 94,
            verdict: 'ALIGNED',
            diagnosis: 'Directly advances weekly goal.',
            ...(itemSchema.required.includes('recommended_for_today')
              ? {
                  recommended_for_today: true,
                  overlap_with: null,
                  suggested_owner_role: 'BACKEND ENG',
                }
              : {}),
          },
        ],
      });
    });

    const h = createBouncerAuditHandler({
      repo: createAuditRepo(store),
      getEnv: env({ ADMIN_PASSCODE: 'pw', OPENAI_API_KEY: 'sk-test' }),
      createOpenAI: mockAI(create),
    });

    // Non-role-aware call
    const res1 = await h(
      post(
        '/api/bouncer-audit',
        { weeklyNorthStar: 'Launch checkout', tasks: ['Ship checkout fix'] },
        { 'x-admin-passcode': 'pw' }
      )
    );
    expect(res1.status).toBe(200);

    // Role-aware call
    const res2 = await h(
      post(
        '/api/bouncer-audit',
        {
          weeklyNorthStar: 'Launch checkout',
          tasks: ['Ship checkout fix'],
          memberRole: 'BACKEND ENG',
        },
        { 'x-admin-passcode': 'pw' }
      )
    );
    expect(res2.status).toBe(200);

    expect(capturedSchemas).toHaveLength(2);
    expect(capturedSchemas[0].propKeys).toEqual(capturedSchemas[0].required);
    expect(capturedSchemas[0].propKeys).toEqual([
      'alignment_score',
      'diagnosis',
      'title',
      'verdict',
    ]);
    expect(capturedSchemas[1].propKeys).toEqual(capturedSchemas[1].required);
    expect(capturedSchemas[1].propKeys).toEqual([
      'alignment_score',
      'diagnosis',
      'overlap_with',
      'recommended_for_today',
      'suggested_owner_role',
      'title',
      'verdict',
    ]);
  });

  it('stores room_passcode hashed and enforces x-room-passcode (403) across all room endpoints', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const wsHandler = createWorkspacesHandler({ repo });
    const manifestsHandler = createManifestsHandler({ repo });
    const iceboxHandler = createIceboxHandler({ repo });
    const actionsHandler = createTeamActionsHandler({ repo });
    const eodHandler = createEodWrapupHandler({ customStore: store });

    const createRes = await wsHandler(
      post('/api/workspaces', {
        mode: 'create',
        slug: 'vault-room-42',
        name: 'Vault Room',
        weeklyNorthStar: 'Ship security hardening',
        memberName: 'Nadia',
        memberRole: 'TEAM LEADER',
        roomPasscode: 'pin-9090',
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    const storedHash = store.roomPasscodes?.[created.workspace.id];
    expect(storedHash).toBeDefined();
    expect(storedHash).not.toBe('pin-9090');
    expect(storedHash).toMatch(/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{64}$/);

    const pinHeaders = { 'x-room-passcode': 'pin-9090' };
    const wrongHeaders = { 'x-room-passcode': 'wrong-pin' };

    // GET /api/workspaces blocked without/with wrong PIN, allowed with PIN
    expect(
      (await wsHandler(new Request('https://nottoday.test/api/workspaces?slug=vault-room-42'))).status
    ).toBe(403);
    expect(
      (
        await wsHandler(
          new Request('https://nottoday.test/api/workspaces?slug=vault-room-42', {
            headers: wrongHeaders,
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await wsHandler(
          new Request('https://nottoday.test/api/workspaces?slug=vault-room-42', {
            headers: pinHeaders,
          })
        )
      ).status
    ).toBe(200);

    // PATCH /api/workspaces
    expect(
      (
        await wsHandler(
          new Request('https://nottoday.test/api/workspaces', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ slug: 'vault-room-42', weeklyNorthStar: 'Updated goal' }),
          })
        )
      ).status
    ).toBe(403);

    // POST /api/manifests
    expect(
      (
        await manifestsHandler(
          post('/api/manifests', {
            workspaceSlug: 'vault-room-42',
            memberName: 'Nadia',
            memberRole: 'TEAM LEADER',
            isSealed: true,
            bouncedCount: 0,
            slots: [{ title: 'Audit endpoints', alignmentScore: 95 }],
          })
        )
      ).status
    ).toBe(403);

    // POST /api/icebox
    expect(
      (
        await iceboxHandler(
          post('/api/icebox', {
            workspaceSlug: 'vault-room-42',
            title: 'Random side quest',
            bounceCategory: 'SCOPE_CREEP',
            alignmentScore: 15,
          })
        )
      ).status
    ).toBe(403);

    // POST /api/team-actions (with valid memberToken, missing room PIN -> 403)
    expect(
      (
        await actionsHandler(
          post(
            '/api/team-actions',
            {
              workspaceSlug: 'vault-room-42',
              actorName: 'Nadia',
              actorRole: 'TEAM LEADER',
              action: 'NUDGE',
              targetName: 'ALL_TEAM',
              note: 'Status check',
            },
            { 'x-member-token': created.memberToken }
          )
        )
      ).status
    ).toBe(403);

    // GET /api/eod-wrapup
    expect(
      (await eodHandler(new Request('https://nottoday.test/api/eod-wrapup?slug=vault-room-42'))).status
    ).toBe(403);
    expect(
      (
        await eodHandler(
          new Request('https://nottoday.test/api/eod-wrapup?slug=vault-room-42', {
            headers: pinHeaders,
          })
        )
      ).status
    ).toBe(200);
  });

  it('routes midday_triage to TypeSafe Jev System One first and falls back to OpenAI on upstream error', async () => {
    const auth = { 'x-admin-passcode': 'pw' };
    const openAICreate = vi.fn().mockImplementation(() =>
      reply({
        decision: 'PARK_ICEBOX',
        score: 22,
        reason: 'OpenAI fallback: cosmetic task can wait.',
      })
    );
    const jevSystemOne = vi.fn().mockResolvedValueOnce({
      model: 'jev-1.14.0',
      answers: {
        decision: { type: 'choice', choice: 'URGENT_SWAP', confidence: 0.94, probabilities: { URGENT_SWAP: 0.94, PARK_ICEBOX: 0.06 } },
        urgency: { type: 'noul', noul: 0.92 },
        reasonCategory: { type: 'choice', choice: 'PRODUCTION_BLOCKER', confidence: 0.91, probabilities: {} },
      },
    });

    const h = createAiAssistHandler({
      getEnv: env({ ADMIN_PASSCODE: 'pw', OPENAI_API_KEY: 'sk-test', TYPESAFE_API_KEY: 'ts-test' }),
      createOpenAI: mockAI(openAICreate),
      createTypeSafe: () => ({ systemOne: jevSystemOne }),
    });

    // 1. TypeSafe Jev primary path (zero OpenAI calls)
    const res1 = await h(
      post(
        '/api/ai-assist',
        {
          mode: 'midday_triage',
          idea: 'Production Stripe webhook returning 500 for all checkouts',
          weeklyNorthStar: 'Hit 100 paid checkout orders this week',
          currentSlots: ['Finish onboarding copy'],
        },
        auth
      )
    );
    expect(res1.status).toBe(200);
    const body1 = await res1.json();
    expect(body1.mode).toBe('midday_triage');
    expect(body1.decision).toBe('URGENT_SWAP');
    expect(body1.score).toBe(92);
    expect(body1.modelUsed).toBe('jev-1.14.0');
    expect(body1.reason).toContain('94% confidence');
    expect(jevSystemOne).toHaveBeenCalledTimes(1);
    expect(openAICreate).not.toHaveBeenCalled();

    // 2. TypeSafe throws -> seamless fallback to OpenAI
    jevSystemOne.mockRejectedValueOnce(new Error('Transient Jev upstream error'));
    const res2 = await h(
      post(
        '/api/ai-assist',
        {
          mode: 'midday_triage',
          idea: 'Tweak footer icon spacing by 2px',
          weeklyNorthStar: 'Hit 100 paid checkout orders this week',
        },
        auth
      )
    );
    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2.decision).toBe('PARK_ICEBOX');
    expect(body2.score).toBe(22);
    expect(body2.modelUsed).toBe('gpt-4.1-mini');
    expect(openAICreate).toHaveBeenCalledTimes(1);
  });

  it('enforces signed member tokens, leader-only ASSIGN/REVISION, manifest ownership, and local manifestDate', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const wsHandler = createWorkspacesHandler({ repo });
    const manifestsHandler = createManifestsHandler({ repo });
    const actionsHandler = createTeamActionsHandler({ repo });

    const localDate = '2026-12-09';

    // Leader creates room with local manifestDate -> receives signed memberToken
    const createRes = await wsHandler(
      post('/api/workspaces', {
        mode: 'create',
        slug: 'auth-room-77',
        name: 'Auth Room',
        weeklyNorthStar: 'Ship auth hardening',
        memberName: 'Nadia',
        memberRole: 'TEAM LEADER',
        manifestDate: localDate,
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(typeof created.memberToken).toBe('string');
    expect(created.currentMemberManifest.manifest_date).toBe(localDate);

    // Specialist joins room -> receives signed memberToken
    const joinRes = await wsHandler(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'auth-room-77',
        memberName: 'Raka',
        memberRole: 'BACKEND ENG',
        manifestDate: localDate,
      })
    );
    expect(joinRes.status).toBe(200);
    const joined = await joinRes.json();
    const rakaToken: string = joined.memberToken;
    const nadiaToken: string = created.memberToken;

    // 1. Specialist trying to spoof TEAM LEADER for ASSIGN -> 403 LEADER_ROLE_REQUIRED
    const spoofAssign = await actionsHandler(
      post(
        '/api/team-actions',
        {
          workspaceSlug: 'auth-room-77',
          actorName: 'Raka',
          actorRole: 'TEAM LEADER',
          action: 'ASSIGN',
          targetName: 'Nadia',
          taskTitle: 'Spoofed assignment',
        },
        { 'x-member-token': rakaToken }
      )
    );
    expect(spoofAssign.status).toBe(403);
    expect((await spoofAssign.json()).code).toBe('LEADER_ROLE_REQUIRED');

    // 2. Real Leader ASSIGN with valid token -> 200
    const realAssign = await actionsHandler(
      post(
        '/api/team-actions',
        {
          workspaceSlug: 'auth-room-77',
          actorName: 'Nadia',
          actorRole: 'TEAM LEADER',
          action: 'ASSIGN',
          targetName: 'Raka',
          targetRole: 'BACKEND ENG',
          taskTitle: 'Harden scrypt KDF',
          manifestDate: localDate,
        },
        { 'x-member-token': nadiaToken }
      )
    );
    expect(realAssign.status).toBe(200);

    // 3. Specialist trying to overwrite Leader's manifest -> 403 FORBIDDEN_MANIFEST_ACCESS
    const hijackManifest = await manifestsHandler(
      post(
        '/api/manifests',
        {
          workspaceSlug: 'auth-room-77',
          memberName: 'Nadia',
          memberRole: 'TEAM LEADER',
          manifestDate: localDate,
          isSealed: true,
          bouncedCount: 0,
          slots: [{ title: 'Hijacked slot', alignmentScore: 90 }],
        },
        { 'x-member-token': rakaToken }
      )
    );
    expect(hijackManifest.status).toBe(403);
    expect((await hijackManifest.json()).code).toBe('FORBIDDEN_MANIFEST_ACCESS');

    // 4. Specialist updating their OWN slot on localDate -> 200
    const ownSave = await manifestsHandler(
      post(
        '/api/manifests',
        {
          workspaceSlug: 'auth-room-77',
          memberName: 'Raka',
          memberRole: 'BACKEND ENG',
          manifestDate: localDate,
          isSealed: true,
          bouncedCount: 0,
          slots: [{ title: 'Harden scrypt KDF', alignmentScore: 95 }],
        },
        { 'x-member-token': rakaToken }
      )
    );
    expect(ownSave.status).toBe(200);

    const ownToggle = await manifestsHandler(
      new Request('https://nottoday.test/api/manifests', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-member-token': rakaToken,
        },
        body: JSON.stringify({
          workspaceSlug: 'auth-room-77',
          memberName: 'Raka',
          slotOrder: 1,
          completed: true,
          proofNote: 'Done on client local date',
          manifestDate: localDate,
        }),
      })
    );
    expect(ownToggle.status).toBe(200);
    const toggled = await ownToggle.json();
    expect(toggled.manifest.manifest_date).toBe(localDate);
    expect(toggled.manifest.slots[0].completed).toBe(true);
  });

  it('atomically counts failed AI attempts against durable quota and rate-limits repeated wrong room PINs', async () => {
    const store = createFallbackStore();
    const auditRepo = createAuditRepo(store);
    const failingOpenAI = vi.fn().mockRejectedValue(new Error('Upstream 500'));
    const h = createAiAssistHandler({
      repo: auditRepo,
      maxRuns: 2,
      getEnv: env({ ADMIN_PASSCODE: 'pw', OPENAI_API_KEY: 'sk-test' }),
      createOpenAI: mockAI(failingOpenAI),
    });

    const req = () =>
      post(
        '/api/ai-assist',
        { mode: 'sharpen_goal', draftGoal: 'Launch faster' },
        { 'x-admin-passcode': 'pw' }
      );

    // 2 failed upstream attempts still consume quota (attempt-based)
    expect((await h(req())).status).toBe(502);
    expect((await h(req())).status).toBe(502);
    // 3rd attempt immediately rejected with 429 BEFORE calling OpenAI
    const third = await h(req());
    expect(third.status).toBe(429);
    expect((await third.json()).code).toBe('QUOTA_EXCEEDED');
    expect(failingOpenAI).toHaveBeenCalledTimes(4); // 2 models x 2 attempts, 0 on 3rd

    // Room PIN brute-force rate limit (8 failures -> 9th gets 429 RATE_LIMITED)
    const wsRepo = createWorkspaceRepo(store);
    const wsHandler = createWorkspacesHandler({ repo: wsRepo });
    await wsRepo.createWorkspace({
      slug: 'pin-limit-room',
      name: 'PIN Limit Room',
      weeklyNorthStar: 'Test PIN rate limiting',
      memberName: 'Nadia',
      memberRole: 'TEAM LEADER',
      roomPasscode: 'correct-pin',
    });

    for (let i = 0; i < 8; i += 1) {
      const r = await wsHandler(
        post(
          '/api/workspaces',
          {
            mode: 'join',
            slug: 'pin-limit-room',
            memberName: 'Attacker',
            memberRole: 'MEMBER',
            roomPasscode: `wrong-${i}`,
          },
          { 'x-forwarded-for': '203.0.113.99' }
        )
      );
      expect(r.status).toBe(403);
    }

    const ninth = await wsHandler(
      post(
        '/api/workspaces',
        {
          mode: 'join',
          slug: 'pin-limit-room',
          memberName: 'Attacker',
          memberRole: 'MEMBER',
          roomPasscode: 'correct-pin',
        },
        { 'x-forwarded-for': '203.0.113.99' }
      )
    );
    expect(ninth.status).toBe(429);
    expect((await ninth.json()).code).toBe('RATE_LIMITED');
  });

  it('rejects missing x-member-token (401), blocks joiner TEAM LEADER escalation (403), isolates past dates, and requires SESSION_SECRET in production', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const wsHandler = createWorkspacesHandler({ repo });
    const manifestsHandler = createManifestsHandler({ repo });
    const actionsHandler = createTeamActionsHandler({ repo });

    // 1. Creator creates room on UTC+7 "tomorrow" date (simulating 01:00 WIB when UTC is still previous day)
    const wibTomorrow = '2026-12-10';
    const wibYesterday = '2026-12-09';
    const createRes = await wsHandler(
      post('/api/workspaces', {
        mode: 'create',
        slug: 'wib-midnight-room',
        name: 'WIB Midnight Room',
        weeklyNorthStar: 'Zero timezone bugs',
        memberName: 'Nadia',
        memberRole: 'TEAM LEADER',
        manifestDate: wibYesterday,
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();

    // 2. Joiner attempting to claim TEAM LEADER -> 403 LEADER_ROLE_RESERVED
    const badJoin = await wsHandler(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'wib-midnight-room',
        memberName: 'Intruder',
        memberRole: 'TEAM LEADER',
        manifestDate: wibTomorrow,
      })
    );
    expect(badJoin.status).toBe(403);
    expect((await badJoin.json()).code).toBe('LEADER_ROLE_RESERVED');

    // 3. Specialist joins cleanly on wibTomorrow
    const okJoin = await wsHandler(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'wib-midnight-room',
        memberName: 'Raka',
        memberRole: 'BACKEND ENG',
        manifestDate: wibTomorrow,
      })
    );
    expect(okJoin.status).toBe(200);
    const joined = await okJoin.json();
    expect(joined.currentMemberManifest.manifest_date).toBe(wibTomorrow);

    // 4. Missing x-member-token on /api/manifests & /api/team-actions -> 401 MEMBER_TOKEN_REQUIRED
    expect(
      (
        await manifestsHandler(
          post('/api/manifests', {
            workspaceSlug: 'wib-midnight-room',
            memberName: 'Raka',
            isSealed: true,
            bouncedCount: 0,
            slots: [{ title: 'No token test', alignmentScore: 90 }],
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await actionsHandler(
          post('/api/team-actions', {
            workspaceSlug: 'wib-midnight-room',
            actorName: 'Nadia',
            actorRole: 'TEAM LEADER',
            action: 'NUDGE',
            targetName: 'ALL_TEAM',
          })
        )
      ).status
    ).toBe(401);

    // 5. Seal Nadia's manifest on wibYesterday; PATCH on wibTomorrow must return 404 (never silently mutate yesterday!)
    const sealYesterday = await manifestsHandler(
      post(
        '/api/manifests',
        {
          workspaceSlug: 'wib-midnight-room',
          memberName: 'Nadia',
          manifestDate: wibYesterday,
          isSealed: true,
          bouncedCount: 0,
          slots: [{ title: 'Yesterday task', alignmentScore: 92 }],
        },
        { 'x-member-token': created.memberToken }
      )
    );
    expect(sealYesterday.status).toBe(200);

    const mutatePastViaToday = await manifestsHandler(
      new Request('https://nottoday.test/api/manifests', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-member-token': created.memberToken,
        },
        body: JSON.stringify({
          workspaceSlug: 'wib-midnight-room',
          memberName: 'Nadia',
          slotOrder: 1,
          completed: true,
          manifestDate: wibTomorrow,
        }),
      })
    );
    expect(mutatePastViaToday.status).toBe(404);

    // 6. Production runtime without SESSION_SECRET throws MissingSigningSecretError (no hardcoded fallback!)
    expect(() =>
      signMemberSessionToken(
        { slug: 'wib-midnight-room', memberName: 'Nadia', memberRole: 'TEAM LEADER' },
        env({ CONTEXT: 'production' })
      )
    ).toThrow(MissingSigningSecretError);
  });

  it('forces creator to TEAM LEADER, auto-disambiguates duplicate joiner names without hijacking, syncs proof-logs quota, and honors clientToday for Slot 4', async () => {
    const store = createFallbackStore();
    const wsRepo = createWorkspaceRepo(store);
    const auditRepo = createAuditRepo(store);
    const wsHandler = createWorkspacesHandler({ repo: wsRepo });
    const manifestsHandler = createManifestsHandler({ repo: wsRepo });
    const proofLogsHandler = createProofLogsHandler({ repo: auditRepo });

    // 1. Creator submitting "MEMBER" still receives TEAM LEADER server-side
    const createRes = await wsHandler(
      post('/api/workspaces', {
        mode: 'create',
        slug: 'dup-name-room',
        name: 'Dup Name Room',
        weeklyNorthStar: 'Test identity safety',
        memberName: 'Alex',
        memberRole: 'MEMBER',
        manifestDate: '2026-12-10',
      })
    );
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.currentMemberManifest.member_role).toBe('TEAM LEADER');

    // Original Alex seals 3 completed slots + 4th Overtime Bonus on local today '2026-12-10' (even if UTC is behind)
    const bonusRes = await manifestsHandler(
      post(
        '/api/manifests',
        {
          workspaceSlug: 'dup-name-room',
          memberName: 'Alex',
          manifestDate: '2026-12-10',
          clientToday: '2026-12-10',
          isSealed: true,
          bouncedCount: 0,
          slots: [
            { title: 'Core 1', alignmentScore: 95, completed: true },
            { title: 'Core 2', alignmentScore: 92, completed: true },
            { title: 'Core 3', alignmentScore: 90, completed: true },
            { title: 'Bonus 4', alignmentScore: 88, completed: false },
          ],
        },
        { 'x-member-token': created.memberToken }
      )
    );
    expect(bonusRes.status).toBe(200);
    expect((await bonusRes.json()).manifest.slots).toHaveLength(4);

    // 2. Second teammate named "Alex" joins as QA without Alex #1's token -> auto-disambiguated to "Alex (QA)"
    const joinDup = await wsHandler(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'dup-name-room',
        memberName: 'Alex',
        memberRole: 'QA',
        manifestDate: '2026-12-10',
      })
    );
    expect(joinDup.status).toBe(200);
    const joinedDup = await joinDup.json();
    expect(joinedDup.currentMemberManifest.member_name).toBe('Alex (QA)');
    expect(joinedDup.currentMemberManifest.slots).toHaveLength(0);

    // "Alex (QA)" cannot hijack original "Alex"'s manifest
    const hijack = await manifestsHandler(
      post(
        '/api/manifests',
        {
          workspaceSlug: 'dup-name-room',
          memberName: 'Alex',
          manifestDate: '2026-12-10',
          clientToday: '2026-12-10',
          isSealed: true,
          bouncedCount: 0,
          slots: [{ title: 'Overwrite attempt', alignmentScore: 80 }],
        },
        { 'x-member-token': joinedDup.memberToken }
      )
    );
    expect(hijack.status).toBe(403);
    expect((await hijack.json()).code).toBe('FORBIDDEN_MANIFEST_ACCESS');

    // 3. /api/proof-logs remainingQuota reflects failed attempts reserved in ai_quota_usage
    const bouncer = createBouncerAuditHandler({
      repo: auditRepo,
      getEnv: env({ ADMIN_PASSCODE: 'pw', OPENAI_API_KEY: 'sk-test' }),
      createOpenAI: mockAI(vi.fn().mockRejectedValue(new Error('Upstream fail'))),
    });
    expect(
      (
        await bouncer(
          post(
            '/api/bouncer-audit',
            { weeklyNorthStar: 'Goal', tasks: ['Task A'] },
            { 'x-admin-passcode': 'pw' }
          )
        )
      ).status
    ).toBe(502);

    const logsRes = await proofLogsHandler(new Request('https://nottoday.test/api/proof-logs'));
    const logs = await logsRes.json();
    expect(logs.totalRunsStored).toBe(0);
    expect(logs.remainingQuota).toBe(19);
  });

  it('blocks re-join TEAM LEADER escalation even with a valid specialist token, allows Product Manager join, and protects PATCH /api/workspaces', async () => {
    const store = createFallbackStore();
    const wsRepo = createWorkspaceRepo(store);
    const wsHandler = createWorkspacesHandler({ repo: wsRepo });

    const createdRes = await wsHandler(
      post('/api/workspaces', {
        mode: 'create',
        slug: 'rejoin-esc-room',
        name: 'Rejoin Escalation Room',
        weeklyNorthStar: 'Initial goal',
        memberName: 'Nadia',
        memberRole: 'TEAM LEADER',
        roomPasscode: 'pin-555',
        manifestDate: '2026-12-08',
      })
    );
    expect(createdRes.status).toBe(201);
    const created = await createdRes.json();

    // 1. Specialist joins as "Product Manager" (non-reserved role) -> 200
    const pmJoin = await wsHandler(
      post('/api/workspaces', {
        mode: 'join',
        slug: 'rejoin-esc-room',
        memberName: 'Dina',
        memberRole: 'Product Manager',
        roomPasscode: 'pin-555',
        manifestDate: '2026-12-08',
      })
    );
    expect(pmJoin.status).toBe(200);
    const pm = await pmJoin.json();

    // 2. Specialist tries to escalate to TEAM LEADER by re-joining on a future date WITH valid PM token -> 403 LEADER_ROLE_RESERVED
    const escRejoin = await wsHandler(
      post(
        '/api/workspaces',
        {
          mode: 'join',
          slug: 'rejoin-esc-room',
          memberName: 'Dina',
          memberRole: 'TEAM LEADER',
          roomPasscode: 'pin-555',
          manifestDate: '2030-01-01',
        },
        { 'x-member-token': pm.memberToken }
      )
    );
    expect(escRejoin.status).toBe(403);
    expect((await escRejoin.json()).code).toBe('LEADER_ROLE_RESERVED');

    // 3. PATCH /api/workspaces blocked for non-leader (403 LEADER_ROLE_REQUIRED), allowed for leader & preserves has_passcode=true
    const nonLeaderPatch = await wsHandler(
      new Request('https://nottoday.test/api/workspaces', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-room-passcode': 'pin-555',
          'x-member-token': pm.memberToken,
        },
        body: JSON.stringify({ slug: 'rejoin-esc-room', weeklyNorthStar: 'Hijacked goal' }),
      })
    );
    expect(nonLeaderPatch.status).toBe(403);
    expect((await nonLeaderPatch.json()).code).toBe('LEADER_ROLE_REQUIRED');

    const leaderPatch = await wsHandler(
      new Request('https://nottoday.test/api/workspaces', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-room-passcode': 'pin-555',
          'x-member-token': created.memberToken,
        },
        body: JSON.stringify({ slug: 'rejoin-esc-room', weeklyNorthStar: 'Updated by leader' }),
      })
    );
    expect(leaderPatch.status).toBe(200);
    const patchedJson = await leaderPatch.json();
    expect(patchedJson.workspace.weekly_north_star).toBe('Updated by leader');
    expect(patchedJson.workspace.has_passcode).toBe(true);
  });
});
import { describe, expect, it } from 'vitest';
import { createIceboxHandler } from '../netlify/functions/icebox.mts';
import { createManifestsHandler } from '../netlify/functions/manifests.mts';
import { createTeamActionsHandler } from '../netlify/functions/team-actions.mts';
import { createWorkspacesHandler } from '../netlify/functions/workspaces.mts';
import { createFallbackStore } from '../netlify/lib/fallback-store.ts';
import {
  signMemberSessionToken,
  verifyMemberSessionToken,
} from '../netlify/lib/security.ts';
import { isLeaderRole } from '../src/shared/role-utils.ts';
import { createWorkspaceRepo } from '../netlify/lib/workspace-repo.ts';
import type {
  DailyManifestRecord,
  IceboxItemRecord,
  WorkspaceRecord,
} from '../src/shared/types.ts';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonRequest(
  url: string,
  method: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Request {
  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    if (
      url.includes('/api/manifests') &&
      !headers['x-member-token'] &&
      typeof body === 'object' &&
      body !== null &&
      typeof (body as Record<string, unknown>).workspaceSlug === 'string' &&
      typeof (body as Record<string, unknown>).memberName === 'string'
    ) {
      const b = body as Record<string, unknown>;
      headers['x-member-token'] = signMemberSessionToken({
        slug: String(b.workspaceSlug),
        memberName: String(b.memberName),
        memberRole: typeof b.memberRole === 'string' ? b.memberRole : 'BUILDER',
      });
    }
  }
  return new Request(url, {
    method,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Workspace, Manifest, and Icebox API flows', () => {
  it('GET /api/workspaces returns seeded core-product-w50 workspace, 2 icebox items, and 3 teammates manifests', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo: workspaceRepo });

    const res = await workspacesHandler(
      new Request('https://nottoday.test/api/workspaces', { method: 'GET' })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      dbStatus: string;
      workspace: WorkspaceRecord;
      iceboxItems: IceboxItemRecord[];
      manifests: DailyManifestRecord[];
    };

    expect(json.dbStatus).toBe('LOCAL_FALLBACK');
    expect(json.workspace.slug).toBe('core-product-w50');
    expect(json.iceboxItems).toHaveLength(2);
    expect(json.manifests).toHaveLength(3);
    const memberNames = json.manifests.map((m) => m.member_name);
    expect(memberNames).toContain('Maya Lin');
    expect(memberNames).toContain('Rafi Pratama');
    expect(memberNames).toContain('Sinta Wijaya');

    const missingRes = await workspacesHandler(
      new Request('https://nottoday.test/api/workspaces?slug=nonexistent-w99', {
        method: 'GET',
      })
    );
    expect(missingRes.status).toBe(404);
    expect((await missingRes.json()).code).toBe('WORKSPACE_NOT_FOUND');
  });

  it('POST /api/workspaces create returns 201 and rejects duplicate slug with 409 SLUG_EXISTS', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo: workspaceRepo });

    const createRes = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'create',
        slug: 'growth-sprint-w51',
        name: 'GROWTH SPRINT / W51',
        weeklyNorthStar: 'Launch self-serve Stripe upgrades before Friday',
        memberName: 'Alex Rivera',
        memberRole: 'PRODUCT LEAD',
      })
    );

    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      dbStatus: string;
      workspace: WorkspaceRecord;
      currentMemberManifest: DailyManifestRecord;
      iceboxItems: IceboxItemRecord[];
      manifests: DailyManifestRecord[];
    };

    expect(created.dbStatus).toBe('LOCAL_FALLBACK');
    expect(created.workspace.slug).toBe('growth-sprint-w51');
    expect(created.workspace.name).toBe('GROWTH SPRINT / W51');
    expect(created.currentMemberManifest.member_name).toBe('Alex Rivera');
    expect(created.currentMemberManifest.is_sealed).toBe(false);
    expect(created.iceboxItems).toHaveLength(0);
    expect(created.manifests).toHaveLength(1);

    const dupRes = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'create',
        slug: 'growth-sprint-w51',
        memberName: 'Sam Lee',
      })
    );
    expect(dupRes.status).toBe(409);
    expect((await dupRes.json()).code).toBe('SLUG_EXISTS');
  });

  it('POST /api/workspaces join returns 404 on unknown slug, 200 on existing slug, and preserves an already-sealed manifest on re-join', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo: workspaceRepo });
    const manifestsHandler = createManifestsHandler({ repo: workspaceRepo });

    const unknownRes = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'join',
        slug: 'unknown-slug-999',
        memberName: 'Alex Rivera',
      })
    );
    expect(unknownRes.status).toBe(404);
    expect((await unknownRes.json()).code).toBe('WORKSPACE_NOT_FOUND');

    const firstJoinRes = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'join',
        slug: 'core-product-w50',
        memberName: 'Alex Rivera',
        memberRole: 'BUILDER',
      })
    );
    expect(firstJoinRes.status).toBe(200);
    const firstJoin = (await firstJoinRes.json()) as {
      currentMemberManifest: DailyManifestRecord;
      memberToken: string;
    };
    expect(firstJoin.currentMemberManifest.is_sealed).toBe(false);

    const sealRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        memberRole: 'BUILDER',
        isSealed: true,
        bouncedCount: 2,
        slots: [
          {
            title: 'Wire Stripe webhook',
            alignmentScore: 95,
            completed: false,
          },
          {
            title: 'Run user interview #3',
            alignmentScore: 91,
            completed: true,
          },
        ],
      })
    );
    expect(sealRes.status).toBe(200);

    const rejoinRes = await workspacesHandler(
      jsonRequest(
        'https://nottoday.test/api/workspaces',
        'POST',
        {
          mode: 'join',
          slug: 'core-product-w50',
          memberName: 'Alex Rivera',
          memberRole: 'BUILDER',
        },
        { 'x-member-token': firstJoin.memberToken }
      )
    );
    expect(rejoinRes.status).toBe(200);
    const rejoin = (await rejoinRes.json()) as {
      currentMemberManifest: DailyManifestRecord;
    };

    expect(rejoin.currentMemberManifest.is_sealed).toBe(true);
    expect(rejoin.currentMemberManifest.slots).toHaveLength(2);
    expect(rejoin.currentMemberManifest.slots[0].task_title).toBe(
      'Wire Stripe webhook'
    );
  });

  it('PATCH /api/workspaces updates weekly_north_star', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo: workspaceRepo });
    const leaderToken = signMemberSessionToken({
      slug: 'core-product-w50',
      memberName: 'Nadia',
      memberRole: 'TEAM LEADER',
    });

    const patchRes = await workspacesHandler(
      jsonRequest(
        'https://nottoday.test/api/workspaces',
        'PATCH',
        {
          slug: 'core-product-w50',
          weeklyNorthStar: 'Close 5 paying pilot customers before Friday 16:00',
        },
        { 'x-member-token': leaderToken }
      )
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as {
      dbStatus: string;
      workspace: WorkspaceRecord;
    };
    expect(patched.workspace.weekly_north_star).toBe(
      'Close 5 paying pilot customers before Friday 16:00'
    );

    const getRes = await workspacesHandler(
      new Request(
        'https://nottoday.test/api/workspaces?slug=core-product-w50',
        { method: 'GET' }
      )
    );
    const fetched = (await getRes.json()) as { workspace: WorkspaceRecord };
    expect(fetched.workspace.weekly_north_star).toBe(
      'Close 5 paying pilot customers before Friday 16:00'
    );
  });

  it('POST /api/manifests enforces <= 3 slots and EMPTY_SEAL_REJECTED, seals valid slots, and auto-parks unselectedItems', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const manifestsHandler = createManifestsHandler({ repo: workspaceRepo });

    const tooManySlotsRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        isSealed: true,
        bouncedCount: 0,
        slots: [
          { title: 'Slot 1', alignmentScore: 90, completed: false },
          { title: 'Slot 2', alignmentScore: 88, completed: false },
          { title: 'Slot 3', alignmentScore: 86, completed: false },
          { title: 'Slot 4', alignmentScore: 84, completed: false },
        ],
      })
    );
    expect(tooManySlotsRes.status).toBe(400);

    const emptySealRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        isSealed: true,
        bouncedCount: 3,
        slots: [],
      })
    );
    expect(emptySealRes.status).toBe(400);
    expect((await emptySealRes.json()).code).toBe('EMPTY_SEAL_REJECTED');

    const validSealRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        memberRole: 'BUILDER',
        isSealed: true,
        bouncedCount: 2,
        slots: [
          { title: 'Ship webhook', alignmentScore: 96, completed: false },
          { title: 'Run user interview', alignmentScore: 90, completed: false },
        ],
        unselectedItems: [
          {
            title: 'Build PDF receipt generator',
            bounceCategory: 'SCOPE_CREEP',
            alignmentScore: 18,
            diagnosis: 'Outside MVP scope.',
            parkedLabel: 'TODAY',
          },
          {
            title: 'Polish sidebar SVG icons',
            bounceCategory: 'BUSYWORK',
            alignmentScore: 12,
            diagnosis: 'Cosmetic distraction.',
            parkedLabel: 'TODAY',
          },
        ],
      })
    );

    expect(validSealRes.status).toBe(200);
    const sealed = (await validSealRes.json()) as {
      dbStatus: string;
      manifest: DailyManifestRecord;
      iceboxItems: IceboxItemRecord[];
      manifests: DailyManifestRecord[];
    };

    expect(sealed.manifest.is_sealed).toBe(true);
    expect(sealed.manifest.sealed_at).not.toBeNull();
    expect(sealed.manifest.focus_score).toBe(93);
    expect(sealed.manifest.bounced_count).toBe(2);
    expect(sealed.manifest.slots).toHaveLength(2);
    expect(sealed.manifest.slots.map((s) => s.slot_order)).toEqual([1, 2]);

    // 2 seeded + 2 auto-parked unselectedItems = 4 total icebox items
    expect(sealed.iceboxItems).toHaveLength(4);
    const parkedTitles = sealed.iceboxItems.map((i) => i.title);
    expect(parkedTitles).toContain('Build PDF receipt generator');
    expect(parkedTitles).toContain('Polish sidebar SVG icons');
  });

  it('PATCH /api/manifests toggles slot completion', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const manifestsHandler = createManifestsHandler({ repo: workspaceRepo });

    await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        isSealed: true,
        bouncedCount: 1,
        slots: [{ title: 'Ship webhook', alignmentScore: 95, completed: false }],
      })
    );

    const toggleRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        slotOrder: 1,
        completed: true,
        proofUrl: 'https://github.com/acme/checkout/pull/501',
        proofNote: 'Merged webhook handler and verified Stripe CLI event.',
      })
    );
    expect(toggleRes.status).toBe(200);
    const toggled = (await toggleRes.json()) as {
      dbStatus: string;
      manifest: DailyManifestRecord;
    };
    expect(toggled.manifest.slots[0].completed).toBe(true);
    expect(toggled.manifest.slots[0].proof_url).toBe(
      'https://github.com/acme/checkout/pull/501'
    );
    expect(toggled.manifest.slots[0].proof_note).toBe(
      'Merged webhook handler and verified Stripe CLI event.'
    );
    expect(toggled.manifest.slots[0].completed_at).toBeTruthy();

    const invalidProofRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        slotOrder: 1,
        completed: true,
        proofUrl: 'javascript:alert(1)',
      })
    );
    expect(invalidProofRes.status).toBe(400);

    const reopenRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        slotOrder: 1,
        completed: false,
      })
    );
    expect(reopenRes.status).toBe(200);
    const reopened = (await reopenRes.json()) as {
      manifest: DailyManifestRecord;
    };
    expect(reopened.manifest.slots[0].completed).toBe(false);
    expect(reopened.manifest.slots[0].proof_url).toBeNull();
    expect(reopened.manifest.slots[0].completed_at).toBeNull();

    const missingSlotRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        slotOrder: 3,
        completed: true,
      })
    );
    expect(missingSlotRes.status).toBe(404);
  });

  it('POST and DELETE /api/icebox validate UUIDs, return 404 on missing IDs, and delete valid items', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const iceboxHandler = createIceboxHandler({ repo: workspaceRepo });

    const iceboxToken = signMemberSessionToken({
      slug: 'core-product-w50',
      memberName: 'Alex Rivera',
      memberRole: 'TEAM LEADER',
    });

    const createRes = await iceboxHandler(
      jsonRequest(
        'https://nottoday.test/api/icebox',
        'POST',
        {
          workspaceSlug: 'core-product-w50',
          title: 'Build referral leaderboard widget',
          bounceCategory: 'SCOPE_CREEP',
          alignmentScore: 19,
          diagnosis: 'Midday stray idea intercepted.',
          parkedLabel: 'MIDDAY',
        },
        { 'x-member-token': iceboxToken }
      )
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      dbStatus: string;
      item: IceboxItemRecord;
    };
    expect(created.item.id).toMatch(UUID_REGEX);
    expect(created.item.title).toBe('Build referral leaderboard widget');

    const badUuidRes = await iceboxHandler(
      new Request(
        'https://nottoday.test/api/icebox?id=not-a-valid-uuid&workspaceSlug=core-product-w50',
        { method: 'DELETE', headers: { 'x-member-token': iceboxToken } }
      )
    );
    expect(badUuidRes.status).toBe(400);
    expect((await badUuidRes.json()).code).toBe('INVALID_INPUT');

    const missingUuidRes = await iceboxHandler(
      new Request(
        'https://nottoday.test/api/icebox?id=99999999-9999-4999-8999-999999999999&workspaceSlug=core-product-w50',
        { method: 'DELETE', headers: { 'x-member-token': iceboxToken } }
      )
    );
    expect(missingUuidRes.status).toBe(404);

    const deleteRes = await iceboxHandler(
      new Request(
        `https://nottoday.test/api/icebox?id=${created.item.id}&workspaceSlug=core-product-w50`,
        { method: 'DELETE', headers: { 'x-member-token': iceboxToken } }
      )
    );
    expect(deleteRes.status).toBe(200);
    const deleted = (await deleteRes.json()) as {
      dbStatus: string;
      deletedId: string;
    };
    expect(deleted.deletedId).toBe(created.item.id);
    expect(store.iceboxItems.some((i) => i.id === created.item.id)).toBe(
      false
    );
  });

  it('POST/PATCH /api/manifests guards the 4th Overtime Bounty slot and persists tomorrow pre-armed manifests without duplicating Team Feed', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const manifestsHandler = createManifestsHandler({ repo: workspaceRepo });
    const workspacesHandler = createWorkspacesHandler({ repo: workspaceRepo });

    // (a) Rejects 4th slot when core slots 1..3 are not all completed
    const incompleteCoreRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        isSealed: true,
        bouncedCount: 2,
        slots: [
          { title: 'Core 1', alignmentScore: 95, completed: true },
          { title: 'Core 2', alignmentScore: 92, completed: true },
          { title: 'Core 3', alignmentScore: 90, completed: false },
          { title: 'Overtime Bounty', alignmentScore: 94, completed: false },
        ],
      })
    );
    expect(incompleteCoreRes.status).toBe(400);
    expect((await incompleteCoreRes.json()).code).toBe('MAX_SLOTS_EXCEEDED');

    // Rejects 4th slot when alignmentScore < 85 even if core 1..3 are completed
    const lowScoreBonusRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        isSealed: true,
        bouncedCount: 2,
        slots: [
          { title: 'Core 1', alignmentScore: 95, completed: true },
          { title: 'Core 2', alignmentScore: 92, completed: true },
          { title: 'Core 3', alignmentScore: 90, completed: true },
          { title: 'Weak Bonus', alignmentScore: 84, completed: false },
        ],
      })
    );
    expect(lowScoreBonusRes.status).toBe(400);
    expect((await lowScoreBonusRes.json()).code).toBe('MAX_SLOTS_EXCEEDED');

    // (b) Allows 4th Overtime Bounty slot (>=85) when sealed and slots 1..3 are completed, preserving proofs
    const validBountyRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        memberRole: 'LEAD BUILDER',
        isSealed: true,
        bouncedCount: 2,
        slots: [
          {
            title: 'Core 1',
            alignmentScore: 95,
            completed: true,
            proofUrl: 'https://github.com/acme/repo/pull/1',
            proofNote: 'Merged PR #1',
          },
          {
            title: 'Core 2',
            alignmentScore: 92,
            completed: true,
            proofNote: 'Verified in staging',
          },
          {
            title: 'Core 3',
            alignmentScore: 90,
            completed: true,
            proofNote: 'Demo recorded',
          },
          {
            title: 'Overtime Bounty Task',
            alignmentScore: 94,
            completed: false,
          },
        ],
      })
    );
    expect(validBountyRes.status).toBe(200);
    const bountyJson = (await validBountyRes.json()) as {
      manifest: DailyManifestRecord;
    };
    expect(bountyJson.manifest.slots).toHaveLength(4);
    expect(bountyJson.manifest.slots.map((s) => s.slot_order)).toEqual([1, 2, 3, 4]);
    expect(bountyJson.manifest.slots[0].proof_url).toBe('https://github.com/acme/repo/pull/1');
    expect(bountyJson.manifest.slots[0].proof_note).toBe('Merged PR #1');

    // Can also Ship & Prove slot 4 via PATCH
    const proveBonusRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        slotOrder: 4,
        completed: true,
        proofUrl: 'https://github.com/acme/repo/pull/4',
        proofNote: 'Shipped overtime bounty!',
      })
    );
    expect(proveBonusRes.status).toBe(200);
    const provedBonus = (await proveBonusRes.json()) as {
      manifest: DailyManifestRecord;
    };
    expect(provedBonus.manifest.slots[3].completed).toBe(true);
    expect(provedBonus.manifest.slots[3].proof_note).toBe('Shipped overtime bounty!');

    // (c) Saves tomorrow's pre-armed manifest via manifestDate without duplicating Team Feed
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const tomorrowRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        memberRole: 'LEAD BUILDER',
        manifestDate: tomorrow,
        isSealed: false,
        bouncedCount: 0,
        slots: [
          { title: 'Tomorrow Aligned #1', alignmentScore: 91, completed: false },
          { title: 'Tomorrow Aligned #2', alignmentScore: 88, completed: false },
        ],
      })
    );
    expect(tomorrowRes.status).toBe(200);
    const tomorrowJson = (await tomorrowRes.json()) as {
      manifest: DailyManifestRecord;
      manifests: DailyManifestRecord[];
    };
    expect(tomorrowJson.manifest.manifest_date).toBe(tomorrow);
    expect(tomorrowJson.manifest.is_sealed).toBe(false);
    expect(tomorrowJson.manifest.slots).toHaveLength(2);

    // GET /api/workspaces must filter out future manifests so Alex Rivera appears once (today's manifest)
    const wsRes = await workspacesHandler(
      new Request('https://nottoday.test/api/workspaces?slug=core-product-w50', {
        method: 'GET',
      })
    );
    expect(wsRes.status).toBe(200);
    const wsBundle = (await wsRes.json()) as { manifests: DailyManifestRecord[] };
    const alexManifests = wsBundle.manifests.filter(
      (m) => m.member_name === 'Alex Rivera'
    );
    expect(alexManifests).toHaveLength(1);
    expect(alexManifests[0].manifest_date).not.toBe(tomorrow);
    expect(alexManifests[0].slots).toHaveLength(4);
  });

  it('GET /api/workspaces?today=D puts D+1 in tomorrowManifests and promotes it to manifests on today=D+1', async () => {
    const store = createFallbackStore();
    const workspaceRepo = createWorkspaceRepo(store);
    const manifestsHandler = createManifestsHandler({ repo: workspaceRepo });
    const workspacesHandler = createWorkspacesHandler({ repo: workspaceRepo });

    const dayD = '2026-12-10';
    const dayDPlus1 = '2026-12-11';

    // Save sealed manifest for day D
    const saveTodayRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        memberRole: 'LEAD BUILDER',
        manifestDate: dayD,
        isSealed: true,
        bouncedCount: 2,
        slots: [
          { title: 'Day D Core 1', alignmentScore: 95, completed: true },
          { title: 'Day D Core 2', alignmentScore: 92, completed: true },
          { title: 'Day D Core 3', alignmentScore: 90, completed: true },
        ],
      })
    );
    expect(saveTodayRes.status).toBe(200);

    // Save pre-armed unsealed manifest for day D+1
    const saveTomorrowRes = await manifestsHandler(
      jsonRequest('https://nottoday.test/api/manifests', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alex Rivera',
        memberRole: 'LEAD BUILDER',
        manifestDate: dayDPlus1,
        isSealed: false,
        bouncedCount: 0,
        slots: [
          { title: 'Pre-armed Task A', alignmentScore: 94, completed: false },
          { title: 'Pre-armed Task B', alignmentScore: 89, completed: false },
        ],
      })
    );
    expect(saveTomorrowRes.status).toBe(200);

    // On day D: D+1 is in tomorrowManifests, NOT manifests
    const dayDRes = await workspacesHandler(
      new Request(
        `https://nottoday.test/api/workspaces?slug=core-product-w50&today=${dayD}`,
        { method: 'GET' }
      )
    );
    expect(dayDRes.status).toBe(200);
    const dayDBundle = (await dayDRes.json()) as {
      manifests: DailyManifestRecord[];
      tomorrowManifests: DailyManifestRecord[];
    };

    const alexDayD = dayDBundle.manifests.filter(
      (m) => m.member_name === 'Alex Rivera'
    );
    expect(alexDayD).toHaveLength(1);
    expect(alexDayD[0].manifest_date).toBe(dayD);
    expect(alexDayD[0].is_sealed).toBe(true);

    const alexTomorrow = dayDBundle.tomorrowManifests.filter(
      (m) => m.member_name === 'Alex Rivera'
    );
    expect(alexTomorrow).toHaveLength(1);
    expect(alexTomorrow[0].manifest_date).toBe(dayDPlus1);
    expect(alexTomorrow[0].is_sealed).toBe(false);
    expect(alexTomorrow[0].slots.map((s) => s.task_title)).toEqual([
      'Pre-armed Task A',
      'Pre-armed Task B',
    ]);

    // On day D+1 (next morning!): D+1 automatically surfaces in manifests as active unsealed manifest
    const dayDPlus1Res = await workspacesHandler(
      new Request(
        `https://nottoday.test/api/workspaces?slug=core-product-w50&today=${dayDPlus1}`,
        { method: 'GET' }
      )
    );
    expect(dayDPlus1Res.status).toBe(200);
    const nextDayBundle = (await dayDPlus1Res.json()) as {
      manifests: DailyManifestRecord[];
      tomorrowManifests: DailyManifestRecord[];
    };

    const alexNextMorning = nextDayBundle.manifests.filter(
      (m) => m.member_name === 'Alex Rivera'
    );
    expect(alexNextMorning).toHaveLength(1);
    expect(alexNextMorning[0].manifest_date).toBe(dayDPlus1);
    expect(alexNextMorning[0].is_sealed).toBe(false);
    expect(alexNextMorning[0].slots.map((s) => s.task_title)).toEqual([
      'Pre-armed Task A',
      'Pre-armed Task B',
    ]);
    expect(
      nextDayBundle.tomorrowManifests.filter(
        (m) => m.member_name === 'Alex Rivera'
      )
    ).toHaveLength(0);

    // Invalid today query param returns 400 INVALID_INPUT
    const badTodayRes = await workspacesHandler(
      new Request(
        'https://nottoday.test/api/workspaces?slug=core-product-w50&today=not-a-date',
        { method: 'GET' }
      )
    );
    expect(badTodayRes.status).toBe(400);
    expect((await badTodayRes.json()).code).toBe('INVALID_INPUT');
  });

  it('recognizes only exact TEAM LEADER variants as leaders across shared role-utils', () => {
    expect(isLeaderRole('TEAM LEADER')).toBe(true);
    expect(isLeaderRole('team_leader')).toBe(true);
    expect(isLeaderRole('Team-Leader')).toBe(true);

    expect(isLeaderRole('Product Manager')).toBe(false);
    expect(isLeaderRole('Design Lead')).toBe(false);
    expect(isLeaderRole('Engineering Lead')).toBe(false);
    expect(isLeaderRole('Founder')).toBe(false);
    expect(isLeaderRole('Director')).toBe(false);
    expect(isLeaderRole('Member')).toBe(false);
    expect(isLeaderRole('')).toBe(false);
  });

  it('updates manifest member_role when a non-leader re-joins with a new role and still blocks leader escalation', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo });

    // 1. Creator creates room -> forced to TEAM LEADER
    const createRes = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'create',
        slug: 'role-sync-room',
        name: 'Role Sync Room',
        weeklyNorthStar: 'Ship clean role sync',
        memberName: 'Alv',
        memberRole: 'TEAM LEADER',
        manifestDate: '2026-12-08',
      })
    );
    expect(createRes.status).toBe(201);

    // 2. Dina joins as QA
    const joinRes1 = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'join',
        slug: 'role-sync-room',
        memberName: 'Dina',
        memberRole: 'QA',
        manifestDate: '2026-12-08',
      })
    );
    expect(joinRes1.status).toBe(200);
    const join1Json = (await joinRes1.json()) as {
      currentMemberManifest: DailyManifestRecord;
      memberToken: string;
    };
    expect(join1Json.currentMemberManifest.member_role).toBe('QA');

    // 3. Dina re-joins on the same day switching role to Product Manager -> manifest + token match
    const joinRes2 = await workspacesHandler(
      jsonRequest(
        'https://nottoday.test/api/workspaces',
        'POST',
        {
          mode: 'join',
          slug: 'role-sync-room',
          memberName: 'Dina',
          memberRole: 'Product Manager',
          manifestDate: '2026-12-08',
        },
        { 'x-member-token': join1Json.memberToken }
      )
    );
    expect(joinRes2.status).toBe(200);
    const join2Json = (await joinRes2.json()) as {
      currentMemberManifest: DailyManifestRecord;
      memberToken: string;
    };
    expect(join2Json.currentMemberManifest.member_role).toBe('Product Manager');
    const verified = verifyMemberSessionToken(join2Json.memberToken);
    expect(verified?.slug).toBe('role-sync-room');
    expect(verified?.memberRole).toBe('PRODUCT MANAGER');
    expect(join2Json.currentMemberManifest.member_role.toUpperCase()).toBe(verified?.memberRole);
    expect(isLeaderRole(verified?.memberRole)).toBe(false);

    // 4. Dina still cannot escalate to TEAM LEADER on re-join
    const escalateRes = await workspacesHandler(
      jsonRequest(
        'https://nottoday.test/api/workspaces',
        'POST',
        {
          mode: 'join',
          slug: 'role-sync-room',
          memberName: 'Dina',
          memberRole: 'TEAM LEADER',
          manifestDate: '2026-12-08',
        },
        { 'x-member-token': join2Json.memberToken }
      )
    );
    expect(escalateRes.status).toBe(403);
    expect((await escalateRes.json()).code).toBe('LEADER_ROLE_RESERVED');
  });

  it('records NUDGE from non-leader titles like Design Lead as HANDOFF_TAG and only TEAM LEADER as LEADER_NUDGE', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo });
    const teamActionsHandler = createTeamActionsHandler({ repo });

    const createRes = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'create',
        slug: 'nudge-kind-room',
        name: 'Nudge Kind Room',
        weeklyNorthStar: 'Verify nudge label parity',
        memberName: 'Alv',
        memberRole: 'TEAM LEADER',
        manifestDate: '2026-12-08',
      })
    );
    expect(createRes.status).toBe(201);
    const leaderToken = (await createRes.json()).memberToken as string;

    const joinRes = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'join',
        slug: 'nudge-kind-room',
        memberName: 'Dina',
        memberRole: 'Design Lead',
        manifestDate: '2026-12-08',
      })
    );
    expect(joinRes.status).toBe(200);
    const designLeadToken = (await joinRes.json()).memberToken as string;

    // Design Lead nudge -> HANDOFF_TAG
    const peerNudgeRes = await teamActionsHandler(
      jsonRequest(
        'https://nottoday.test/api/team-actions',
        'POST',
        {
          workspaceSlug: 'nudge-kind-room',
          actorName: 'Dina',
          actorRole: 'Design Lead',
          action: 'NUDGE',
          targetName: 'ALL_TEAM',
          note: 'Figma tokens updated',
          manifestDate: '2026-12-08',
        },
        { 'x-member-token': designLeadToken }
      )
    );
    expect(peerNudgeRes.status).toBe(200);
    const peerNotifs = (await peerNudgeRes.json()).notifications as Array<{
      kind: string;
      sender_name: string;
    }>;
    expect(peerNotifs[0].kind).toBe('HANDOFF_TAG');

    // TEAM LEADER nudge -> LEADER_NUDGE
    const leaderNudgeRes = await teamActionsHandler(
      jsonRequest(
        'https://nottoday.test/api/team-actions',
        'POST',
        {
          workspaceSlug: 'nudge-kind-room',
          actorName: 'Alv',
          actorRole: 'TEAM LEADER',
          action: 'NUDGE',
          targetName: 'Dina',
          note: 'Ship before 4 PM',
          manifestDate: '2026-12-08',
        },
        { 'x-member-token': leaderToken }
      )
    );
    expect(leaderNudgeRes.status).toBe(200);
    const leaderNotifs = (await leaderNudgeRes.json()).notifications as Array<{
      kind: string;
      sender_name: string;
    }>;
    const alvNotif = leaderNotifs.find((n) => n.sender_name.startsWith('Alv'));
    expect(alvNotif?.kind).toBe('LEADER_NUDGE');
  });

  it('requires x-member-token and workspaceSlug on /api/icebox and rate-limits wrong room PINs', async () => {
    const store = createFallbackStore();
    const repo = createWorkspaceRepo(store);
    const workspacesHandler = createWorkspacesHandler({ repo });
    const iceboxHandler = createIceboxHandler({ repo });

    const createRoom = await workspacesHandler(
      jsonRequest('https://nottoday.test/api/workspaces', 'POST', {
        mode: 'create',
        slug: 'icebox-pin-room',
        name: 'Icebox PIN Room',
        weeklyNorthStar: 'Lock icebox security',
        memberName: 'Alv',
        memberRole: 'TEAM LEADER',
        roomPasscode: '9988',
        manifestDate: '2026-12-08',
      })
    );
    expect(createRoom.status).toBe(201);
    const token = (await createRoom.json()).memberToken as string;

    // 1. Unauthenticated POST /api/icebox (even with valid room PIN) -> 401
    const unauthPost = await iceboxHandler(
      jsonRequest(
        'https://nottoday.test/api/icebox',
        'POST',
        {
          workspaceSlug: 'icebox-pin-room',
          title: 'Unauthorized idea',
          bounceCategory: 'BUSYWORK',
          alignmentScore: 10,
        },
        { 'x-room-passcode': '9988' }
      )
    );
    expect(unauthPost.status).toBe(401);
    expect((await unauthPost.json()).code).toBe('MEMBER_TOKEN_REQUIRED');

    // 2. DELETE without workspaceSlug -> 400
    const missingSlugDelete = await iceboxHandler(
      new Request(
        'https://nottoday.test/api/icebox?id=99999999-9999-4999-8999-999999999999',
        { method: 'DELETE', headers: { 'x-member-token': token } }
      )
    );
    expect(missingSlugDelete.status).toBe(400);

    // 3. Repeated wrong x-room-passcode on /api/icebox triggers 429 RATE_LIMITED
    for (let i = 0; i < 8; i++) {
      const attempt = await iceboxHandler(
        jsonRequest(
          'https://nottoday.test/api/icebox',
          'POST',
          {
            workspaceSlug: 'icebox-pin-room',
            title: 'Attempt',
            bounceCategory: 'BUSYWORK',
            alignmentScore: 10,
          },
          { 'x-member-token': token, 'x-room-passcode': '0000' }
        )
      );
      expect(attempt.status).toBe(403);
    }
    const lockedAttempt = await iceboxHandler(
      jsonRequest(
        'https://nottoday.test/api/icebox',
        'POST',
        {
          workspaceSlug: 'icebox-pin-room',
          title: 'Locked out',
          bounceCategory: 'BUSYWORK',
          alignmentScore: 10,
        },
        { 'x-member-token': token, 'x-room-passcode': '9988' }
      )
    );
    expect(lockedAttempt.status).toBe(429);
    expect((await lockedAttempt.json()).code).toBe('RATE_LIMITED');
  });
});

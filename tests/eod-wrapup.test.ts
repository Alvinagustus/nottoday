import { describe, expect, it } from 'vitest';
import { createEodWrapupHandler } from '../netlify/functions/eod-wrapup.mts';
import { createFallbackStore } from '../netlify/lib/fallback-store.ts';
import { signMemberSessionToken } from '../netlify/lib/security.ts';
import { detectTaskOverlaps } from '../src/shared/overlap-detector.ts';
import type { DailyManifestRecord } from '../src/shared/types.ts';

function makeJsonRequest(
  url: string,
  method: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Request {
  const headers: Record<string, string> = {
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...extraHeaders,
  };
  if (
    !headers['x-member-token'] &&
    typeof body === 'object' &&
    body !== null &&
    typeof (body as Record<string, unknown>).workspaceSlug === 'string'
  ) {
    const b = body as Record<string, unknown>;
    headers['x-member-token'] = signMemberSessionToken({
      slug: String(b.workspaceSlug),
      memberName: typeof b.memberName === 'string' ? b.memberName : 'Alvin',
      memberRole: typeof b.memberRole === 'string' ? b.memberRole : 'BUILDER',
    });
  }
  return new Request(url, {
    method,
    headers,
    body:
      body !== undefined
        ? typeof body === 'string'
          ? body
          : JSON.stringify(body)
        : undefined,
  });
}

function makeManifest(
  memberName: string,
  memberRole: string,
  tasks: Array<{ title: string; completed?: boolean }>
): DailyManifestRecord {
  const now = '2026-12-07T08:00:00.000Z';
  return {
    id: `manifest-${memberName.toLowerCase().replace(/\s+/g, '-')}`,
    workspace_id: '11111111-1111-4111-8111-111111111101',
    member_name: memberName,
    member_role: memberRole,
    manifest_date: '2026-12-07',
    is_sealed: true,
    sealed_at: now,
    bounced_count: 1,
    focus_score: 90,
    created_at: now,
    updated_at: now,
    slots: tasks.map((t, idx) => ({
      id: `slot-${memberName}-${idx + 1}`,
      manifest_id: `manifest-${memberName}`,
      slot_order: (idx + 1) as 1 | 2 | 3 | 4,
      task_title: t.title,
      alignment_score: 90,
      completed: Boolean(t.completed),
      created_at: now,
    })),
  };
}

describe('detectTaskOverlaps', () => {
  const teammateManifests: DailyManifestRecord[] = [
    makeManifest('Alvin', 'PRODUCT ENG', [
      { title: 'Fix Stripe webhook checkout timeout', completed: false },
    ]),
    makeManifest('Maya Lin', 'PRODUCT DESIGN', [
      { title: 'Finalize mobile checkout error-state hierarchy', completed: false },
      { title: 'QA touch-target spacing on payment sheet', completed: true },
    ]),
    makeManifest('Rafi Pratama', 'SYSTEMS ENG', [
      { title: 'Verify webhook retry backoff on 502 responses', completed: false },
      { title: 'Deploy Postgres connection pooler config', completed: true },
    ]),
    makeManifest('Budi Barista', 'CAFE OPS', [
      { title: 'Calibrate cashless coffee menu pricing', completed: false },
    ]),
  ];

  it('detects direct keyword overlaps and excludes the current member', () => {
    const overlaps = detectTaskOverlaps(
      [{ title: 'Fix Stripe webhook checkout timeout', completed: false }],
      teammateManifests,
      'alvin'
    );

    expect(overlaps.length).toBeGreaterThanOrEqual(2);
    expect(overlaps.every((o) => o.teammateName.toLowerCase() !== 'alvin')).toBe(true);

    const rafiOverlap = overlaps.find((o) => o.teammateName === 'Rafi Pratama');
    expect(rafiOverlap).toBeDefined();
    expect(rafiOverlap?.sharedKeywords).toContain('webhook');
    expect(rafiOverlap?.reason).toContain('sync before tomorrow');

    const mayaOverlap = overlaps.find((o) => o.teammateName === 'Maya Lin');
    expect(mayaOverlap).toBeDefined();
    expect(mayaOverlap?.sharedKeywords).toContain('checkout');
  });

  it('detects domain synonym overlaps across checkout, mobile, and cafe domains', () => {
    const cafeOverlaps = detectTaskOverlaps(
      [{ title: 'Prep oat milk espresso recipe for QRIS promo', completed: false }],
      teammateManifests,
      'Alvin'
    );
    expect(cafeOverlaps).toHaveLength(1);
    expect(cafeOverlaps[0].teammateName).toBe('Budi Barista');
    expect(cafeOverlaps[0].sharedKeywords.length).toBeGreaterThanOrEqual(2);
    expect(cafeOverlaps[0].reason).toMatch(/Both touch .+ & .+ work — sync before tomorrow\./);

    const mobileOverlaps = detectTaskOverlaps(
      [{ title: 'Debug iOS push crash on billing screen', completed: false }],
      teammateManifests,
      'Alvin'
    );
    expect(mobileOverlaps.some((o) => o.teammateName === 'Maya Lin')).toBe(true);
  });

  it('ignores stop words and returns empty array when no meaningful overlap exists', () => {
    const overlaps = detectTaskOverlaps(
      [{ title: 'Review the daily plan for today and tomorrow', completed: false }],
      teammateManifests,
      'Alvin'
    );
    expect(overlaps).toEqual([]);
  });
});

describe('API /api/eod-wrapup (GET, POST, PATCH)', () => {
  it('supports full GET -> POST -> PATCH lifecycle with TEAM_LEAD summary and teammate tags', async () => {
    const store = createFallbackStore();
    const handler = createEodWrapupHandler({ customStore: store });

    // Initial GET returns empty notifications
    const initialGet = await handler(
      new Request('https://nottoday.test/api/eod-wrapup?slug=core-product-w50', {
        method: 'GET',
      })
    );
    expect(initialGet.status).toBe(200);
    const initialJson = await initialGet.json();
    expect(initialJson.dbStatus).toBe('LOCAL_FALLBACK');
    expect(initialJson.notifications).toEqual([]);

    // POST creates 1 EOD_SUMMARY + 2 teammate notifications
    const postRes = await handler(
      makeJsonRequest('https://nottoday.test/api/eod-wrapup', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alvin',
        memberRole: 'BUILDER',
        completedCount: 2,
        totalCount: 3,
        carriedCount: 1,
        parkedCount: 0,
        handoffNote: 'Webhook retry tests still need staging key.',
        taggedTeammates: [
          {
            name: 'Rafi Pratama',
            taskTitle: 'Verify webhook retry backoff on 502 responses',
            kind: 'OVERLAP_ALERT',
          },
          {
            name: 'Maya Lin',
            taskTitle: 'Finalize mobile checkout error-state hierarchy',
            kind: 'HANDOFF_TAG',
          },
        ],
      })
    );

    expect(postRes.status).toBe(201);
    const postJson = await postRes.json();
    expect(postJson.dbStatus).toBe('LOCAL_FALLBACK');
    expect(postJson.created).toHaveLength(3);
    expect(postJson.notifications).toHaveLength(3);

    const summary = postJson.created.find(
      (n: { kind: string }) => n.kind === 'EOD_SUMMARY'
    );
    expect(summary).toBeDefined();
    expect(summary.recipient_name).toBe('TEAM_LEAD');
    expect(summary.message).toContain(
      'Alvin wrapped up: 2/3 done · 1 carried to tomorrow · 0 parked.'
    );
    expect(summary.message).toContain('Webhook retry tests still need staging key.');
    expect(summary.is_read).toBe(false);

    const overlapTag = postJson.created.find(
      (n: { kind: string }) => n.kind === 'OVERLAP_ALERT'
    );
    expect(overlapTag).toBeDefined();
    expect(overlapTag.recipient_name).toBe('Rafi Pratama');
    expect(overlapTag.related_task).toBe(
      'Verify webhook retry backoff on 502 responses'
    );

    const handoffTag = postJson.created.find(
      (n: { kind: string }) => n.kind === 'HANDOFF_TAG'
    );
    expect(handoffTag).toBeDefined();
    expect(handoffTag.recipient_name).toBe('Maya Lin');

    // PATCH single notification read
    const patchOne = await handler(
      makeJsonRequest('https://nottoday.test/api/eod-wrapup', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        notificationId: summary.id,
      })
    );
    expect(patchOne.status).toBe(200);
    const patchOneJson = await patchOne.json();
    const updatedSummary = patchOneJson.notifications.find(
      (n: { id: string }) => n.id === summary.id
    );
    expect(updatedSummary.is_read).toBe(true);
    expect(
      patchOneJson.notifications.filter((n: { is_read: boolean }) => !n.is_read)
    ).toHaveLength(2);

    // PATCH markAllRead
    const patchAll = await handler(
      makeJsonRequest('https://nottoday.test/api/eod-wrapup', 'PATCH', {
        workspaceSlug: 'core-product-w50',
        markAllRead: true,
      })
    );
    expect(patchAll.status).toBe(200);
    const patchAllJson = await patchAll.json();
    expect(
      patchAllJson.notifications.every((n: { is_read: boolean }) => n.is_read)
    ).toBe(true);
  });

  it('caps returned notifications at 30 newest first and validates bad inputs', async () => {
    const store = createFallbackStore();
    const handler = createEodWrapupHandler({ customStore: store });

    // Missing slug on GET -> 400
    const missingSlug = await handler(
      new Request('https://nottoday.test/api/eod-wrapup', { method: 'GET' })
    );
    expect(missingSlug.status).toBe(400);
    expect((await missingSlug.json()).code).toBe('INVALID_INPUT');

    // Unknown workspace on GET/POST/PATCH -> 404
    const missingWs = await handler(
      new Request('https://nottoday.test/api/eod-wrapup?slug=does-not-exist', {
        method: 'GET',
      })
    );
    expect(missingWs.status).toBe(404);
    expect((await missingWs.json()).code).toBe('WORKSPACE_NOT_FOUND');

    // Invalid PATCH without notificationId or markAllRead -> 400
    const badPatch = await handler(
      makeJsonRequest('https://nottoday.test/api/eod-wrapup', 'PATCH', {
        workspaceSlug: 'core-product-w50',
      })
    );
    expect(badPatch.status).toBe(400);
    expect((await badPatch.json()).code).toBe('INVALID_INPUT');

    // Invalid negative counts on POST -> 400
    const badPost = await handler(
      makeJsonRequest('https://nottoday.test/api/eod-wrapup', 'POST', {
        workspaceSlug: 'core-product-w50',
        memberName: 'Alvin',
        completedCount: -1,
        totalCount: 3,
        carriedCount: 0,
        parkedCount: 0,
      })
    );
    expect(badPost.status).toBe(400);
    expect((await badPost.json()).code).toBe('INVALID_INPUT');

    // Insert 35 summaries and confirm GET caps at 30 newest first
    for (let i = 0; i < 35; i += 1) {
      store.teamNotifications.push({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        workspace_id: store.workspaces[0].id,
        sender_name: 'Alvin',
        recipient_name: 'TEAM_LEAD',
        kind: 'EOD_SUMMARY',
        message: `Wrap-up #${i}`,
        related_task: null,
        is_read: false,
        created_at: new Date(Date.UTC(2026, 11, 7, 10, 0, i)).toISOString(),
      });
    }

    const cappedGet = await handler(
      new Request('https://nottoday.test/api/eod-wrapup?slug=core-product-w50', {
        method: 'GET',
      })
    );
    expect(cappedGet.status).toBe(200);
    const cappedJson = await cappedGet.json();
    expect(cappedJson.notifications).toHaveLength(30);
    expect(cappedJson.notifications[0].message).toBe('Wrap-up #34');
    expect(cappedJson.notifications[29].message).toBe('Wrap-up #5');
  });
});

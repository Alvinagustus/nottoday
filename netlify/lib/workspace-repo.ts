import crypto from 'node:crypto';
import type {
  BounceCategory,
  DailyManifestRecord,
  DbStatus,
  IceboxItemRecord,
  ManifestSlotRecord,
  NotificationKind,
  TeamActionType,
  TeamNotificationRecord,
  WorkspaceRecord,
} from '../../src/shared/types';
import { getDownstreamHandoffTargets } from '../../src/shared/overlap-detector';
import { connectDbClient, type DatabaseClient, withDbFallback } from './db';
import type { FallbackStore } from './fallback-store';
import { hashRoomPasscode, isLeaderRole, verifyRoomPasscodeHash } from './security';

export class WorkspaceNotFoundError extends Error {
  readonly code = 'WORKSPACE_NOT_FOUND';
  constructor(message = 'Workspace not found.') {
    super(message);
    this.name = 'WorkspaceNotFoundError';
  }
}

export class WorkspaceConflictError extends Error {
  readonly code = 'SLUG_EXISTS';
  constructor(message = 'Workspace slug already exists.') {
    super(message);
    this.name = 'WorkspaceConflictError';
  }
}

export class WorkspacePasscodeError extends Error {
  readonly code = 'ROOM_PASSCODE_REQUIRED';
  constructor(
    message = 'This Team Room is passcode-protected. Enter the Room Passcode to join.'
  ) {
    super(message);
    this.name = 'WorkspacePasscodeError';
  }
}

export interface WorkspaceBundle {
  workspace: WorkspaceRecord;
  iceboxItems: IceboxItemRecord[];
  manifests: DailyManifestRecord[];
}

export interface CreateWorkspaceInput {
  slug: string;
  name: string;
  weeklyNorthStar: string;
  memberName: string;
  memberRole: string;
  roomPasscode?: string | null;
  manifestDate?: string;
}

export interface JoinWorkspaceInput {
  slug: string;
  memberName: string;
  memberRole: string;
  roomPasscode?: string | null;
  manifestDate?: string;
  verifiedSelfName?: string | null;
}

export interface SaveOrSealManifestInput {
  workspaceSlug: string;
  memberName: string;
  memberRole: string;
  manifestDate?: string;
  isSealed: boolean;
  bouncedCount: number;
  focusScore: number;
  slots: Array<{
    title: string;
    alignmentScore: number;
    completed: boolean;
    proofUrl?: string | null;
    proofNote?: string | null;
    completedAt?: string | null;
  }>;
  unselectedItems?: Array<{
    title: string;
    bounceCategory: BounceCategory;
    alignmentScore: number;
    diagnosis?: string;
    parkedLabel?: string;
  }>;
}

export interface ToggleSlotCompletionInput {
  workspaceSlug: string;
  memberName: string;
  slotOrder: 1 | 2 | 3 | 4;
  completed: boolean;
  proofUrl?: string | null;
  proofNote?: string | null;
  manifestDate?: string;
}

export interface AddIceboxItemInput {
  workspaceSlug: string;
  title: string;
  bounceCategory: BounceCategory;
  alignmentScore: number;
  diagnosis?: string | null;
  parkedLabel?: string;
}


// ---------------------------------------------------------------------------
// Team actions (ASSIGN / REVISION / FLAG_BUG / NUDGE) + downstream handoffs
// ---------------------------------------------------------------------------

export interface TeamActionInput {
  workspaceSlug: string;
  actorName: string;
  actorRole: string;
  action: TeamActionType;
  targetName: string;
  targetRole?: string;
  taskTitle?: string;
  slotOrder?: number;
  note?: string;
  manifestDate?: string;
}

export interface HandoffInput {
  workspaceSlug: string;
  senderName: string;
  senderRole: string;
  taskTitle: string;
  manifestDate?: string;
}

interface PlannedNotification {
  recipient_name: string;
  kind: NotificationKind;
  message: string;
  related_task: string | null;
}

const MAX_TEAM_SLOTS = 4;
const NOTIF_LIMIT = 30;

function clipName(value: string): string {
  return value.slice(0, 80);
}

function resolveUniqueMemberName(
  requestedName: string,
  memberRole: string,
  existingNames: Set<string>,
  verifiedSelfName?: string | null
): string {
  const trimmed = requestedName.trim().slice(0, 80);
  if (
    verifiedSelfName &&
    verifiedSelfName.trim().toLowerCase() === trimmed.toLowerCase()
  ) {
    return verifiedSelfName.trim().slice(0, 80);
  }
  if (!existingNames.has(trimmed.toLowerCase())) {
    return trimmed;
  }
  const cleanRole = memberRole.trim();
  if (cleanRole) {
    const withRole = clipName(`${trimmed} (${cleanRole})`);
    if (!existingNames.has(withRole.toLowerCase())) {
      return withRole;
    }
  }
  for (let n = 2; n <= 99; n += 1) {
    const candidate = clipName(`${trimmed} #${n}`);
    if (!existingNames.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return clipName(`${trimmed} #${Date.now().toString(36).slice(-3)}`);
}

function findRevisionSlot<
  S extends { slot_order: number; task_title: string; completed: boolean },
>(slots: S[], input: TeamActionInput): S | null {
  const completed = slots.filter((s) => s.completed);
  if (typeof input.slotOrder === 'number') {
    const byOrder = completed.find((s) => s.slot_order === input.slotOrder);
    if (byOrder) return byOrder;
  }
  if (input.taskTitle) {
    const wanted = input.taskTitle.trim().toLowerCase();
    const byTitle = completed.find(
      (s) => s.task_title.trim().toLowerCase() === wanted
    );
    if (byTitle) return byTitle;
  }
  return completed[0] ?? null;
}

function nextFreeSlotOrder(slots: Array<{ slot_order: number }>): number | null {
  for (let i = 1; i <= MAX_TEAM_SLOTS; i += 1) {
    if (!slots.some((s) => s.slot_order === i)) return i;
  }
  return null;
}

function revisionProofNote(input: TeamActionInput): string {
  return `Revision requested by ${input.actorName}: ${input.note?.trim() || 'Needs another pass.'}`.slice(
    0,
    500
  );
}

function planTeamNotifications(
  input: TeamActionInput,
  ctx: { slotAdded?: boolean; revisedTitle?: string | null }
): PlannedNotification[] {
  const note = input.note?.trim();
  const noteSuffix = note ? ` Note: ${note}` : '';
  const targetLabel = clipName(
    input.targetRole ? `${input.targetName} (${input.targetRole})` : input.targetName
  );
  const task = ctx.revisedTitle ?? input.taskTitle ?? null;
  const out: PlannedNotification[] = [];

  switch (input.action) {
    case 'ASSIGN':
      if (!ctx.slotAdded) {
        out.push({
          recipient_name: 'ALL',
          kind: 'TASK_AVAILABLE',
          message: `${input.actorName} (${input.actorRole}) has a task for ${input.targetName} but their manifest is full: "${task ?? 'New task'}".${noteSuffix}`,
          related_task: task,
        });
      }
      out.push({
        recipient_name: targetLabel,
        kind: 'LEADER_NUDGE',
        message: ctx.slotAdded
          ? `${input.actorName} (${input.actorRole}) assigned ${input.targetName} "${task ?? 'a new task'}".${noteSuffix}`
          : `${input.actorName} (${input.actorRole}) wants ${input.targetName} to take "${task ?? 'a new task'}" (slots full).${noteSuffix}`,
        related_task: task,
      });
      break;
    case 'REVISION':
      out.push({
        recipient_name: targetLabel,
        kind: 'LEADER_NUDGE',
        message: `${input.actorName} (${input.actorRole}) requested a revision${task ? ` on "${task}"` : ''}.${noteSuffix}`,
        related_task: task,
      });
      break;
    case 'FLAG_BUG':
      out.push({
        recipient_name: targetLabel,
        kind: 'HANDOFF_TAG',
        message: `${input.actorName} (${input.actorRole}) flagged a bug${task ? ` on "${task}"` : ''}.${noteSuffix}`,
        related_task: task,
      });
      out.push({
        recipient_name: 'TEAM_LEAD',
        kind: 'OVERLAP_ALERT',
        message: `${input.actorName} flagged a bug for ${input.targetName}${task ? ` on "${task}"` : ''}.${noteSuffix}`,
        related_task: task,
      });
      break;
    case 'SHARE_IDEA':
      out.push({
        recipient_name: targetLabel,
        kind: 'TASK_AVAILABLE',
        message: `${input.actorName} (${input.actorRole}) shared a related task/idea${input.targetRole ? ` for ${input.targetRole}` : ''}: "${task ?? 'New idea'}".${noteSuffix}`,
        related_task: task,
      });
      break;
    case 'NUDGE':
    default: {
      const nudgeRecipient = clipName(input.targetName || 'ALL_TEAM');
      const isWholeTeam =
        nudgeRecipient.toUpperCase() === 'ALL_TEAM' ||
        nudgeRecipient.toUpperCase() === 'ALL';
      const actorIsLeader = isLeaderRole(input.actorRole);
      out.push({
        recipient_name: nudgeRecipient,
        kind: actorIsLeader ? 'LEADER_NUDGE' : 'HANDOFF_TAG',
        message: `${input.actorName} (${input.actorRole}) nudged ${isWholeTeam ? 'the whole team' : nudgeRecipient}.${noteSuffix}`,
        related_task: task,
      });
    }
  }
  return out;
}

async function pgInsertNotifications(
  db: DatabaseClient,
  workspaceId: string,
  sender: string,
  planned: PlannedNotification[]
): Promise<void> {
  for (const n of planned) {
    await db.sql`
      INSERT INTO team_notifications (
        workspace_id, sender_name, recipient_name, kind, message, related_task
      )
      VALUES (
        ${workspaceId}::uuid,
        ${clipName(sender)},
        ${clipName(n.recipient_name)},
        ${n.kind},
        ${n.message},
        ${n.related_task}
      )
    `;
  }
}

async function pgFetchNotifications(
  db: DatabaseClient,
  workspaceId: string
): Promise<TeamNotificationRecord[]> {
  const rows = await db.sql<{
    id: string;
    workspace_id: string;
    sender_name: string;
    recipient_name: string;
    kind: NotificationKind;
    message: string;
    related_task: string | null;
    is_read: boolean;
    created_at: Date | string;
  }>`
    SELECT id, workspace_id, sender_name, recipient_name, kind, message,
           related_task, is_read, created_at
    FROM team_notifications
    WHERE workspace_id = ${workspaceId}::uuid
    ORDER BY created_at DESC
    LIMIT ${NOTIF_LIMIT}
  `;
  return rows.map((r) => ({
    id: String(r.id),
    workspace_id: String(r.workspace_id),
    sender_name: String(r.sender_name),
    recipient_name: String(r.recipient_name),
    kind: r.kind,
    message: String(r.message),
    related_task: r.related_task === null ? null : String(r.related_task),
    is_read: Boolean(r.is_read),
    created_at: toIsoString(r.created_at),
  }));
}

function pushFallbackNotifications(
  store: FallbackStore,
  workspaceId: string,
  sender: string,
  planned: PlannedNotification[]
): void {
  for (const n of planned) {
    store.teamNotifications.push({
      id: crypto.randomUUID(),
      workspace_id: workspaceId,
      sender_name: clipName(sender),
      recipient_name: clipName(n.recipient_name),
      kind: n.kind,
      message: n.message,
      related_task: n.related_task,
      is_read: false,
      created_at: new Date().toISOString(),
    });
  }
}

function fallbackNotifications(
  store: FallbackStore,
  workspaceId: string
): TeamNotificationRecord[] {
  return store.teamNotifications
    .filter((n) => n.workspace_id === workspaceId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, NOTIF_LIMIT)
    .map((n) => structuredClone(n));
}

export interface WorkspaceRepo {
  applyTeamAction?(input: TeamActionInput): Promise<{
    dbStatus: DbStatus;
    found: boolean;
    manifests: DailyManifestRecord[];
    notifications: TeamNotificationRecord[];
  }>;
  recordHandoffNotifications?(input: HandoffInput): Promise<{
    dbStatus: DbStatus;
    notifications: TeamNotificationRecord[];
  }>;
  getWorkspaceBundle(
    slug: string,
    today?: string
  ): Promise<{
    dbStatus: DbStatus;
    workspace: WorkspaceRecord | null;
    iceboxItems: IceboxItemRecord[];
    manifests: DailyManifestRecord[];
    tomorrowManifests: DailyManifestRecord[];
  }>;
  createWorkspace(input: CreateWorkspaceInput): Promise<{
    dbStatus: DbStatus;
    workspace: WorkspaceRecord;
    currentMemberManifest: DailyManifestRecord;
    iceboxItems: IceboxItemRecord[];
    manifests: DailyManifestRecord[];
  }>;
  joinWorkspace(input: JoinWorkspaceInput): Promise<{
    dbStatus: DbStatus;
    workspace: WorkspaceRecord;
    currentMemberManifest: DailyManifestRecord;
    iceboxItems: IceboxItemRecord[];
    manifests: DailyManifestRecord[];
  }>;
  updateNorthStar(
    slug: string,
    weeklyNorthStar: string
  ): Promise<{ dbStatus: DbStatus; workspace: WorkspaceRecord | null }>;
  saveOrSealManifest(input: SaveOrSealManifestInput): Promise<{
    dbStatus: DbStatus;
    manifest: DailyManifestRecord;
    iceboxItems: IceboxItemRecord[];
    manifests: DailyManifestRecord[];
  }>;
  toggleSlotCompletion(input: ToggleSlotCompletionInput): Promise<{
    dbStatus: DbStatus;
    manifest: DailyManifestRecord | null;
  }>;
  addIceboxItem(input: AddIceboxItemInput): Promise<{
    dbStatus: DbStatus;
    item: IceboxItemRecord;
  }>;
  deleteIceboxItem(
    id: string,
    workspaceSlug?: string
  ): Promise<{
    dbStatus: DbStatus;
    deletedId: string | null;
  }>;
  verifyWorkspacePasscode?(
    slug: string,
    providedPasscode?: string | null
  ): Promise<{ found: boolean; authorized: boolean }>;
  verifyIceboxItemPasscode?(
    id: string,
    providedPasscode?: string | null
  ): Promise<{ found: boolean; authorized: boolean }>;
}

interface RawWorkspaceRow {
  id: string;
  slug: string;
  name: string;
  weekly_north_star: string;
  room_passcode?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawIceboxRow {
  id: string;
  workspace_id: string;
  title: string;
  bounce_category: BounceCategory;
  alignment_score: number | string;
  diagnosis: string | null;
  parked_label: string;
  created_at: Date | string;
}

interface RawManifestRow {
  id: string;
  workspace_id: string;
  member_name: string;
  member_role: string;
  manifest_date: Date | string;
  is_sealed: boolean;
  sealed_at: Date | string | null;
  bounced_count: number | string;
  focus_score: number | string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RawSlotRow {
  id: string;
  manifest_id: string;
  slot_order: number | string;
  task_title: string;
  alignment_score: number | string;
  completed: boolean;
  proof_url?: string | null;
  proof_note?: string | null;
  completed_at?: Date | string | null;
  created_at: Date | string;
}

function toIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function toDateOnly(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  const str = String(value);
  return str.length >= 10 ? str.slice(0, 10) : str;
}

function todayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

function mapWorkspaceRow(row: RawWorkspaceRow): WorkspaceRecord {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    weekly_north_star: String(row.weekly_north_star),
    has_passcode: Boolean(row.room_passcode && String(row.room_passcode).trim().length > 0),
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
  };
}

function mapIceboxRow(row: RawIceboxRow): IceboxItemRecord {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    title: String(row.title),
    bounce_category: row.bounce_category,
    alignment_score: Number(row.alignment_score),
    diagnosis: row.diagnosis === null ? null : String(row.diagnosis),
    parked_label: String(row.parked_label),
    created_at: toIsoString(row.created_at),
  };
}

function mapSlotRow(row: RawSlotRow): ManifestSlotRecord {
  const order = Number(row.slot_order);
  const clampedOrder = (order === 1 || order === 2 || order === 3 || order === 4
    ? order
    : Math.max(1, Math.min(4, order))) as 1 | 2 | 3 | 4;

  return {
    id: String(row.id),
    manifest_id: String(row.manifest_id),
    slot_order: clampedOrder,
    task_title: String(row.task_title),
    alignment_score: Number(row.alignment_score),
    completed: Boolean(row.completed),
    proof_url: row.proof_url ? String(row.proof_url) : null,
    proof_note: row.proof_note ? String(row.proof_note) : null,
    completed_at: row.completed_at ? toIsoString(row.completed_at) : null,
    created_at: toIsoString(row.created_at),
  };
}

function mapManifestRow(
  row: RawManifestRow,
  slots: ManifestSlotRecord[]
): DailyManifestRecord {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    member_name: String(row.member_name),
    member_role: String(row.member_role),
    manifest_date: toDateOnly(row.manifest_date),
    is_sealed: Boolean(row.is_sealed),
    sealed_at: row.sealed_at ? toIsoString(row.sealed_at) : null,
    bounced_count: Number(row.bounced_count),
    focus_score: Number(row.focus_score),
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
    slots,
  };
}

async function fetchPgWorkspaceDetails(
  db: DatabaseClient,
  workspace: WorkspaceRecord,
  todayOverride?: string
): Promise<{
  iceboxItems: IceboxItemRecord[];
  manifests: DailyManifestRecord[];
  tomorrowManifests: DailyManifestRecord[];
}> {
  const effectiveToday = todayOverride ?? todayDateString();
  const rawIcebox = await db.sql<RawIceboxRow>`
    SELECT
      id,
      workspace_id,
      title,
      bounce_category,
      alignment_score,
      diagnosis,
      parked_label,
      created_at
    FROM icebox_items
    WHERE workspace_id = ${workspace.id}::uuid
    ORDER BY created_at DESC
  `;

  const rawManifests = await db.sql<RawManifestRow>`
    SELECT DISTINCT ON (member_name)
      id,
      workspace_id,
      member_name,
      member_role,
      manifest_date::text AS manifest_date,
      is_sealed,
      sealed_at,
      bounced_count,
      focus_score,
      created_at,
      updated_at
    FROM daily_manifests
    WHERE workspace_id = ${workspace.id}::uuid
      AND manifest_date <= ${effectiveToday}::date
    ORDER BY member_name, manifest_date DESC, updated_at DESC
  `;

  const rawTomorrowManifests = await db.sql<RawManifestRow>`
    SELECT DISTINCT ON (member_name)
      id,
      workspace_id,
      member_name,
      member_role,
      manifest_date::text AS manifest_date,
      is_sealed,
      sealed_at,
      bounced_count,
      focus_score,
      created_at,
      updated_at
    FROM daily_manifests
    WHERE workspace_id = ${workspace.id}::uuid
      AND manifest_date > ${effectiveToday}::date
    ORDER BY member_name, manifest_date ASC, updated_at DESC
  `;

  const iceboxItems = rawIcebox.map(mapIceboxRow);
  const allRawManifests = [...rawManifests, ...rawTomorrowManifests];
  if (allRawManifests.length === 0) {
    return { iceboxItems, manifests: [], tomorrowManifests: [] };
  }

  const manifestIds = allRawManifests.map((m) => String(m.id));
  const rawSlots = await db.sql<RawSlotRow>`
    SELECT
      id,
      manifest_id,
      slot_order,
      task_title,
      alignment_score,
      completed,
      proof_url,
      proof_note,
      completed_at,
      created_at
    FROM manifest_slots
    WHERE manifest_id = ANY(${manifestIds}::uuid[])
    ORDER BY slot_order ASC
  `;

  const slotsByManifest = new Map<string, ManifestSlotRecord[]>();
  for (const rawSlot of rawSlots) {
    const slot = mapSlotRow(rawSlot);
    const list = slotsByManifest.get(slot.manifest_id);
    if (list) {
      list.push(slot);
    } else {
      slotsByManifest.set(slot.manifest_id, [slot]);
    }
  }

  const manifests = rawManifests
    .map((m) => mapManifestRow(m, slotsByManifest.get(String(m.id)) ?? []))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const tomorrowManifests = rawTomorrowManifests
    .map((m) => mapManifestRow(m, slotsByManifest.get(String(m.id)) ?? []))
    .sort((a, b) => a.manifest_date.localeCompare(b.manifest_date));

  return { iceboxItems, manifests, tomorrowManifests };
}

function getFallbackWorkspaceDetails(
  store: FallbackStore,
  workspaceId: string,
  todayOverride?: string
): {
  iceboxItems: IceboxItemRecord[];
  manifests: DailyManifestRecord[];
  tomorrowManifests: DailyManifestRecord[];
} {
  const iceboxItems = store.iceboxItems
    .filter((item) => item.workspace_id === workspaceId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((item) => structuredClone(item));

  const today = todayOverride ?? todayDateString();
  const latestByMember = new Map<string, DailyManifestRecord>();
  const earliestFutureByMember = new Map<string, DailyManifestRecord>();
  for (const manifest of store.dailyManifests) {
    if (manifest.workspace_id !== workspaceId) {
      continue;
    }
    if (manifest.manifest_date > today) {
      const existingFuture = earliestFutureByMember.get(manifest.member_name);
      if (!existingFuture) {
        earliestFutureByMember.set(manifest.member_name, manifest);
        continue;
      }
      const dateCmp = manifest.manifest_date.localeCompare(
        existingFuture.manifest_date
      );
      if (
        dateCmp < 0 ||
        (dateCmp === 0 &&
          manifest.updated_at.localeCompare(existingFuture.updated_at) > 0)
      ) {
        earliestFutureByMember.set(manifest.member_name, manifest);
      }
      continue;
    }
    const existing = latestByMember.get(manifest.member_name);
    if (!existing) {
      latestByMember.set(manifest.member_name, manifest);
      continue;
    }
    const dateCmp = manifest.manifest_date.localeCompare(existing.manifest_date);
    if (
      dateCmp > 0 ||
      (dateCmp === 0 && manifest.updated_at.localeCompare(existing.updated_at) > 0)
    ) {
      latestByMember.set(manifest.member_name, manifest);
    }
  }

  const cloneWithSortedSlots = (m: DailyManifestRecord): DailyManifestRecord => ({
    ...structuredClone(m),
    slots: [...m.slots]
      .sort((a, b) => a.slot_order - b.slot_order)
      .map((s) => structuredClone(s)),
  });

  const manifests = Array.from(latestByMember.values())
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .map(cloneWithSortedSlots);

  const tomorrowManifests = Array.from(earliestFutureByMember.values())
    .sort((a, b) => a.manifest_date.localeCompare(b.manifest_date))
    .map(cloneWithSortedSlots);

  return { iceboxItems, manifests, tomorrowManifests };
}

export function createWorkspaceRepo(customStore?: FallbackStore): WorkspaceRepo {
  return {
    async verifyWorkspacePasscode(
      slug: string,
      providedPasscode?: string | null
    ) {
      const { data } = await withDbFallback<{
        found: boolean;
        authorized: boolean;
      }>(
        async (db) => {
          const rows = await db.sql<{ room_passcode: string | null }>`
            SELECT room_passcode
            FROM workspaces
            WHERE slug = ${slug}
            LIMIT 1
          `;
          if (rows.length === 0) {
            return { found: false, authorized: true };
          }
          return {
            found: true,
            authorized: verifyRoomPasscodeHash(
              rows[0].room_passcode,
              providedPasscode
            ),
          };
        },
        (store) => {
          const found = store.workspaces.find((w) => w.slug === slug);
          if (!found) {
            return { found: false, authorized: true };
          }
          const stored = store.roomPasscodes?.[found.id] ?? null;
          return {
            found: true,
            authorized: verifyRoomPasscodeHash(stored, providedPasscode),
          };
        },
        customStore
      );
      return data;
    },

    async verifyIceboxItemPasscode(
      id: string,
      providedPasscode?: string | null
    ) {
      const { data } = await withDbFallback<{
        found: boolean;
        authorized: boolean;
      }>(
        async (db) => {
          const rows = await db.sql<{ room_passcode: string | null }>`
            SELECT w.room_passcode
            FROM icebox_items i
            JOIN workspaces w ON w.id = i.workspace_id
            WHERE i.id = ${id}::uuid
            LIMIT 1
          `;
          if (rows.length === 0) {
            return { found: false, authorized: true };
          }
          return {
            found: true,
            authorized: verifyRoomPasscodeHash(
              rows[0].room_passcode,
              providedPasscode
            ),
          };
        },
        (store) => {
          const item = store.iceboxItems.find((entry) => entry.id === id);
          if (!item) {
            return { found: false, authorized: true };
          }
          const stored = store.roomPasscodes?.[item.workspace_id] ?? null;
          return {
            found: true,
            authorized: verifyRoomPasscodeHash(stored, providedPasscode),
          };
        },
        customStore
      );
      return data;
    },

    async getWorkspaceBundle(slug: string, today?: string) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const rows = await db.sql<RawWorkspaceRow>`
            SELECT
              id,
              slug,
              name,
              weekly_north_star,
              room_passcode,
              created_at,
              updated_at
            FROM workspaces
            WHERE slug = ${slug}
            LIMIT 1
          `;

          if (rows.length === 0) {
            return {
              workspace: null,
              iceboxItems: [] as IceboxItemRecord[],
              manifests: [] as DailyManifestRecord[],
              tomorrowManifests: [] as DailyManifestRecord[],
            };
          }

          const workspace = mapWorkspaceRow(rows[0]);
          const { iceboxItems, manifests, tomorrowManifests } =
            await fetchPgWorkspaceDetails(db, workspace, today);

          return { workspace, iceboxItems, manifests, tomorrowManifests };
        },
        (store) => {
          const found = store.workspaces.find((w) => w.slug === slug);
          if (!found) {
            return {
              workspace: null,
              iceboxItems: [] as IceboxItemRecord[],
              manifests: [] as DailyManifestRecord[],
              tomorrowManifests: [] as DailyManifestRecord[],
            };
          }
          const workspace = structuredClone(found);
          const { iceboxItems, manifests, tomorrowManifests } =
            getFallbackWorkspaceDetails(store, workspace.id, today);
          return { workspace, iceboxItems, manifests, tomorrowManifests };
        },
        customStore
      );

      return {
        dbStatus,
        workspace: data.workspace,
        iceboxItems: data.iceboxItems,
        manifests: data.manifests,
        tomorrowManifests: data.tomorrowManifests,
      };
    },

    async createWorkspace(input: CreateWorkspaceInput) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const client = await connectDbClient(db);
          let createdWorkspace: WorkspaceRecord;
          let createdManifest: DailyManifestRecord;

          try {
            await client.query('BEGIN');

            const existing = await client.query<{ id: string }>(
              'SELECT id FROM workspaces WHERE slug = $1 LIMIT 1',
              [input.slug]
            );
            if (existing.rows.length > 0) {
              throw new WorkspaceConflictError();
            }

            const cleanPasscode = input.roomPasscode?.trim() || null;
            const hashedPasscode = cleanPasscode
              ? hashRoomPasscode(cleanPasscode)
              : null;
            const wsResult = await client.query<
              RawWorkspaceRow & Record<string, unknown>
            >(
              `
                INSERT INTO workspaces (slug, name, weekly_north_star, room_passcode)
                VALUES ($1, $2, $3, $4)
                RETURNING id, slug, name, weekly_north_star, room_passcode, created_at, updated_at
              `,
              [input.slug, input.name, input.weeklyNorthStar, hashedPasscode]
            );

            createdWorkspace = mapWorkspaceRow(wsResult.rows[0]);
            const effectiveDate = input.manifestDate ?? todayDateString();

            await client.query(
              `
                INSERT INTO workspace_members (workspace_id, member_name, member_role)
                VALUES ($1::uuid, $2, $3)
                ON CONFLICT (workspace_id, member_name) DO UPDATE
                  SET member_role = EXCLUDED.member_role, updated_at = NOW()
              `,
              [createdWorkspace.id, input.memberName, input.memberRole]
            );

            const manifestResult = await client.query<
              RawManifestRow & Record<string, unknown>
            >(
              `
                INSERT INTO daily_manifests (
                  workspace_id,
                  member_name,
                  member_role,
                  manifest_date,
                  is_sealed,
                  sealed_at,
                  bounced_count,
                  focus_score
                )
                VALUES ($1, $2, $3, $4::date, FALSE, NULL, 0, 0)
                RETURNING
                  id,
                  workspace_id,
                  member_name,
                  member_role,
                  manifest_date::text AS manifest_date,
                  is_sealed,
                  sealed_at,
                  bounced_count,
                  focus_score,
                  created_at,
                  updated_at
              `,
              [createdWorkspace.id, input.memberName, input.memberRole, effectiveDate]
            );

            createdManifest = mapManifestRow(manifestResult.rows[0], []);
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            if (
              err &&
              typeof err === 'object' &&
              (err as { code?: string }).code === '23505'
            ) {
              throw new WorkspaceConflictError();
            }
            throw err;
          } finally {
            client.release();
          }

          const { iceboxItems, manifests } = await fetchPgWorkspaceDetails(
            db,
            createdWorkspace,
            createdManifest.manifest_date
          );

          return {
            workspace: createdWorkspace,
            currentMemberManifest: createdManifest,
            iceboxItems,
            manifests,
          };
        },
        (store) => {
          const exists = store.workspaces.some((w) => w.slug === input.slug);
          if (exists) {
            throw new WorkspaceConflictError();
          }

          const nowIso = new Date().toISOString();
          const cleanPasscode = input.roomPasscode?.trim() || null;
          const workspace: WorkspaceRecord = {
            id: crypto.randomUUID(),
            slug: input.slug,
            name: input.name,
            weekly_north_star: input.weeklyNorthStar,
            has_passcode: Boolean(cleanPasscode),
            created_at: nowIso,
            updated_at: nowIso,
          };
          store.workspaces.push(workspace);
          if (cleanPasscode) {
            store.roomPasscodes = store.roomPasscodes ?? {};
            store.roomPasscodes[workspace.id] = hashRoomPasscode(cleanPasscode);
          }
          store.workspaceMembers = store.workspaceMembers ?? [];
          store.workspaceMembers.push({
            workspace_id: workspace.id,
            member_name: input.memberName,
            member_role: input.memberRole,
          });

          const manifest: DailyManifestRecord = {
            id: crypto.randomUUID(),
            workspace_id: workspace.id,
            member_name: input.memberName,
            member_role: input.memberRole,
            manifest_date: input.manifestDate ?? todayDateString(),
            is_sealed: false,
            sealed_at: null,
            bounced_count: 0,
            focus_score: 0,
            created_at: nowIso,
            updated_at: nowIso,
            slots: [],
          };
          store.dailyManifests.push(manifest);

          const { iceboxItems, manifests } = getFallbackWorkspaceDetails(
            store,
            workspace.id,
            manifest.manifest_date
          );

          return {
            workspace: structuredClone(workspace),
            currentMemberManifest: structuredClone(manifest),
            iceboxItems,
            manifests,
          };
        },
        customStore
      );

      return {
        dbStatus,
        ...data,
      };
    },

    async joinWorkspace(input: JoinWorkspaceInput) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const wsRows = await db.sql<RawWorkspaceRow>`
            SELECT
              id,
              slug,
              name,
              weekly_north_star,
              room_passcode,
              created_at,
              updated_at
            FROM workspaces
            WHERE slug = ${input.slug}
            LIMIT 1
          `;

          if (wsRows.length === 0) {
            throw new WorkspaceNotFoundError();
          }

          const requiredPasscode = wsRows[0].room_passcode?.trim() || null;
          if (
            requiredPasscode &&
            !verifyRoomPasscodeHash(requiredPasscode, input.roomPasscode)
          ) {
            throw new WorkspacePasscodeError();
          }

          const workspace = mapWorkspaceRow(wsRows[0]);
          const effectiveDate = input.manifestDate ?? todayDateString();

          const existingRows = await db.sql<{ member_name: string }>`
            SELECT member_name FROM workspace_members WHERE workspace_id = ${workspace.id}::uuid
            UNION
            SELECT member_name FROM daily_manifests WHERE workspace_id = ${workspace.id}::uuid
          `;
          const existingNames = new Set(
            existingRows.map((r) => String(r.member_name).trim().toLowerCase())
          );
          const resolvedName = resolveUniqueMemberName(
            input.memberName,
            input.memberRole,
            existingNames,
            input.verifiedSelfName
          );

          await db.sql`
            INSERT INTO workspace_members (workspace_id, member_name, member_role)
            VALUES (${workspace.id}::uuid, ${resolvedName}, ${input.memberRole})
            ON CONFLICT (workspace_id, member_name) DO UPDATE
              SET member_role = EXCLUDED.member_role, updated_at = NOW()
          `;

          await db.sql`
            INSERT INTO daily_manifests (
              workspace_id,
              member_name,
              member_role,
              manifest_date,
              is_sealed,
              sealed_at,
              bounced_count,
              focus_score
            )
            VALUES (
              ${workspace.id}::uuid,
              ${resolvedName},
              ${input.memberRole},
              ${effectiveDate}::date,
              FALSE,
              NULL,
              0,
              0
            )
            ON CONFLICT (workspace_id, member_name, manifest_date) DO UPDATE
              SET member_role = EXCLUDED.member_role, updated_at = NOW()
          `;

          const memberRows = await db.sql<RawManifestRow>`
            SELECT
              id,
              workspace_id,
              member_name,
              member_role,
              manifest_date::text AS manifest_date,
              is_sealed,
              sealed_at,
              bounced_count,
              focus_score,
              created_at,
              updated_at
            FROM daily_manifests
            WHERE workspace_id = ${workspace.id}::uuid
              AND member_name = ${resolvedName}
              AND manifest_date = ${effectiveDate}::date
            LIMIT 1
          `;

          const memberRow = memberRows[0];
          if (!memberRow) {
            throw new Error(
              `Failed to resolve daily manifest for ${resolvedName} on ${effectiveDate}.`
            );
          }
          const memberSlotsRows = await db.sql<RawSlotRow>`
            SELECT
              id,
              manifest_id,
              slot_order,
              task_title,
              alignment_score,
              completed,
              proof_url,
              proof_note,
              completed_at,
              created_at
            FROM manifest_slots
            WHERE manifest_id = ${memberRow.id}::uuid
            ORDER BY slot_order ASC
          `;

          const currentMemberManifest = mapManifestRow(
            memberRow,
            memberSlotsRows.map(mapSlotRow)
          );

          const { iceboxItems, manifests } = await fetchPgWorkspaceDetails(
            db,
            workspace,
            effectiveDate
          );

          return {
            workspace,
            currentMemberManifest,
            iceboxItems,
            manifests,
          };
        },
        (store) => {
          const found = store.workspaces.find((w) => w.slug === input.slug);
          if (!found) {
            throw new WorkspaceNotFoundError();
          }

          const requiredPasscode = store.roomPasscodes?.[found.id]?.trim() || null;
          if (
            requiredPasscode &&
            !verifyRoomPasscodeHash(requiredPasscode, input.roomPasscode)
          ) {
            throw new WorkspacePasscodeError();
          }

          store.workspaceMembers = store.workspaceMembers ?? [];
          const existingNames = new Set<string>([
            ...store.workspaceMembers
              .filter((m) => m.workspace_id === found.id)
              .map((m) => m.member_name.trim().toLowerCase()),
            ...store.dailyManifests
              .filter((m) => m.workspace_id === found.id)
              .map((m) => m.member_name.trim().toLowerCase()),
          ]);
          const resolvedName = resolveUniqueMemberName(
            input.memberName,
            input.memberRole,
            existingNames,
            input.verifiedSelfName
          );

          const existingMember = store.workspaceMembers.find(
            (m) =>
              m.workspace_id === found.id &&
              m.member_name.toLowerCase() === resolvedName.toLowerCase()
          );
          if (existingMember) {
            existingMember.member_role = input.memberRole;
          } else {
            store.workspaceMembers.push({
              workspace_id: found.id,
              member_name: resolvedName,
              member_role: input.memberRole,
            });
          }

          const today = input.manifestDate ?? todayDateString();
          let memberManifest = store.dailyManifests.find(
            (m) =>
              m.workspace_id === found.id &&
              m.member_name === resolvedName &&
              m.manifest_date === today
          );

          if (!memberManifest) {
            const nowIso = new Date().toISOString();
            memberManifest = {
              id: crypto.randomUUID(),
              workspace_id: found.id,
              member_name: resolvedName,
              member_role: input.memberRole,
              manifest_date: today,
              is_sealed: false,
              sealed_at: null,
              bounced_count: 0,
              focus_score: 0,
              created_at: nowIso,
              updated_at: nowIso,
              slots: [],
            };
            store.dailyManifests.push(memberManifest);
          } else {
            memberManifest.member_role = input.memberRole;
            memberManifest.updated_at = new Date().toISOString();
          }

          const { iceboxItems, manifests } = getFallbackWorkspaceDetails(
            store,
            found.id,
            today
          );

          return {
            workspace: structuredClone(found),
            currentMemberManifest: {
              ...structuredClone(memberManifest),
              slots: [...memberManifest.slots]
                .sort((a, b) => a.slot_order - b.slot_order)
                .map((s) => structuredClone(s)),
            },
            iceboxItems,
            manifests,
          };
        },
        customStore
      );

      return {
        dbStatus,
        ...data,
      };
    },

    async updateNorthStar(slug: string, weeklyNorthStar: string) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const rows = await db.sql<RawWorkspaceRow>`
            UPDATE workspaces
            SET weekly_north_star = ${weeklyNorthStar}, updated_at = NOW()
            WHERE slug = ${slug}
            RETURNING id, slug, name, weekly_north_star, room_passcode, created_at, updated_at
          `;

          if (rows.length === 0) {
            return null;
          }

          return mapWorkspaceRow(rows[0]);
        },
        (store) => {
          const found = store.workspaces.find((w) => w.slug === slug);
          if (!found) {
            return null;
          }
          found.weekly_north_star = weeklyNorthStar;
          found.updated_at = new Date().toISOString();
          return structuredClone(found);
        },
        customStore
      );

      return { dbStatus, workspace: data };
    },

    async saveOrSealManifest(input: SaveOrSealManifestInput) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const wsRows = await db.sql<RawWorkspaceRow>`
            SELECT
              id,
              slug,
              name,
              weekly_north_star,
              created_at,
              updated_at
            FROM workspaces
            WHERE slug = ${input.workspaceSlug}
            LIMIT 1
          `;

          if (wsRows.length === 0) {
            throw new WorkspaceNotFoundError();
          }

          const workspace = mapWorkspaceRow(wsRows[0]);
          const client = await connectDbClient(db);
          let savedManifest: DailyManifestRecord;

          try {
            await client.query('BEGIN');

            const manifestResult = await client.query<
              RawManifestRow & Record<string, unknown>
            >(
              `
                INSERT INTO daily_manifests (
                  workspace_id,
                  member_name,
                  member_role,
                  manifest_date,
                  is_sealed,
                  sealed_at,
                  bounced_count,
                  focus_score,
                  updated_at
                )
                VALUES (
                  $1,
                  $2,
                  $3,
                  COALESCE($7::date, CURRENT_DATE),
                  $4,
                  CASE WHEN $4 THEN NOW() ELSE NULL END,
                  $5,
                  $6,
                  NOW()
                )
                ON CONFLICT (workspace_id, member_name, manifest_date)
                DO UPDATE SET
                  member_role = EXCLUDED.member_role,
                  is_sealed = EXCLUDED.is_sealed,
                  sealed_at = CASE WHEN EXCLUDED.is_sealed THEN NOW() ELSE NULL END,
                  bounced_count = EXCLUDED.bounced_count,
                  focus_score = EXCLUDED.focus_score,
                  updated_at = NOW()
                RETURNING
                  id,
                  workspace_id,
                  member_name,
                  member_role,
                  manifest_date::text AS manifest_date,
                  is_sealed,
                  sealed_at,
                  bounced_count,
                  focus_score,
                  created_at,
                  updated_at
              `,
              [
                workspace.id,
                input.memberName,
                input.memberRole,
                input.isSealed,
                input.bouncedCount,
                input.focusScore,
                input.manifestDate ?? null,
              ]
            );

            const manifestRow = manifestResult.rows[0];
            await client.query(
              'DELETE FROM manifest_slots WHERE manifest_id = $1',
              [manifestRow.id]
            );

            const insertedSlots: ManifestSlotRecord[] = [];
            for (let i = 0; i < input.slots.length; i += 1) {
              const slot = input.slots[i];
              const slotResult = await client.query<
                RawSlotRow & Record<string, unknown>
              >(
                `
                  INSERT INTO manifest_slots (
                    manifest_id,
                    slot_order,
                    task_title,
                    alignment_score,
                    completed,
                    proof_url,
                    proof_note,
                    completed_at
                  )
                  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                  RETURNING
                    id,
                    manifest_id,
                    slot_order,
                    task_title,
                    alignment_score,
                    completed,
                    proof_url,
                    proof_note,
                    completed_at,
                    created_at
                `,
                [
                  manifestRow.id,
                  i + 1,
                  slot.title,
                  slot.alignmentScore,
                  slot.completed,
                  slot.proofUrl ?? null,
                  slot.proofNote ?? null,
                  slot.completed ? slot.completedAt ?? new Date().toISOString() : null,
                ]
              );
              insertedSlots.push(mapSlotRow(slotResult.rows[0]));
            }

            if (input.unselectedItems && input.unselectedItems.length > 0) {
              for (const item of input.unselectedItems) {
                await client.query(
                  `
                    INSERT INTO icebox_items (
                      workspace_id,
                      title,
                      bounce_category,
                      alignment_score,
                      diagnosis,
                      parked_label
                    )
                    VALUES ($1, $2, $3, $4, $5, $6)
                  `,
                  [
                    workspace.id,
                    item.title,
                    item.bounceCategory,
                    item.alignmentScore,
                    item.diagnosis ?? null,
                    item.parkedLabel ?? 'TODAY',
                  ]
                );
              }
            }

            await client.query('COMMIT');
            savedManifest = mapManifestRow(manifestRow, insertedSlots);
          } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
          } finally {
            client.release();
          }

          const { iceboxItems, manifests } = await fetchPgWorkspaceDetails(
            db,
            workspace,
            savedManifest.manifest_date
          );

          return {
            manifest: savedManifest,
            iceboxItems,
            manifests,
          };
        },
        (store) => {
          const workspace = store.workspaces.find(
            (w) => w.slug === input.workspaceSlug
          );
          if (!workspace) {
            throw new WorkspaceNotFoundError();
          }

          const nowIso = new Date().toISOString();
          const targetDate = input.manifestDate ?? todayDateString();

          let existing = store.dailyManifests.find(
            (m) =>
              m.workspace_id === workspace.id &&
              m.member_name === input.memberName &&
              m.manifest_date === targetDate
          );

          if (!existing) {
            existing = {
              id: crypto.randomUUID(),
              workspace_id: workspace.id,
              member_name: input.memberName,
              member_role: input.memberRole,
              manifest_date: targetDate,
              is_sealed: input.isSealed,
              sealed_at: input.isSealed ? nowIso : null,
              bounced_count: input.bouncedCount,
              focus_score: input.focusScore,
              created_at: nowIso,
              updated_at: nowIso,
              slots: [],
            };
            store.dailyManifests.push(existing);
          } else {
            existing.member_role = input.memberRole;
            existing.is_sealed = input.isSealed;
            existing.sealed_at = input.isSealed ? nowIso : null;
            existing.bounced_count = input.bouncedCount;
            existing.focus_score = input.focusScore;
            existing.updated_at = nowIso;
          }

          existing.slots = input.slots.map((slot, index) => ({
            id: crypto.randomUUID(),
            manifest_id: existing.id,
            slot_order: (index + 1) as 1 | 2 | 3 | 4,
            task_title: slot.title,
            alignment_score: slot.alignmentScore,
            completed: slot.completed,
            proof_url: slot.proofUrl ?? null,
            proof_note: slot.proofNote ?? null,
            completed_at: slot.completed ? slot.completedAt ?? nowIso : null,
            created_at: nowIso,
          }));

          if (input.unselectedItems && input.unselectedItems.length > 0) {
            for (const item of input.unselectedItems) {
              store.iceboxItems.push({
                id: crypto.randomUUID(),
                workspace_id: workspace.id,
                title: item.title,
                bounce_category: item.bounceCategory,
                alignment_score: item.alignmentScore,
                diagnosis: item.diagnosis ?? null,
                parked_label: item.parkedLabel ?? 'TODAY',
                created_at: nowIso,
              });
            }
          }

          const { iceboxItems, manifests } = getFallbackWorkspaceDetails(
            store,
            workspace.id,
            existing.manifest_date
          );

          return {
            manifest: structuredClone(existing),
            iceboxItems,
            manifests,
          };
        },
        customStore
      );

      return {
        dbStatus,
        ...data,
      };
    },

    async toggleSlotCompletion(input: ToggleSlotCompletionInput) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const wsRows = await db.sql<RawWorkspaceRow>`
            SELECT
              id,
              slug,
              name,
              weekly_north_star,
              created_at,
              updated_at
            FROM workspaces
            WHERE slug = ${input.workspaceSlug}
            LIMIT 1
          `;

          if (wsRows.length === 0) {
            return null;
          }

          const workspace = mapWorkspaceRow(wsRows[0]);
          const effectiveDate = input.manifestDate ?? todayDateString();
          const manifestRows = await db.sql<RawManifestRow>`
            SELECT
              id,
              workspace_id,
              member_name,
              member_role,
              manifest_date::text AS manifest_date,
              is_sealed,
              sealed_at,
              bounced_count,
              focus_score,
              created_at,
              updated_at
            FROM daily_manifests
            WHERE workspace_id = ${workspace.id}::uuid
              AND member_name = ${input.memberName}
              AND manifest_date = ${effectiveDate}::date
            ORDER BY updated_at DESC
            LIMIT 1
          `;

          if (manifestRows.length === 0) {
            return null;
          }

          const manifestRow = manifestRows[0];
          const nextProofUrl = input.completed
            ? input.proofUrl ?? null
            : null;
          const nextProofNote = input.completed
            ? input.proofNote ?? null
            : null;

          const updatedSlotRows = await db.sql<RawSlotRow>`
            UPDATE manifest_slots
            SET
              completed = ${input.completed},
              proof_url = ${nextProofUrl},
              proof_note = ${nextProofNote},
              completed_at = CASE WHEN ${input.completed} THEN NOW() ELSE NULL END
            WHERE manifest_id = ${manifestRow.id}::uuid
              AND slot_order = ${input.slotOrder}
            RETURNING
              id,
              manifest_id,
              slot_order,
              task_title,
              alignment_score,
              completed,
              proof_url,
              proof_note,
              completed_at,
              created_at
          `;

          if (updatedSlotRows.length === 0) {
            return null;
          }

          const refreshedManifestRows = await db.sql<RawManifestRow>`
            UPDATE daily_manifests
            SET updated_at = NOW()
            WHERE id = ${manifestRow.id}::uuid
            RETURNING
              id,
              workspace_id,
              member_name,
              member_role,
              manifest_date::text AS manifest_date,
              is_sealed,
              sealed_at,
              bounced_count,
              focus_score,
              created_at,
              updated_at
          `;

          const allSlots = await db.sql<RawSlotRow>`
            SELECT
              id,
              manifest_id,
              slot_order,
              task_title,
              alignment_score,
              completed,
              proof_url,
              proof_note,
              completed_at,
              created_at
            FROM manifest_slots
            WHERE manifest_id = ${manifestRow.id}::uuid
            ORDER BY slot_order ASC
          `;

          return mapManifestRow(
            refreshedManifestRows[0] ?? manifestRow,
            allSlots.map(mapSlotRow)
          );
        },
        (store) => {
          const workspace = store.workspaces.find(
            (w) => w.slug === input.workspaceSlug
          );
          if (!workspace) {
            return null;
          }

          const today = input.manifestDate ?? todayDateString();
          const manifest = store.dailyManifests.find(
            (m) =>
              m.workspace_id === workspace.id &&
              m.member_name === input.memberName &&
              m.manifest_date === today
          );

          if (!manifest) {
            return null;
          }

          const slot = manifest.slots.find(
            (s) => s.slot_order === input.slotOrder
          );
          if (!slot) {
            return null;
          }

          const nowIso = new Date().toISOString();
          slot.completed = input.completed;
          slot.proof_url = input.completed ? input.proofUrl ?? null : null;
          slot.proof_note = input.completed ? input.proofNote ?? null : null;
          slot.completed_at = input.completed ? nowIso : null;
          manifest.updated_at = nowIso;

          return {
            ...structuredClone(manifest),
            slots: [...manifest.slots]
              .sort((a, b) => a.slot_order - b.slot_order)
              .map((s) => structuredClone(s)),
          };
        },
        customStore
      );

      return { dbStatus, manifest: data };
    },

    async applyTeamAction(input: TeamActionInput) {
      const targetDate = input.manifestDate ?? todayDateString();
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const wsRows = await db.sql<RawWorkspaceRow>`
            SELECT id, slug, name, weekly_north_star, created_at, updated_at
            FROM workspaces
            WHERE slug = ${input.workspaceSlug}
            LIMIT 1
          `;
          if (wsRows.length === 0) return null;
          const workspace = mapWorkspaceRow(wsRows[0]);
          let slotAdded = false;
          let revisedTitle: string | null = null;

          const client = await connectDbClient(db);
          try {
            await client.query('BEGIN');

            if (input.action === 'ASSIGN' || input.action === 'REVISION' || input.action === 'FLAG_BUG') {
              if (input.action === 'ASSIGN') {
                await client.query(
                  `
                    INSERT INTO daily_manifests (
                      workspace_id, member_name, member_role, manifest_date,
                      is_sealed, sealed_at, bounced_count, focus_score
                    )
                    VALUES ($1::uuid, $2, $3, $4::date, FALSE, NULL, 0, 0)
                    ON CONFLICT (workspace_id, member_name, manifest_date) DO NOTHING
                  `,
                  [workspace.id, input.targetName, input.targetRole ?? 'MEMBER', targetDate]
                );
              }
              const manifestRes = await client.query<RawManifestRow & Record<string, unknown>>(
                `
                  SELECT id, workspace_id, member_name, member_role,
                         manifest_date::text AS manifest_date, is_sealed, sealed_at,
                         bounced_count, focus_score, created_at, updated_at
                  FROM daily_manifests
                  WHERE workspace_id = $1::uuid
                    AND member_name = $2
                    AND manifest_date = $3::date
                  LIMIT 1
                `,
                [workspace.id, input.targetName, targetDate]
              );
              if (manifestRes.rows.length > 0) {
                const manifestId = manifestRes.rows[0].id;
                const slotRes = await client.query<RawSlotRow & Record<string, unknown>>(
                  `
                    SELECT id, manifest_id, slot_order, task_title, alignment_score,
                           completed, proof_url, proof_note, completed_at, created_at
                    FROM manifest_slots
                    WHERE manifest_id = $1::uuid
                    ORDER BY slot_order ASC
                  `,
                  [manifestId]
                );
                const slotRows = slotRes.rows.map(mapSlotRow);

                if (input.action === 'ASSIGN') {
                  const order = nextFreeSlotOrder(slotRows);
                  if (order !== null && slotRows.length < MAX_TEAM_SLOTS) {
                    await client.query(
                      `
                        INSERT INTO manifest_slots (manifest_id, slot_order, task_title, alignment_score, completed)
                        VALUES ($1::uuid, $2, $3, 80, FALSE)
                      `,
                      [manifestId, order, (input.taskTitle ?? 'Assigned task').slice(0, 240)]
                    );
                    slotAdded = true;
                  }
                } else {
                  const slot = findRevisionSlot(slotRows, input);
                  if (slot) {
                    revisedTitle = slot.task_title;
                    await client.query(
                      `
                        UPDATE manifest_slots
                        SET completed = FALSE,
                            completed_at = NULL,
                            proof_note = $1
                        WHERE id = $2::uuid
                      `,
                      [revisionProofNote(input), slot.id]
                    );
                  }
                }
                await client.query(
                  'UPDATE daily_manifests SET updated_at = NOW() WHERE id = $1::uuid',
                  [manifestId]
                );
              }
            }

            const planned = planTeamNotifications(input, { slotAdded, revisedTitle });
            for (const entry of planned) {
              await client.query(
                `
                  INSERT INTO team_notifications (
                    workspace_id, sender_name, recipient_name, kind, message, related_task, is_read
                  )
                  VALUES ($1::uuid, $2, $3, $4, $5, $6, FALSE)
                `,
                [
                  workspace.id,
                  clipName(input.actorName),
                  clipName(entry.recipient_name),
                  entry.kind,
                  entry.message,
                  entry.related_task,
                ]
              );
            }

            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
          } finally {
            client.release();
          }

          const details = await fetchPgWorkspaceDetails(db, workspace, targetDate);
          return {
            manifests: details.manifests,
            notifications: await pgFetchNotifications(db, workspace.id),
          };
        },
        (store) => {
          const workspace = store.workspaces.find((w) => w.slug === input.workspaceSlug);
          if (!workspace) return null;
          const nowIso = new Date().toISOString();
          let slotAdded = false;
          let revisedTitle: string | null = null;

          let manifest = store.dailyManifests.find(
            (m) =>
              m.workspace_id === workspace.id &&
              m.member_name === input.targetName &&
              m.manifest_date === targetDate
          );
          if (!manifest && input.action === 'ASSIGN') {
            manifest = {
              id: crypto.randomUUID(),
              workspace_id: workspace.id,
              member_name: input.targetName,
              member_role: input.targetRole ?? 'MEMBER',
              manifest_date: targetDate,
              is_sealed: false,
              sealed_at: null,
              bounced_count: 0,
              focus_score: 0,
              created_at: nowIso,
              updated_at: nowIso,
              slots: [],
            };
            store.dailyManifests.push(manifest);
          }

          if (manifest) {
            if (input.action === 'ASSIGN') {
              const order = nextFreeSlotOrder(manifest.slots);
              if (order !== null && manifest.slots.length < MAX_TEAM_SLOTS) {
                manifest.slots.push({
                  id: crypto.randomUUID(),
                  manifest_id: manifest.id,
                  slot_order: order as 1 | 2 | 3 | 4,
                  task_title: (input.taskTitle ?? 'Assigned task').slice(0, 240),
                  alignment_score: 80,
                  completed: false,
                  proof_url: null,
                  proof_note: null,
                  completed_at: null,
                  created_at: nowIso,
                });
                slotAdded = true;
              }
            } else if (input.action === 'REVISION' || input.action === 'FLAG_BUG') {
              const slot = findRevisionSlot(manifest.slots, input);
              if (slot) {
                revisedTitle = slot.task_title;
                slot.completed = false;
                slot.completed_at = null;
                slot.proof_note = revisionProofNote(input);
              }
            }
            manifest.updated_at = nowIso;
          }

          pushFallbackNotifications(
            store,
            workspace.id,
            input.actorName,
            planTeamNotifications(input, { slotAdded, revisedTitle })
          );
          const details = getFallbackWorkspaceDetails(store, workspace.id, targetDate);
          return {
            manifests: details.manifests,
            notifications: fallbackNotifications(store, workspace.id),
          };
        },
        customStore
      );

      return { dbStatus, found: data !== null, ...(data ?? { manifests: [], notifications: [] }) };
    },

    async recordHandoffNotifications(input: HandoffInput) {
      const senderIsLeader = /^TEAM[\s_-]*LEADER$/i.test(
        input.senderRole.trim()
      );
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const wsRows = await db.sql<RawWorkspaceRow>`
            SELECT id, slug, name, weekly_north_star, created_at, updated_at
            FROM workspaces
            WHERE slug = ${input.workspaceSlug}
            LIMIT 1
          `;
          if (wsRows.length === 0) return [] as TeamNotificationRecord[];
          const workspace = mapWorkspaceRow(wsRows[0]);
          const effectiveDate = input.manifestDate ?? todayDateString();
          const details = await fetchPgWorkspaceDetails(db, workspace, effectiveDate);
          const targets = getDownstreamHandoffTargets(
            input.senderName,
            input.senderRole,
            input.taskTitle,
            details.manifests
          );

          // Check if a revision or bug-flag occurred AFTER the last handoff for this task!
          const revisionRows = await db.sql<{ latest_rev: Date | string | null }>`
            SELECT MAX(created_at) AS latest_rev
            FROM team_notifications
            WHERE workspace_id = ${workspace.id}::uuid
              AND related_task = ${input.taskTitle}
              AND (message ILIKE '%flagged a bug%' OR message ILIKE '%requested a revision%')
          `;
          const latestRevTime = revisionRows[0]?.latest_rev
            ? new Date(revisionRows[0].latest_rev).getTime()
            : 0;

          const created: PlannedNotification[] = [];
          for (const t of targets) {
            const dup = await db.sql<{ latest_handoff: Date | string | null }>`
              SELECT MAX(created_at) AS latest_handoff
              FROM team_notifications
              WHERE workspace_id = ${workspace.id}::uuid
                AND kind = 'HANDOFF_TAG'
                AND sender_name = ${clipName(input.senderName)}
                AND recipient_name = ${clipName(t.recipientName)}
                AND related_task = ${input.taskTitle}
                AND created_at::date = ${effectiveDate}::date
            `;
            const lastHandoffTime = dup[0]?.latest_handoff
              ? new Date(dup[0].latest_handoff).getTime()
              : 0;
            // Allow re-notifying when a bug/revision happened AFTER the previous handoff!
            const isRevisionFix = latestRevTime > 0 && latestRevTime > lastHandoffTime;
            if (lastHandoffTime > 0 && !isRevisionFix) continue;

            created.push({
              recipient_name: t.recipientName,
              kind: 'HANDOFF_TAG',
              message: isRevisionFix
                ? `${input.senderName} (${input.senderRole}) fixed & re-completed "${input.taskTitle}" — ready for re-check.`
                : t.reason,
              related_task: input.taskTitle,
            });
          }

          // Always notify TEAM_LEAD with a real-time Leader Digest when a non-leader finishes or re-fixes a task
          if (!senderIsLeader) {
            const leaderDup = await db.sql<{ latest_digest: Date | string | null }>`
              SELECT MAX(created_at) AS latest_digest
              FROM team_notifications
              WHERE workspace_id = ${workspace.id}::uuid
                AND kind = 'EOD_SUMMARY'
                AND sender_name = ${clipName(input.senderName)}
                AND recipient_name = 'TEAM_LEAD'
                AND related_task = ${input.taskTitle}
                AND created_at::date = ${effectiveDate}::date
            `;
            const lastDigestTime = leaderDup[0]?.latest_digest
              ? new Date(leaderDup[0].latest_digest).getTime()
              : 0;
            const isRevisionFix = latestRevTime > 0 && latestRevTime > lastDigestTime;
            if (lastDigestTime === 0 || isRevisionFix) {
              created.push({
                recipient_name: 'TEAM_LEAD',
                kind: 'EOD_SUMMARY',
                message: isRevisionFix
                  ? `${input.senderName} (${input.senderRole}) fixed & re-completed "${input.taskTitle}" — ready for leader review.`
                  : `${input.senderName} (${input.senderRole}) completed "${input.taskTitle}" — ready for leader review.`,
                related_task: input.taskTitle,
              });
            }
          }

          await pgInsertNotifications(db, workspace.id, input.senderName, created);
          return pgFetchNotifications(db, workspace.id);
        },
        (store) => {
          const workspace = store.workspaces.find((w) => w.slug === input.workspaceSlug);
          if (!workspace) return [] as TeamNotificationRecord[];
          const details = getFallbackWorkspaceDetails(store, workspace.id);
          const targets = getDownstreamHandoffTargets(
            input.senderName,
            input.senderRole,
            input.taskTitle,
            details.manifests
          );
          const today = todayDateString();
          const latestRevTime = store.teamNotifications
            .filter(
              (n) =>
                n.workspace_id === workspace.id &&
                n.related_task === input.taskTitle &&
                /flagged a bug|requested a revision/i.test(n.message)
            )
            .reduce((max, n) => Math.max(max, new Date(n.created_at).getTime()), 0);

          const fresh: PlannedNotification[] = [];
          for (const t of targets) {
            const lastHandoffTime = store.teamNotifications
              .filter(
                (n) =>
                  n.workspace_id === workspace.id &&
                  n.kind === 'HANDOFF_TAG' &&
                  n.sender_name === clipName(input.senderName) &&
                  n.recipient_name === clipName(t.recipientName) &&
                  n.related_task === input.taskTitle &&
                  n.created_at.slice(0, 10) === today
              )
              .reduce((max, n) => Math.max(max, new Date(n.created_at).getTime()), 0);
            const isRevisionFix = latestRevTime > 0 && latestRevTime > lastHandoffTime;
            if (lastHandoffTime > 0 && !isRevisionFix) continue;
            fresh.push({
              recipient_name: t.recipientName,
              kind: 'HANDOFF_TAG',
              message: isRevisionFix
                ? `${input.senderName} (${input.senderRole}) fixed & re-completed "${input.taskTitle}" — ready for re-check.`
                : t.reason,
              related_task: input.taskTitle,
            });
          }

          if (!senderIsLeader) {
            const lastDigestTime = store.teamNotifications
              .filter(
                (n) =>
                  n.workspace_id === workspace.id &&
                  n.kind === 'EOD_SUMMARY' &&
                  n.sender_name === clipName(input.senderName) &&
                  n.recipient_name === 'TEAM_LEAD' &&
                  n.related_task === input.taskTitle &&
                  n.created_at.slice(0, 10) === today
              )
              .reduce((max, n) => Math.max(max, new Date(n.created_at).getTime()), 0);
            const isRevisionFix = latestRevTime > 0 && latestRevTime > lastDigestTime;
            if (lastDigestTime === 0 || isRevisionFix) {
              fresh.push({
                recipient_name: 'TEAM_LEAD',
                kind: 'EOD_SUMMARY',
                message: isRevisionFix
                  ? `${input.senderName} (${input.senderRole}) fixed & re-completed "${input.taskTitle}" — ready for leader review.`
                  : `${input.senderName} (${input.senderRole}) completed "${input.taskTitle}" — ready for leader review.`,
                related_task: input.taskTitle,
              });
            }
          }

          pushFallbackNotifications(store, workspace.id, input.senderName, fresh);
          return fallbackNotifications(store, workspace.id);
        },
        customStore
      );
      return { dbStatus, notifications: data };
    },
    async addIceboxItem(input: AddIceboxItemInput) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const wsRows = await db.sql<RawWorkspaceRow>`
            SELECT
              id,
              slug,
              name,
              weekly_north_star,
              created_at,
              updated_at
            FROM workspaces
            WHERE slug = ${input.workspaceSlug}
            LIMIT 1
          `;

          if (wsRows.length === 0) {
            throw new WorkspaceNotFoundError();
          }

          const workspaceId = wsRows[0].id;
          const insertedRows = await db.sql<RawIceboxRow>`
            INSERT INTO icebox_items (
              workspace_id,
              title,
              bounce_category,
              alignment_score,
              diagnosis,
              parked_label
            )
            VALUES (
              ${workspaceId}::uuid,
              ${input.title},
              ${input.bounceCategory},
              ${input.alignmentScore},
              ${input.diagnosis ?? null},
              ${input.parkedLabel ?? 'TODAY'}
            )
            RETURNING
              id,
              workspace_id,
              title,
              bounce_category,
              alignment_score,
              diagnosis,
              parked_label,
              created_at
          `;

          return mapIceboxRow(insertedRows[0]);
        },
        (store) => {
          const workspace = store.workspaces.find(
            (w) => w.slug === input.workspaceSlug
          );
          if (!workspace) {
            throw new WorkspaceNotFoundError();
          }

          const item: IceboxItemRecord = {
            id: crypto.randomUUID(),
            workspace_id: workspace.id,
            title: input.title,
            bounce_category: input.bounceCategory,
            alignment_score: input.alignmentScore,
            diagnosis: input.diagnosis ?? null,
            parked_label: input.parkedLabel ?? 'TODAY',
            created_at: new Date().toISOString(),
          };
          store.iceboxItems.push(item);

          return structuredClone(item);
        },
        customStore
      );

      return { dbStatus, item: data };
    },

    async deleteIceboxItem(id: string, workspaceSlug?: string) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          if (workspaceSlug) {
            const wsRows = await db.sql<{ id: string }>`
              SELECT id FROM workspaces WHERE slug = ${workspaceSlug} LIMIT 1
            `;
            if (wsRows.length === 0) {
              return null;
            }
            const workspaceId = wsRows[0].id;
            const deleted = await db.sql<{ id: string }>`
              DELETE FROM icebox_items
              WHERE id = ${id}::uuid AND workspace_id = ${workspaceId}::uuid
              RETURNING id
            `;
            return deleted[0]?.id ? String(deleted[0].id) : null;
          }

          const deleted = await db.sql<{ id: string }>`
            DELETE FROM icebox_items
            WHERE id = ${id}::uuid
            RETURNING id
          `;
          return deleted[0]?.id ? String(deleted[0].id) : null;
        },
        (store) => {
          let workspaceId: string | undefined;
          if (workspaceSlug) {
            const workspace = store.workspaces.find(
              (w) => w.slug === workspaceSlug
            );
            if (!workspace) {
              return null;
            }
            workspaceId = workspace.id;
          }

          const idx = store.iceboxItems.findIndex(
            (item) =>
              item.id === id &&
              (workspaceId === undefined || item.workspace_id === workspaceId)
          );
          if (idx === -1) {
            return null;
          }

          const [removed] = store.iceboxItems.splice(idx, 1);
          return removed.id;
        },
        customStore
      );

      return { dbStatus, deletedId: data };
    },
  };
}

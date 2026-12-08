import crypto from 'node:crypto';
import type { Config, Context } from '@netlify/functions';
import type {
  ApiErrorResponse,
  DbStatus,
  NotificationKind,
  TeamNotificationRecord,
} from '../../src/shared/types';
import { type DatabaseClient, withDbFallback } from '../lib/db';
import type { FallbackStore } from '../lib/fallback-store';
import {
  clearPinFailures,
  getClientRateKey,
  isPinRateLimited,
  MissingSigningSecretError,
  recordPinFailure,
  verifyMemberSessionToken,
  verifyRoomPasscodeHash,
} from '../lib/security';

const MAX_NOTIFICATIONS = 30;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EodWrapupDeps {
  customStore?: FallbackStore;
}

interface RawNotificationRow {
  id: string;
  workspace_id: string;
  sender_name: string;
  recipient_name: string;
  kind: NotificationKind;
  message: string;
  related_task: string | null;
  is_read: boolean;
  created_at: Date | string;
}

interface TaggedTeammateInput {
  name: string;
  taskTitle?: string;
  kind?: 'HANDOFF_TAG' | 'OVERLAP_ALERT';
}

function errorResponse(status: number, body: ApiErrorResponse): Response {
  return Response.json(body, { status });
}

function toIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function mapNotificationRow(row: RawNotificationRow): TeamNotificationRecord {
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    sender_name: String(row.sender_name),
    recipient_name: String(row.recipient_name),
    kind: row.kind,
    message: String(row.message),
    related_task: row.related_task === null ? null : String(row.related_task),
    is_read: Boolean(row.is_read),
    created_at: toIsoString(row.created_at),
  };
}

async function resolvePgWorkspaceAuth(
  db: DatabaseClient,
  slug: string,
  providedPasscode: string | null
): Promise<{ workspaceId: string | null; authorized: boolean }> {
  const rows = await db.sql<{ id: string; room_passcode: string | null }>`
    SELECT id, room_passcode
    FROM workspaces
    WHERE slug = ${slug}
    LIMIT 1
  `;
  if (rows.length === 0) {
    return { workspaceId: null, authorized: true };
  }
  return {
    workspaceId: String(rows[0].id),
    authorized: verifyRoomPasscodeHash(rows[0].room_passcode, providedPasscode),
  };
}

async function fetchPgNotifications(
  db: DatabaseClient,
  workspaceId: string
): Promise<TeamNotificationRecord[]> {
  const rows = await db.sql<RawNotificationRow>`
    SELECT
      id,
      workspace_id,
      sender_name,
      recipient_name,
      kind,
      message,
      related_task,
      is_read,
      created_at
    FROM team_notifications
    WHERE workspace_id = ${workspaceId}::uuid
    ORDER BY created_at DESC
    LIMIT ${MAX_NOTIFICATIONS}
  `;
  return rows.map(mapNotificationRow);
}

function fetchFallbackNotifications(
  store: FallbackStore,
  workspaceId: string
): TeamNotificationRecord[] {
  return store.teamNotifications
    .filter((item) => item.workspace_id === workspaceId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, MAX_NOTIFICATIONS)
    .map((item) => structuredClone(item));
}

function parseNonNegativeInt(value: unknown, fieldName: string): number | string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
    return `${fieldName} must be a non-negative integer.`;
  }
  return parsed;
}

export function createEodWrapupHandler(deps?: EodWrapupDeps) {
  const customStore = deps?.customStore;

  return async (req: Request, _context?: Context): Promise<Response> => {
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const rawSlug =
        url.searchParams.get('slug')?.trim() ||
        url.searchParams.get('workspaceSlug')?.trim();

      if (!rawSlug) {
        return errorResponse(400, {
          error: 'Query parameter "slug" is required.',
          code: 'INVALID_INPUT',
        });
      }

      const workspaceSlug = rawSlug.toLowerCase();
      const getRateKey = getClientRateKey(req, workspaceSlug);
      if (isPinRateLimited(getRateKey)) {
        return errorResponse(429, {
          error: 'Too many incorrect Room Passcode attempts. Please wait a few minutes.',
          code: 'RATE_LIMITED',
        });
      }
      const roomPasscodeHeader = req.headers.get('x-room-passcode');
      const { dbStatus, data } = await withDbFallback<{
        found: boolean;
        authorized: boolean;
        notifications: TeamNotificationRecord[];
      }>(
        async (db) => {
          const auth = await resolvePgWorkspaceAuth(
            db,
            workspaceSlug,
            roomPasscodeHeader
          );
          if (!auth.workspaceId) {
            return { found: false, authorized: true, notifications: [] };
          }
          if (!auth.authorized) {
            return { found: true, authorized: false, notifications: [] };
          }
          const notifications = await fetchPgNotifications(db, auth.workspaceId);
          return { found: true, authorized: true, notifications };
        },
        (store) => {
          const workspace = store.workspaces.find((w) => w.slug === workspaceSlug);
          if (!workspace) {
            return { found: false, authorized: true, notifications: [] };
          }
          const stored = store.roomPasscodes?.[workspace.id] ?? null;
          if (!verifyRoomPasscodeHash(stored, roomPasscodeHeader)) {
            return { found: true, authorized: false, notifications: [] };
          }
          return {
            found: true,
            authorized: true,
            notifications: fetchFallbackNotifications(store, workspace.id),
          };
        },
        customStore
      );

      if (!data.found) {
        return errorResponse(404, {
          error: `Workspace "${workspaceSlug}" was not found.`,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }
      if (!data.authorized) {
        recordPinFailure(getRateKey);
        return errorResponse(403, {
          error: 'This Team Room is protected. Enter the correct Room Passcode.',
          code: 'ROOM_PASSCODE_REQUIRED',
        });
      }
      clearPinFailures(getRateKey);

      return Response.json(
        { dbStatus, notifications: data.notifications },
        { status: 200 }
      );
    }

    if (req.method === 'POST') {
      let rawBody: unknown;
      try {
        rawBody = await req.json();
      } catch {
        return errorResponse(400, {
          error: 'Request body must be valid JSON.',
          code: 'INVALID_INPUT',
        });
      }

      if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        return errorResponse(400, {
          error: 'Request body must be a JSON object.',
          code: 'INVALID_INPUT',
        });
      }

      const body = rawBody as Record<string, unknown>;
      if (
        typeof body.workspaceSlug !== 'string' ||
        body.workspaceSlug.trim().length === 0
      ) {
        return errorResponse(400, {
          error: 'workspaceSlug is required.',
          code: 'INVALID_INPUT',
        });
      }
      const workspaceSlug = body.workspaceSlug.trim().toLowerCase();

      const rawPostToken = req.headers.get('x-member-token');
      if (!rawPostToken?.trim()) {
        return errorResponse(401, {
          error: 'A valid member session token (x-member-token) is required to post an EOD wrap-up.',
          code: 'MEMBER_TOKEN_REQUIRED',
        });
      }
      let postClaims: ReturnType<typeof verifyMemberSessionToken>;
      try {
        postClaims = verifyMemberSessionToken(rawPostToken);
      } catch (err) {
        if (err instanceof MissingSigningSecretError) {
          return errorResponse(503, { error: err.message, code: err.code });
        }
        throw err;
      }
      if (!postClaims || postClaims.slug !== workspaceSlug) {
        return errorResponse(403, {
          error: 'Invalid or expired member session token for this Team Room.',
          code: 'INVALID_MEMBER_TOKEN',
        });
      }

      if (
        typeof body.memberName !== 'string' ||
        body.memberName.trim().length === 0 ||
        body.memberName.trim().length > 80
      ) {
        return errorResponse(400, {
          error: 'memberName must be between 1 and 80 characters.',
          code: 'INVALID_INPUT',
        });
      }
      const memberName = postClaims.memberName;

      if (body.memberRole !== undefined && typeof body.memberRole !== 'string') {
        return errorResponse(400, {
          error: 'memberRole must be a string.',
          code: 'INVALID_INPUT',
        });
      }

      const completedCount = parseNonNegativeInt(body.completedCount, 'completedCount');
      if (typeof completedCount === 'string') {
        return errorResponse(400, { error: completedCount, code: 'INVALID_INPUT' });
      }
      const totalCount = parseNonNegativeInt(body.totalCount, 'totalCount');
      if (typeof totalCount === 'string') {
        return errorResponse(400, { error: totalCount, code: 'INVALID_INPUT' });
      }
      const carriedCount = parseNonNegativeInt(body.carriedCount, 'carriedCount');
      if (typeof carriedCount === 'string') {
        return errorResponse(400, { error: carriedCount, code: 'INVALID_INPUT' });
      }
      const parkedCount = parseNonNegativeInt(body.parkedCount, 'parkedCount');
      if (typeof parkedCount === 'string') {
        return errorResponse(400, { error: parkedCount, code: 'INVALID_INPUT' });
      }

      let handoffNote = '';
      if (body.handoffNote !== undefined && body.handoffNote !== null) {
        if (typeof body.handoffNote !== 'string') {
          return errorResponse(400, {
            error: 'handoffNote must be a string.',
            code: 'INVALID_INPUT',
          });
        }
        handoffNote = body.handoffNote.trim().slice(0, 400);
      }

      const taggedTeammates: TaggedTeammateInput[] = [];
      if (body.taggedTeammates !== undefined) {
        if (!Array.isArray(body.taggedTeammates)) {
          return errorResponse(400, {
            error: 'taggedTeammates must be an array.',
            code: 'INVALID_INPUT',
          });
        }
        if (body.taggedTeammates.length > 10) {
          return errorResponse(400, {
            error: 'taggedTeammates cannot exceed 10 entries.',
            code: 'INVALID_INPUT',
          });
        }

        for (const item of body.taggedTeammates) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) {
            return errorResponse(400, {
              error: 'Each tagged teammate entry must be an object.',
              code: 'INVALID_INPUT',
            });
          }
          const record = item as Record<string, unknown>;
          if (
            typeof record.name !== 'string' ||
            record.name.trim().length === 0 ||
            record.name.trim().length > 80
          ) {
            return errorResponse(400, {
              error: 'Each tagged teammate must include a valid name.',
              code: 'INVALID_INPUT',
            });
          }
          if (
            record.taskTitle !== undefined &&
            record.taskTitle !== null &&
            typeof record.taskTitle !== 'string'
          ) {
            return errorResponse(400, {
              error: 'taggedTeammates[].taskTitle must be a string.',
              code: 'INVALID_INPUT',
            });
          }
          if (
            record.kind !== undefined &&
            record.kind !== 'HANDOFF_TAG' &&
            record.kind !== 'OVERLAP_ALERT'
          ) {
            return errorResponse(400, {
              error: 'taggedTeammates[].kind must be HANDOFF_TAG or OVERLAP_ALERT.',
              code: 'INVALID_INPUT',
            });
          }

          taggedTeammates.push({
            name: record.name.trim(),
            taskTitle:
              typeof record.taskTitle === 'string' && record.taskTitle.trim().length > 0
                ? record.taskTitle.trim().slice(0, 240)
                : undefined,
            kind: record.kind === 'OVERLAP_ALERT' ? 'OVERLAP_ALERT' : 'HANDOFF_TAG',
          });
        }
      }

      const summaryBase = `${memberName} wrapped up: ${completedCount}/${totalCount} done · ${carriedCount} carried to tomorrow · ${parkedCount} parked.`;
      const summaryMessage = handoffNote
        ? `${summaryBase} Note: ${handoffNote}`
        : summaryBase;

      const toInsert: Array<{
        sender_name: string;
        recipient_name: string;
        kind: NotificationKind;
        message: string;
        related_task: string | null;
      }> = [
        {
          sender_name: memberName,
          recipient_name: 'TEAM_LEAD',
          kind: 'EOD_SUMMARY',
          message: summaryMessage,
          related_task: null,
        },
      ];

      for (const tag of taggedTeammates) {
        const kind: NotificationKind =
          tag.kind === 'OVERLAP_ALERT' ? 'OVERLAP_ALERT' : 'HANDOFF_TAG';
        const relatedTask = tag.taskTitle ?? null;
        let msg: string;
        if (kind === 'OVERLAP_ALERT') {
          msg = relatedTask
            ? `${memberName} flagged an overlap on "${relatedTask}" during EOD wrap-up.`
            : `${memberName} flagged a task overlap during EOD wrap-up.`;
        } else {
          msg = relatedTask
            ? `${memberName} tagged ${tag.name} for handoff on "${relatedTask}".`
            : `${memberName} tagged ${tag.name} in their EOD wrap-up.`;
        }
        if (handoffNote) {
          msg = `${msg} Note: ${handoffNote}`;
        }

        toInsert.push({
          sender_name: memberName,
          recipient_name: tag.name,
          kind,
          message: msg,
          related_task: relatedTask,
        });
      }

      const postRateKey = getClientRateKey(req, workspaceSlug);
      if (isPinRateLimited(postRateKey)) {
        return errorResponse(429, {
          error: 'Too many incorrect Room Passcode attempts. Please wait a few minutes.',
          code: 'RATE_LIMITED',
        });
      }
      const roomPasscodeHeader = req.headers.get('x-room-passcode');
      const { dbStatus, data } = await withDbFallback<{
        found: boolean;
        authorized: boolean;
        created: TeamNotificationRecord[];
        notifications: TeamNotificationRecord[];
      }>(
        async (db) => {
          const auth = await resolvePgWorkspaceAuth(
            db,
            workspaceSlug,
            roomPasscodeHeader
          );
          if (!auth.workspaceId) {
            return { found: false, authorized: true, created: [], notifications: [] };
          }
          if (!auth.authorized) {
            return { found: true, authorized: false, created: [], notifications: [] };
          }
          const workspaceId = auth.workspaceId;

          const created: TeamNotificationRecord[] = [];
          for (const entry of toInsert) {
            const rows = await db.sql<RawNotificationRow>`
              INSERT INTO team_notifications (
                workspace_id,
                sender_name,
                recipient_name,
                kind,
                message,
                related_task,
                is_read
              )
              VALUES (
                ${workspaceId}::uuid,
                ${entry.sender_name},
                ${entry.recipient_name},
                ${entry.kind},
                ${entry.message},
                ${entry.related_task},
                FALSE
              )
              RETURNING
                id,
                workspace_id,
                sender_name,
                recipient_name,
                kind,
                message,
                related_task,
                is_read,
                created_at
            `;
            created.push(mapNotificationRow(rows[0]));
          }

          const notifications = await fetchPgNotifications(db, workspaceId);
          return { found: true, authorized: true, created, notifications };
        },
        (store) => {
          const workspace = store.workspaces.find((w) => w.slug === workspaceSlug);
          if (!workspace) {
            return { found: false, authorized: true, created: [], notifications: [] };
          }
          const stored = store.roomPasscodes?.[workspace.id] ?? null;
          if (!verifyRoomPasscodeHash(stored, roomPasscodeHeader)) {
            return { found: true, authorized: false, created: [], notifications: [] };
          }

          const baseTime = Date.now();
          const created: TeamNotificationRecord[] = toInsert.map((entry, idx) => {
            const record: TeamNotificationRecord = {
              id: crypto.randomUUID(),
              workspace_id: workspace.id,
              sender_name: entry.sender_name,
              recipient_name: entry.recipient_name,
              kind: entry.kind,
              message: entry.message,
              related_task: entry.related_task,
              is_read: false,
              created_at: new Date(baseTime + idx).toISOString(),
            };
            store.teamNotifications.push(record);
            return structuredClone(record);
          });

          return {
            found: true,
            authorized: true,
            created,
            notifications: fetchFallbackNotifications(store, workspace.id),
          };
        },
        customStore
      );

      if (!data.found) {
        return errorResponse(404, {
          error: `Workspace "${workspaceSlug}" was not found.`,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }
      if (!data.authorized) {
        recordPinFailure(postRateKey);
        return errorResponse(403, {
          error: 'This Team Room is protected. Enter the correct Room Passcode.',
          code: 'ROOM_PASSCODE_REQUIRED',
        });
      }
      clearPinFailures(postRateKey);

      return Response.json(
        {
          dbStatus: dbStatus as DbStatus,
          created: data.created,
          notifications: data.notifications,
        },
        { status: 201 }
      );
    }

    if (req.method === 'PATCH') {
      let rawBody: unknown;
      try {
        rawBody = await req.json();
      } catch {
        return errorResponse(400, {
          error: 'Request body must be valid JSON.',
          code: 'INVALID_INPUT',
        });
      }

      if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        return errorResponse(400, {
          error: 'Request body must be a JSON object.',
          code: 'INVALID_INPUT',
        });
      }

      const body = rawBody as Record<string, unknown>;
      if (
        typeof body.workspaceSlug !== 'string' ||
        body.workspaceSlug.trim().length === 0
      ) {
        return errorResponse(400, {
          error: 'workspaceSlug is required.',
          code: 'INVALID_INPUT',
        });
      }
      const workspaceSlug = body.workspaceSlug.trim().toLowerCase();

      const rawPatchToken = req.headers.get('x-member-token');
      if (!rawPatchToken?.trim()) {
        return errorResponse(401, {
          error: 'A valid member session token (x-member-token) is required to update notifications.',
          code: 'MEMBER_TOKEN_REQUIRED',
        });
      }
      let patchClaims: ReturnType<typeof verifyMemberSessionToken>;
      try {
        patchClaims = verifyMemberSessionToken(rawPatchToken);
      } catch (err) {
        if (err instanceof MissingSigningSecretError) {
          return errorResponse(503, { error: err.message, code: err.code });
        }
        throw err;
      }
      if (!patchClaims || patchClaims.slug !== workspaceSlug) {
        return errorResponse(403, {
          error: 'Invalid or expired member session token for this Team Room.',
          code: 'INVALID_MEMBER_TOKEN',
        });
      }

      const markAllRead = body.markAllRead === true;
      const notificationId =
        typeof body.notificationId === 'string'
          ? body.notificationId.trim()
          : undefined;

      if (!markAllRead && !notificationId) {
        return errorResponse(400, {
          error: 'Either markAllRead: true or notificationId must be provided.',
          code: 'INVALID_INPUT',
        });
      }

      if (notificationId && !UUID_REGEX.test(notificationId)) {
        return errorResponse(400, {
          error: 'notificationId must be a valid UUID.',
          code: 'INVALID_INPUT',
        });
      }

      const patchRateKey = getClientRateKey(req, workspaceSlug);
      if (isPinRateLimited(patchRateKey)) {
        return errorResponse(429, {
          error: 'Too many incorrect Room Passcode attempts. Please wait a few minutes.',
          code: 'RATE_LIMITED',
        });
      }
      const roomPasscodeHeader = req.headers.get('x-room-passcode');
      const { dbStatus, data } = await withDbFallback<{
        found: boolean;
        authorized: boolean;
        notifications: TeamNotificationRecord[];
      }>(
        async (db) => {
          const auth = await resolvePgWorkspaceAuth(
            db,
            workspaceSlug,
            roomPasscodeHeader
          );
          if (!auth.workspaceId) {
            return { found: false, authorized: true, notifications: [] };
          }
          if (!auth.authorized) {
            return { found: true, authorized: false, notifications: [] };
          }
          const workspaceId = auth.workspaceId;

          if (markAllRead) {
            await db.sql`
              UPDATE team_notifications
              SET is_read = TRUE
              WHERE workspace_id = ${workspaceId}::uuid
                AND is_read = FALSE
            `;
          } else if (notificationId) {
            await db.sql`
              UPDATE team_notifications
              SET is_read = TRUE
              WHERE workspace_id = ${workspaceId}::uuid
                AND id = ${notificationId}::uuid
            `;
          }

          const notifications = await fetchPgNotifications(db, workspaceId);
          return { found: true, authorized: true, notifications };
        },
        (store) => {
          const workspace = store.workspaces.find((w) => w.slug === workspaceSlug);
          if (!workspace) {
            return { found: false, authorized: true, notifications: [] };
          }
          const stored = store.roomPasscodes?.[workspace.id] ?? null;
          if (!verifyRoomPasscodeHash(stored, roomPasscodeHeader)) {
            return { found: true, authorized: false, notifications: [] };
          }

          for (const item of store.teamNotifications) {
            if (item.workspace_id !== workspace.id) {
              continue;
            }
            if (markAllRead || item.id === notificationId) {
              item.is_read = true;
            }
          }

          return {
            found: true,
            authorized: true,
            notifications: fetchFallbackNotifications(store, workspace.id),
          };
        },
        customStore
      );

      if (!data.found) {
        return errorResponse(404, {
          error: `Workspace "${workspaceSlug}" was not found.`,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }
      if (!data.authorized) {
        recordPinFailure(patchRateKey);
        return errorResponse(403, {
          error: 'This Team Room is protected. Enter the correct Room Passcode.',
          code: 'ROOM_PASSCODE_REQUIRED',
        });
      }
      clearPinFailures(patchRateKey);

      return Response.json(
        { dbStatus, notifications: data.notifications },
        { status: 200 }
      );
    }

    return errorResponse(405, {
      error: 'Method Not Allowed',
      code: 'METHOD_NOT_ALLOWED',
    });
  };
}

export default createEodWrapupHandler();

export const config: Config = {
  path: '/api/eod-wrapup',
  method: ['GET', 'POST', 'PATCH'],
};

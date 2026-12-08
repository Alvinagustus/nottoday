import type { Config, Context } from '@netlify/functions';
import { parseOptionalIsoDate } from '../../src/shared/date-utils';
import type { ApiErrorResponse, TeamActionType } from '../../src/shared/types';
import {
  isLeaderRole,
  MissingSigningSecretError,
  verifyMemberSessionToken,
} from '../lib/security';
import {
  createWorkspaceRepo,
  type WorkspaceRepo,
} from '../lib/workspace-repo';

export interface TeamActionsDeps {
  repo?: WorkspaceRepo;
  workspaceRepo?: WorkspaceRepo;
}

const ACTIONS = new Set<TeamActionType>([
  'ASSIGN',
  'REVISION',
  'FLAG_BUG',
  'NUDGE',
  'SHARE_IDEA',
]);

function errorResponse(status: number, body: ApiErrorResponse): Response {
  return Response.json(body, { status });
}

function str(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const t = value.trim();
  return t ? t.slice(0, max) : undefined;
}

export function createTeamActionsHandler(deps?: TeamActionsDeps) {
  const repo = deps?.repo ?? deps?.workspaceRepo ?? createWorkspaceRepo();

  return async (req: Request, _context?: Context): Promise<Response> => {
    if (req.method !== 'POST') {
      return errorResponse(405, { error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' });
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
    const body = raw as Record<string, unknown>;

    const workspaceSlug = str(body.workspaceSlug, 80)?.toLowerCase();
    const actorName = str(body.actorName, 80);
    const actorRole = str(body.actorRole, 80);
    const targetName = str(body.targetName, 80);
    if (!workspaceSlug) return errorResponse(400, { error: 'workspaceSlug is required.', code: 'INVALID_INPUT' });
    if (!actorName) return errorResponse(400, { error: 'actorName is required.', code: 'INVALID_INPUT' });
    if (!actorRole) return errorResponse(400, { error: 'actorRole is required.', code: 'INVALID_INPUT' });
    if (typeof body.action !== 'string' || !ACTIONS.has(body.action as TeamActionType)) {
      return errorResponse(400, {
        error: 'action must be ASSIGN, REVISION, FLAG_BUG, NUDGE, or SHARE_IDEA.',
        code: 'INVALID_INPUT',
      });
    }
    const action = body.action as TeamActionType;
    if (!targetName && action !== 'NUDGE') {
      return errorResponse(400, { error: 'targetName is required.', code: 'INVALID_INPUT' });
    }
    if ((action === 'ASSIGN' || action === 'SHARE_IDEA') && !str(body.taskTitle, 240)) {
      return errorResponse(400, {
        error: `taskTitle is required for ${action}.`,
        code: 'INVALID_INPUT',
      });
    }

    let slotOrder: number | undefined;
    if (body.slotOrder !== undefined && body.slotOrder !== null) {
      const n = Number(body.slotOrder);
      if (!Number.isInteger(n) || n < 1 || n > 4) {
        return errorResponse(400, { error: 'slotOrder must be 1, 2, 3, or 4.', code: 'INVALID_INPUT' });
      }
      slotOrder = n;
    }

    const manifestDateRes = parseOptionalIsoDate(body.manifestDate, 'manifestDate');
    if (!manifestDateRes.ok) {
      return errorResponse(400, { error: manifestDateRes.error, code: 'INVALID_INPUT' });
    }
    const manifestDate = manifestDateRes.value;

    // Mandatory server-side member identity & role authorization (never trust body identity)
    const rawMemberToken = req.headers.get('x-member-token');
    if (!rawMemberToken?.trim()) {
      return errorResponse(401, {
        error: 'A valid member session token (x-member-token) is required for team actions.',
        code: 'MEMBER_TOKEN_REQUIRED',
      });
    }
    let claims: ReturnType<typeof verifyMemberSessionToken>;
    try {
      claims = verifyMemberSessionToken(rawMemberToken);
    } catch (err) {
      if (err instanceof MissingSigningSecretError) {
        return errorResponse(503, { error: err.message, code: err.code });
      }
      throw err;
    }
    if (!claims || claims.slug !== workspaceSlug) {
      return errorResponse(403, {
        error: 'Invalid or expired member session token for this Team Room.',
        code: 'INVALID_MEMBER_TOKEN',
      });
    }
    const effectiveActorName = claims.memberName;
    const effectiveActorRole = claims.memberRole;

    if ((action === 'ASSIGN' || action === 'REVISION') && !isLeaderRole(effectiveActorRole)) {
      return errorResponse(403, {
        error: `Only a Team Leader can perform ${action}.`,
        code: 'LEADER_ROLE_REQUIRED',
      });
    }

    if (typeof repo.verifyWorkspacePasscode === 'function') {
      const auth = await repo.verifyWorkspacePasscode(
        workspaceSlug,
        req.headers.get('x-room-passcode')
      );
      if (auth.found && !auth.authorized) {
        return errorResponse(403, {
          error: 'This Team Room is protected. Enter the correct Room Passcode.',
          code: 'ROOM_PASSCODE_REQUIRED',
        });
      }
    }

    if (typeof repo.applyTeamAction !== 'function') {
      return errorResponse(501, { error: 'Team actions are not supported.', code: 'NOT_IMPLEMENTED' });
    }

    const result = await repo.applyTeamAction({
      workspaceSlug,
      actorName: effectiveActorName,
      actorRole: effectiveActorRole,
      action,
      targetName: targetName ?? 'ALL_TEAM',
      targetRole: str(body.targetRole, 80),
      taskTitle: str(body.taskTitle, 240),
      slotOrder,
      note: str(body.note, 300),
      manifestDate,
    });

    if (!result.found) {
      return errorResponse(404, {
        error: `Workspace "${workspaceSlug}" was not found.`,
        code: 'WORKSPACE_NOT_FOUND',
      });
    }

    return Response.json(
      {
        ok: true,
        dbStatus: result.dbStatus,
        manifests: result.manifests,
        notifications: result.notifications,
      },
      { status: 200 }
    );
  };
}

export default createTeamActionsHandler();

export const config: Config = {
  path: '/api/team-actions',
  method: 'POST',
};
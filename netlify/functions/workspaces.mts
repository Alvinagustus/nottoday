import type { Config, Context } from '@netlify/functions';
import { isValidIsoDate, parseOptionalIsoDate } from '../../src/shared/date-utils';
import { DEFAULT_WORKSPACE_SLUG } from '../../src/shared/simulator-engine';
import type { ApiErrorResponse } from '../../src/shared/types';
import {
  clearPinFailures,
  getClientRateKey,
  isLeaderRole,
  isPinRateLimited,
  MissingSigningSecretError,
  recordPinFailure,
  signMemberSessionToken,
  verifyMemberSessionToken,
} from '../lib/security';
import {
  createWorkspaceRepo,
  WorkspaceConflictError,
  WorkspaceNotFoundError,
  WorkspacePasscodeError,
  type WorkspaceRepo,
} from '../lib/workspace-repo';

const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;

export interface WorkspacesDeps {
  repo?: WorkspaceRepo;
  workspaceRepo?: WorkspaceRepo;
}

function errorResponse(status: number, body: ApiErrorResponse): Response {
  return Response.json(body, { status });
}

function deriveTitleFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .slice(0, 120);
}

export function createWorkspacesHandler(deps?: WorkspacesDeps) {
  const repo = deps?.repo ?? deps?.workspaceRepo ?? createWorkspaceRepo();

  return async (req: Request, _context?: Context): Promise<Response> => {
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const rawSlug = url.searchParams.get('slug');
      const slug =
        rawSlug && rawSlug.trim().length > 0
          ? rawSlug.trim().toLowerCase()
          : DEFAULT_WORKSPACE_SLUG;

      const rawToday = url.searchParams.get('today');
      let today: string | undefined;
      if (rawToday !== null && rawToday.trim().length > 0) {
        const trimmedToday = rawToday.trim();
        if (!isValidIsoDate(trimmedToday)) {
          return errorResponse(400, {
            error: 'today must be a valid YYYY-MM-DD date string.',
            code: 'INVALID_INPUT',
          });
        }
        today = trimmedToday;
      }

      if (typeof repo.verifyWorkspacePasscode === 'function') {
        const rateKey = getClientRateKey(req, slug);
        if (isPinRateLimited(rateKey)) {
          return errorResponse(429, {
            error: 'Too many incorrect Room Passcode attempts. Please wait a few minutes.',
            code: 'RATE_LIMITED',
          });
        }
        const auth = await repo.verifyWorkspacePasscode(
          slug,
          req.headers.get('x-room-passcode')
        );
        if (auth.found && !auth.authorized) {
          recordPinFailure(rateKey);
          return errorResponse(403, {
            error: 'This Team Room is protected. Enter the correct Room Passcode.',
            code: 'ROOM_PASSCODE_REQUIRED',
          });
        }
        clearPinFailures(rateKey);
      }

      const { dbStatus, workspace, iceboxItems, manifests, tomorrowManifests } =
        await repo.getWorkspaceBundle(slug, today);

      if (!workspace) {
        return errorResponse(404, {
          error: `Workspace "${slug}" was not found.`,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }

      return Response.json(
        {
          dbStatus,
          workspace,
          iceboxItems,
          manifests,
          tomorrowManifests,
        },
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
      const mode = body.mode;
      if (mode !== 'create' && mode !== 'join') {
        return errorResponse(400, {
          error: 'mode must be either "create" or "join".',
          code: 'INVALID_INPUT',
        });
      }

      if (typeof body.slug !== 'string') {
        return errorResponse(400, {
          error: 'slug must be a string.',
          code: 'INVALID_INPUT',
        });
      }
      const slug = body.slug.trim().toLowerCase();
      if (!SLUG_REGEX.test(slug)) {
        return errorResponse(400, {
          error:
            'slug must be 3-32 characters of lowercase letters, numbers, and hyphens.',
          code: 'INVALID_INPUT',
        });
      }

      if (typeof body.memberName !== 'string') {
        return errorResponse(400, {
          error: 'memberName must be a string.',
          code: 'INVALID_INPUT',
        });
      }
      const memberName = body.memberName.trim();
      if (memberName.length < 1 || memberName.length > 80) {
        return errorResponse(400, {
          error: 'memberName must be between 1 and 80 characters.',
          code: 'INVALID_INPUT',
        });
      }

      let memberRole = 'BUILDER';
      if (body.memberRole !== undefined) {
        if (typeof body.memberRole !== 'string') {
          return errorResponse(400, {
            error: 'memberRole must be a string.',
            code: 'INVALID_INPUT',
          });
        }
        const trimmedRole = body.memberRole.trim();
        if (trimmedRole.length > 40) {
          return errorResponse(400, {
            error: 'memberRole must be at most 40 characters.',
            code: 'INVALID_INPUT',
          });
        }
        if (trimmedRole.length > 0) {
          memberRole = trimmedRole;
        }
      }

      let roomPasscode: string | null = null;
      if (body.roomPasscode !== undefined && body.roomPasscode !== null) {
        if (typeof body.roomPasscode !== 'string') {
          return errorResponse(400, {
            error: 'roomPasscode must be a string.',
            code: 'INVALID_INPUT',
          });
        }
        const trimmedPass = body.roomPasscode.trim();
        if (trimmedPass.length > 64) {
          return errorResponse(400, {
            error: 'roomPasscode must be at most 64 characters.',
            code: 'INVALID_INPUT',
          });
        }
        roomPasscode = trimmedPass || null;
      }

      const manifestDateRes = parseOptionalIsoDate(body.manifestDate, 'manifestDate');
      if (!manifestDateRes.ok) {
        return errorResponse(400, {
          error: manifestDateRes.error,
          code: 'INVALID_INPUT',
        });
      }
      const manifestDate = manifestDateRes.value;

      if (mode === 'create') {
        let name = deriveTitleFromSlug(slug);
        if (body.name !== undefined) {
          if (typeof body.name !== 'string') {
            return errorResponse(400, {
              error: 'name must be a string.',
              code: 'INVALID_INPUT',
            });
          }
          const trimmedName = body.name.trim();
          if (trimmedName.length > 120) {
            return errorResponse(400, {
              error: 'name must be at most 120 characters.',
              code: 'INVALID_INPUT',
            });
          }
          if (trimmedName.length > 0) {
            name = trimmedName;
          }
        }

        let weeklyNorthStar = 'Define your Weekly Goal';
        if (body.weeklyNorthStar !== undefined) {
          if (typeof body.weeklyNorthStar !== 'string') {
            return errorResponse(400, {
              error: 'weeklyNorthStar must be a string.',
              code: 'INVALID_INPUT',
            });
          }
          const trimmedNorthStar = body.weeklyNorthStar.trim();
          if (trimmedNorthStar.length > 280) {
            return errorResponse(400, {
              error: 'weeklyNorthStar must be at most 280 characters.',
              code: 'INVALID_INPUT',
            });
          }
          if (trimmedNorthStar.length > 0) {
            weeklyNorthStar = trimmedNorthStar;
          }
        }

        const creatorRole = isLeaderRole(memberRole) ? memberRole : 'TEAM LEADER';

        try {
          const result = await repo.createWorkspace({
            slug,
            name,
            weeklyNorthStar,
            memberName,
            memberRole: creatorRole,
            roomPasscode,
            manifestDate,
          });
          const memberToken = signMemberSessionToken({
            slug,
            memberName: result.currentMemberManifest.member_name,
            memberRole: creatorRole,
          });
          return Response.json({ ...result, memberToken }, { status: 201 });
        } catch (err) {
          if (err instanceof WorkspaceConflictError) {
            return errorResponse(409, {
              error: `Workspace slug "${slug}" is already taken.`,
              code: 'SLUG_EXISTS',
            });
          }
          if (err instanceof MissingSigningSecretError) {
            return errorResponse(503, {
              error: err.message,
              code: err.code,
            });
          }
          throw err;
        }
      }

      let existingSelfName: string | null = null;
      let existingSelfRole: string | null = null;
      const rawJoinToken = req.headers.get('x-member-token');
      if (rawJoinToken?.trim()) {
        try {
          const existingClaims = verifyMemberSessionToken(rawJoinToken);
          if (
            existingClaims &&
            existingClaims.slug === slug &&
            existingClaims.memberName.toLowerCase() === memberName.toLowerCase()
          ) {
            existingSelfName = existingClaims.memberName;
            existingSelfRole = existingClaims.memberRole;
          }
        } catch (err) {
          if (err instanceof MissingSigningSecretError) {
            return errorResponse(503, { error: err.message, code: err.code });
          }
          throw err;
        }
      }

      if (isLeaderRole(memberRole) && !isLeaderRole(existingSelfRole)) {
        return errorResponse(403, {
          error:
            'Only the room creator can hold the TEAM LEADER role. Join as a specialist or Member.',
          code: 'LEADER_ROLE_RESERVED',
        });
      }

      const effectiveJoinRole = isLeaderRole(existingSelfRole)
        ? existingSelfRole!
        : memberRole;

      const joinRateKey = getClientRateKey(req, slug);
      if (isPinRateLimited(joinRateKey)) {
        return errorResponse(429, {
          error: 'Too many incorrect Room Passcode attempts. Please wait a few minutes.',
          code: 'RATE_LIMITED',
        });
      }

      try {
        const result = await repo.joinWorkspace({
          slug,
          memberName,
          memberRole: effectiveJoinRole,
          roomPasscode,
          manifestDate,
          verifiedSelfName: existingSelfName,
        });
        clearPinFailures(joinRateKey);
        const memberToken = signMemberSessionToken({
          slug,
          memberName: result.currentMemberManifest.member_name,
          memberRole: effectiveJoinRole,
        });
        return Response.json({ ...result, memberToken }, { status: 200 });
      } catch (err) {
        if (err instanceof WorkspaceNotFoundError) {
          return errorResponse(404, {
            error: `Workspace "${slug}" was not found.`,
            code: 'WORKSPACE_NOT_FOUND',
          });
        }
        if (err instanceof WorkspacePasscodeError) {
          recordPinFailure(joinRateKey);
          return errorResponse(403, {
            error: err.message,
            code: 'ROOM_PASSCODE_REQUIRED',
          });
        }
        if (err instanceof MissingSigningSecretError) {
          return errorResponse(503, {
            error: err.message,
            code: err.code,
          });
        }
        throw err;
      }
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
      if (typeof body.slug !== 'string' || body.slug.trim().length === 0) {
        return errorResponse(400, {
          error: 'slug is required.',
          code: 'INVALID_INPUT',
        });
      }
      const slug = body.slug.trim().toLowerCase();

      if (typeof body.weeklyNorthStar !== 'string') {
        return errorResponse(400, {
          error: 'weeklyNorthStar must be a string.',
          code: 'INVALID_INPUT',
        });
      }
      const weeklyNorthStar = body.weeklyNorthStar.trim();
      if (weeklyNorthStar.length < 1 || weeklyNorthStar.length > 280) {
        return errorResponse(400, {
          error: 'weeklyNorthStar must be between 1 and 280 characters.',
          code: 'INVALID_INPUT',
        });
      }

      if (typeof repo.verifyWorkspacePasscode === 'function') {
        const rateKey = getClientRateKey(req, slug);
        if (isPinRateLimited(rateKey)) {
          return errorResponse(429, {
            error: 'Too many incorrect Room Passcode attempts. Please wait a few minutes.',
            code: 'RATE_LIMITED',
          });
        }
        const auth = await repo.verifyWorkspacePasscode(
          slug,
          req.headers.get('x-room-passcode')
        );
        if (auth.found && !auth.authorized) {
          recordPinFailure(rateKey);
          return errorResponse(403, {
            error: 'This Team Room is protected. Enter the correct Room Passcode.',
            code: 'ROOM_PASSCODE_REQUIRED',
          });
        }
        clearPinFailures(rateKey);
      }

      const rawPatchToken = req.headers.get('x-member-token');
      if (!rawPatchToken?.trim()) {
        return errorResponse(401, {
          error: 'A valid member session token (x-member-token) is required to update the Weekly Goal.',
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
      if (!patchClaims || patchClaims.slug !== slug) {
        return errorResponse(403, {
          error: 'Invalid or expired member session token for this Team Room.',
          code: 'INVALID_MEMBER_TOKEN',
        });
      }
      if (!isLeaderRole(patchClaims.memberRole)) {
        return errorResponse(403, {
          error: 'Only the Team Leader can update the room Weekly Goal.',
          code: 'LEADER_ROLE_REQUIRED',
        });
      }

      const { dbStatus, workspace } = await repo.updateNorthStar(
        slug,
        weeklyNorthStar
      );

      if (!workspace) {
        return errorResponse(404, {
          error: `Workspace "${slug}" was not found.`,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }

      return Response.json({ dbStatus, workspace }, { status: 200 });
    }

    return errorResponse(405, {
      error: 'Method Not Allowed',
      code: 'METHOD_NOT_ALLOWED',
    });
  };
}

export default createWorkspacesHandler();

export const config: Config = {
  path: '/api/workspaces',
  method: ['GET', 'POST', 'PATCH'],
};

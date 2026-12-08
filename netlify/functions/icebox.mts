import type { Config, Context } from '@netlify/functions';
import type { ApiErrorResponse } from '../../src/shared/types';
import {
  enforceRoomPasscodeRateLimit,
  MissingSigningSecretError,
  verifyMemberSessionToken,
} from '../lib/security';
import {
  createWorkspaceRepo,
  WorkspaceNotFoundError,
  type WorkspaceRepo,
} from '../lib/workspace-repo';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IceboxDeps {
  repo?: WorkspaceRepo;
  workspaceRepo?: WorkspaceRepo;
}

function errorResponse(status: number, body: ApiErrorResponse): Response {
  return Response.json(body, { status });
}

export function createIceboxHandler(deps?: IceboxDeps) {
  const repo = deps?.repo ?? deps?.workspaceRepo ?? createWorkspaceRepo();

  return async (req: Request, _context?: Context): Promise<Response> => {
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

      if (typeof body.title !== 'string') {
        return errorResponse(400, {
          error: 'title must be a string.',
          code: 'INVALID_INPUT',
        });
      }
      const title = body.title.trim();
      if (title.length < 1 || title.length > 240) {
        return errorResponse(400, {
          error: 'title must be between 1 and 240 characters.',
          code: 'INVALID_INPUT',
        });
      }

      if (
        body.bounceCategory !== 'SCOPE_CREEP' &&
        body.bounceCategory !== 'BUSYWORK'
      ) {
        return errorResponse(400, {
          error: 'bounceCategory must be SCOPE_CREEP or BUSYWORK.',
          code: 'INVALID_INPUT',
        });
      }

      let alignmentScore = 20;
      if (body.alignmentScore !== undefined) {
        const parsedScore = Number(body.alignmentScore);
        if (!Number.isFinite(parsedScore)) {
          return errorResponse(400, {
            error: 'alignmentScore must be a valid number.',
            code: 'INVALID_INPUT',
          });
        }
        alignmentScore = Math.max(0, Math.min(100, Math.round(parsedScore)));
      }

      let diagnosis: string | null = null;
      if (body.diagnosis !== undefined && body.diagnosis !== null) {
        if (typeof body.diagnosis !== 'string') {
          return errorResponse(400, {
            error: 'diagnosis must be a string or null.',
            code: 'INVALID_INPUT',
          });
        }
        const trimmedDiagnosis = body.diagnosis.trim();
        diagnosis = trimmedDiagnosis.length > 0 ? trimmedDiagnosis : null;
      }

      let parkedLabel = 'TODAY';
      if (body.parkedLabel !== undefined) {
        if (typeof body.parkedLabel !== 'string') {
          return errorResponse(400, {
            error: 'parkedLabel must be a string.',
            code: 'INVALID_INPUT',
          });
        }
        const trimmedLabel = body.parkedLabel.trim();
        if (trimmedLabel.length > 0) {
          parkedLabel = trimmedLabel.slice(0, 40);
        }
      }

      if (typeof repo.verifyWorkspacePasscode === 'function') {
        const denied = await enforceRoomPasscodeRateLimit(req, workspaceSlug, (pin) =>
          repo.verifyWorkspacePasscode!(workspaceSlug, pin)
        );
        if (denied) return denied;
      }

      const rawMemberToken = req.headers.get('x-member-token');
      if (!rawMemberToken?.trim()) {
        return errorResponse(401, {
          error: 'A valid member session token (x-member-token) is required to park items.',
          code: 'MEMBER_TOKEN_REQUIRED',
        });
      }
      let postClaims: ReturnType<typeof verifyMemberSessionToken>;
      try {
        postClaims = verifyMemberSessionToken(rawMemberToken);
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

      try {
        const { dbStatus, item } = await repo.addIceboxItem({
          workspaceSlug,
          title,
          bounceCategory: body.bounceCategory,
          alignmentScore,
          diagnosis,
          parkedLabel,
        });
        return Response.json({ dbStatus, item }, { status: 201 });
      } catch (err) {
        if (err instanceof WorkspaceNotFoundError) {
          return errorResponse(404, {
            error: `Workspace "${workspaceSlug}" was not found.`,
            code: 'WORKSPACE_NOT_FOUND',
          });
        }
        throw err;
      }
    }

    if (req.method === 'DELETE') {
      const url = new URL(req.url, 'http://localhost');
      const id = url.searchParams.get('id')?.trim();
      const rawSlug = url.searchParams.get('workspaceSlug')?.trim();
      const workspaceSlug = rawSlug ? rawSlug.toLowerCase() : undefined;

      if (!id || !UUID_REGEX.test(id)) {
        return errorResponse(400, {
          error: 'Query parameter "id" must be a valid UUID.',
          code: 'INVALID_INPUT',
        });
      }

      if (!workspaceSlug) {
        return errorResponse(400, {
          error: 'Query parameter "workspaceSlug" is required.',
          code: 'INVALID_INPUT',
        });
      }

      if (typeof repo.verifyWorkspacePasscode === 'function') {
        const denied = await enforceRoomPasscodeRateLimit(req, workspaceSlug, (pin) =>
          repo.verifyWorkspacePasscode!(workspaceSlug, pin)
        );
        if (denied) return denied;
      }

      const rawDeleteToken = req.headers.get('x-member-token');
      if (!rawDeleteToken?.trim()) {
        return errorResponse(401, {
          error: 'A valid member session token (x-member-token) is required to delete Icebox items.',
          code: 'MEMBER_TOKEN_REQUIRED',
        });
      }
      let deleteClaims: ReturnType<typeof verifyMemberSessionToken>;
      try {
        deleteClaims = verifyMemberSessionToken(rawDeleteToken);
      } catch (err) {
        if (err instanceof MissingSigningSecretError) {
          return errorResponse(503, { error: err.message, code: err.code });
        }
        throw err;
      }
      if (!deleteClaims || deleteClaims.slug !== workspaceSlug) {
        return errorResponse(403, {
          error: 'Invalid or expired member session token for this Team Room.',
          code: 'INVALID_MEMBER_TOKEN',
        });
      }

      const { dbStatus, deletedId } = await repo.deleteIceboxItem(
        id,
        workspaceSlug
      );

      if (!deletedId) {
        return errorResponse(404, {
          error: `Icebox item "${id}" was not found.`,
          code: 'NOT_FOUND',
        });
      }

      return Response.json({ dbStatus, deletedId }, { status: 200 });
    }

    return errorResponse(405, {
      error: 'Method Not Allowed',
      code: 'METHOD_NOT_ALLOWED',
    });
  };
}

export default createIceboxHandler();

export const config: Config = {
  path: '/api/icebox',
  method: ['POST', 'DELETE'],
};

import type { Config, Context } from '@netlify/functions';
import { parseOptionalIsoDate } from '../../src/shared/date-utils';
import type { ApiErrorResponse, BounceCategory } from '../../src/shared/types';
import {
  MissingSigningSecretError,
  verifyMemberSessionToken,
} from '../lib/security';
import {
  createWorkspaceRepo,
  WorkspaceNotFoundError,
  type WorkspaceRepo,
} from '../lib/workspace-repo';

export interface ManifestsDeps {
  repo?: WorkspaceRepo;
  workspaceRepo?: WorkspaceRepo;
}

function errorResponse(status: number, body: ApiErrorResponse): Response {
  return Response.json(body, { status });
}

function clampScore(value: unknown, fallback = 85): number | null {
  if (value === undefined) {
    return fallback;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(num)));
}

function parseOptionalProofUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'proofUrl must be a string.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'proofUrl must be at most 500 characters.' };
  }
  if (!/^https?:\/\/\S+$/i.test(trimmed)) {
    return { ok: false, error: 'proofUrl must start with http:// or https://.' };
  }
  return { ok: true, value: trimmed };
}

function parseOptionalProofNote(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'proofNote must be a string.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > 240) {
    return { ok: false, error: 'proofNote must be at most 240 characters.' };
  }
  return { ok: true, value: trimmed };
}

function parseOptionalManifestDate(
  raw: unknown
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  return parseOptionalIsoDate(raw, 'manifestDate');
}

export function createManifestsHandler(deps?: ManifestsDeps) {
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

      if (typeof body.memberName !== 'string') {
        return errorResponse(400, {
          error: 'memberName is required.',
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

      if (body.memberRole !== undefined) {
        if (typeof body.memberRole !== 'string') {
          return errorResponse(400, {
            error: 'memberRole must be a string.',
            code: 'INVALID_INPUT',
          });
        }
        if (body.memberRole.trim().length > 40) {
          return errorResponse(400, {
            error: 'memberRole must be at most 40 characters.',
            code: 'INVALID_INPUT',
          });
        }
      }

      if (typeof body.isSealed !== 'boolean') {
        return errorResponse(400, {
          error: 'isSealed must be a boolean.',
          code: 'INVALID_INPUT',
        });
      }
      const isSealed = body.isSealed;

      let bouncedCount = 0;
      if (body.bouncedCount !== undefined) {
        const parsedBounced = Number(body.bouncedCount);
        if (!Number.isFinite(parsedBounced) || parsedBounced < 0) {
          return errorResponse(400, {
            error: 'bouncedCount must be a non-negative integer.',
            code: 'INVALID_INPUT',
          });
        }
        bouncedCount = Math.trunc(parsedBounced);
      }

      const manifestDateRes = parseOptionalManifestDate(body.manifestDate);
      if (!manifestDateRes.ok) {
        return errorResponse(400, {
          error: manifestDateRes.error,
          code: 'INVALID_INPUT',
        });
      }
      const clientTodayRes = parseOptionalIsoDate(body.clientToday, 'clientToday');
      if (!clientTodayRes.ok) {
        return errorResponse(400, {
          error: clientTodayRes.error,
          code: 'INVALID_INPUT',
        });
      }
      const manifestDate = manifestDateRes.value;
      const today = clientTodayRes.value ?? new Date().toISOString().slice(0, 10);
      const isFutureDate = Boolean(manifestDate && manifestDate > today);

      if (!Array.isArray(body.slots)) {
        return errorResponse(400, {
          error: 'slots must be an array.',
          code: 'INVALID_INPUT',
        });
      }
      if (body.slots.length > 4) {
        return errorResponse(400, {
          error:
            'A daily manifest can hold at most 3 core slots (plus 1 earned Overtime Bounty slot).',
          code: 'MAX_SLOTS_EXCEEDED',
        });
      }
      if (isSealed && body.slots.length < 1) {
        return errorResponse(400, {
          error: 'Cannot seal an empty manifest; arm at least 1 task slot.',
          code: 'EMPTY_SEAL_REJECTED',
        });
      }

      const slots: Array<{
        title: string;
        alignmentScore: number;
        completed: boolean;
        proofUrl?: string | null;
        proofNote?: string | null;
        completedAt?: string | null;
      }> = [];

      for (let i = 0; i < body.slots.length; i += 1) {
        const rawSlot = body.slots[i];
        if (!rawSlot || typeof rawSlot !== 'object' || Array.isArray(rawSlot)) {
          return errorResponse(400, {
            error: `slots[${i}] must be an object.`,
            code: 'INVALID_INPUT',
          });
        }
        const slot = rawSlot as Record<string, unknown>;
        if (typeof slot.title !== 'string') {
          return errorResponse(400, {
            error: `slots[${i}].title must be a string.`,
            code: 'INVALID_INPUT',
          });
        }
        const title = slot.title.trim();
        if (title.length < 1 || title.length > 240) {
          return errorResponse(400, {
            error: `slots[${i}].title must be between 1 and 240 characters.`,
            code: 'INVALID_INPUT',
          });
        }
        const score = clampScore(slot.alignmentScore, 85);
        if (score === null) {
          return errorResponse(400, {
            error: `slots[${i}].alignmentScore must be a valid number.`,
            code: 'INVALID_INPUT',
          });
        }
        const completed =
          slot.completed === undefined ? false : Boolean(slot.completed);
        const proofUrlRes = parseOptionalProofUrl(slot.proofUrl);
        if (!proofUrlRes.ok) {
          return errorResponse(400, {
            error: `slots[${i}].${proofUrlRes.error}`,
            code: 'INVALID_INPUT',
          });
        }
        const proofNoteRes = parseOptionalProofNote(slot.proofNote);
        if (!proofNoteRes.ok) {
          return errorResponse(400, {
            error: `slots[${i}].${proofNoteRes.error}`,
            code: 'INVALID_INPUT',
          });
        }

        slots.push({
          title,
          alignmentScore: score,
          completed,
          proofUrl: proofUrlRes.value,
          proofNote: proofNoteRes.value,
          completedAt:
            typeof slot.completedAt === 'string' ? slot.completedAt : null,
        });
      }

      if (slots.length === 4) {
        const coreComplete =
          slots[0].completed === true &&
          slots[1].completed === true &&
          slots[2].completed === true;
        const bonusAligned = slots[3].alignmentScore >= 85;
        if (!isSealed || isFutureDate || !coreComplete || !bonusAligned) {
          return errorResponse(400, {
            error:
              "A 4th Overtime Bounty slot requires today's sealed manifest with all 3 core slots completed and an alignment score of at least 85.",
            code: 'MAX_SLOTS_EXCEEDED',
          });
        }
      }

      let focusScore: number;
      if (body.focusScore !== undefined) {
        const clampedFocus = clampScore(body.focusScore, 0);
        if (clampedFocus === null) {
          return errorResponse(400, {
            error: 'focusScore must be a valid number.',
            code: 'INVALID_INPUT',
          });
        }
        focusScore = clampedFocus;
      } else if (slots.length > 0) {
        const sum = slots.reduce((acc, s) => acc + s.alignmentScore, 0);
        focusScore = Math.round(sum / slots.length);
      } else {
        focusScore = 0;
      }

      let unselectedItems:
        | Array<{
            title: string;
            bounceCategory: BounceCategory;
            alignmentScore: number;
            diagnosis?: string;
            parkedLabel?: string;
          }>
        | undefined;

      if (body.unselectedItems !== undefined) {
        if (!Array.isArray(body.unselectedItems)) {
          return errorResponse(400, {
            error: 'unselectedItems must be an array.',
            code: 'INVALID_INPUT',
          });
        }
        unselectedItems = [];
        for (let i = 0; i < body.unselectedItems.length; i += 1) {
          const rawItem = body.unselectedItems[i];
          if (
            !rawItem ||
            typeof rawItem !== 'object' ||
            Array.isArray(rawItem)
          ) {
            return errorResponse(400, {
              error: `unselectedItems[${i}] must be an object.`,
              code: 'INVALID_INPUT',
            });
          }
          const item = rawItem as Record<string, unknown>;
          if (typeof item.title !== 'string' || item.title.trim().length < 1) {
            return errorResponse(400, {
              error: `unselectedItems[${i}].title must be a non-empty string.`,
              code: 'INVALID_INPUT',
            });
          }
          if (
            item.bounceCategory !== 'SCOPE_CREEP' &&
            item.bounceCategory !== 'BUSYWORK'
          ) {
            return errorResponse(400, {
              error: `unselectedItems[${i}].bounceCategory must be SCOPE_CREEP or BUSYWORK.`,
              code: 'INVALID_INPUT',
            });
          }
          const alignmentScore = clampScore(item.alignmentScore, 20);
          if (alignmentScore === null) {
            return errorResponse(400, {
              error: `unselectedItems[${i}].alignmentScore must be a valid number.`,
              code: 'INVALID_INPUT',
            });
          }
          const diagnosis =
            typeof item.diagnosis === 'string'
              ? item.diagnosis.trim()
              : undefined;
          const parkedLabel =
            typeof item.parkedLabel === 'string' &&
            item.parkedLabel.trim().length > 0
              ? item.parkedLabel.trim().slice(0, 40)
              : 'TODAY';

          unselectedItems.push({
            title: item.title.trim().slice(0, 240),
            bounceCategory: item.bounceCategory,
            alignmentScore,
            diagnosis,
            parkedLabel,
          });
        }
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

      const rawMemberToken = req.headers.get('x-member-token');
      if (!rawMemberToken?.trim()) {
        return errorResponse(401, {
          error: 'A valid member session token (x-member-token) is required to edit a manifest.',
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
      if (claims.memberName.toLowerCase() !== memberName.toLowerCase()) {
        return errorResponse(403, {
          error: 'You can only edit your own daily manifest.',
          code: 'FORBIDDEN_MANIFEST_ACCESS',
        });
      }

      try {
        const result = await repo.saveOrSealManifest({
          workspaceSlug,
          memberName: claims.memberName,
          memberRole: claims.memberRole,
          manifestDate,
          isSealed,
          bouncedCount,
          focusScore,
          slots,
          unselectedItems,
        });
        return Response.json(result, { status: 200 });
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

      if (
        typeof body.memberName !== 'string' ||
        body.memberName.trim().length === 0
      ) {
        return errorResponse(400, {
          error: 'memberName is required.',
          code: 'INVALID_INPUT',
        });
      }
      const memberName = body.memberName.trim();

      if (
        body.slotOrder !== 1 &&
        body.slotOrder !== 2 &&
        body.slotOrder !== 3 &&
        body.slotOrder !== 4
      ) {
        return errorResponse(400, {
          error: 'slotOrder must be 1, 2, 3, or 4.',
          code: 'INVALID_INPUT',
        });
      }

      if (typeof body.completed !== 'boolean') {
        return errorResponse(400, {
          error: 'completed must be a boolean.',
          code: 'INVALID_INPUT',
        });
      }

      const proofUrlRes = parseOptionalProofUrl(body.proofUrl);
      if (!proofUrlRes.ok) {
        return errorResponse(400, {
          error: proofUrlRes.error,
          code: 'INVALID_INPUT',
        });
      }
      const proofNoteRes = parseOptionalProofNote(body.proofNote);
      if (!proofNoteRes.ok) {
        return errorResponse(400, {
          error: proofNoteRes.error,
          code: 'INVALID_INPUT',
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

      const patchDateRes = parseOptionalManifestDate(body.manifestDate);
      if (!patchDateRes.ok) {
        return errorResponse(400, {
          error: patchDateRes.error,
          code: 'INVALID_INPUT',
        });
      }

      const rawPatchToken = req.headers.get('x-member-token');
      if (!rawPatchToken?.trim()) {
        return errorResponse(401, {
          error: 'A valid member session token (x-member-token) is required to update a slot.',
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
      if (patchClaims.memberName.toLowerCase() !== memberName.toLowerCase()) {
        return errorResponse(403, {
          error: 'You can only update slots on your own daily manifest.',
          code: 'FORBIDDEN_MANIFEST_ACCESS',
        });
      }

      const { dbStatus, manifest } = await repo.toggleSlotCompletion({
        workspaceSlug,
        memberName: patchClaims.memberName,
        slotOrder: body.slotOrder,
        completed: body.completed,
        proofUrl: proofUrlRes.value,
        proofNote: proofNoteRes.value,
        manifestDate: patchDateRes.value,
      });

      if (!manifest) {
        return errorResponse(404, {
          error: 'Manifest or slot was not found for today.',
          code: 'NOT_FOUND',
        });
      }

      if (body.completed === true && typeof repo.recordHandoffNotifications === 'function') {
        const slot = manifest.slots.find((s) => s.slot_order === body.slotOrder);
        if (slot) {
          try {
            await repo.recordHandoffNotifications({
              workspaceSlug,
              senderName: manifest.member_name,
              senderRole: manifest.member_role,
              taskTitle: slot.task_title,
            });
          } catch (err) {
            console.warn('[nottoday] downstream handoff notification failed', err instanceof Error ? err.message : err);
          }
        }
      }
      return Response.json({ dbStatus, manifest }, { status: 200 });
    }

    return errorResponse(405, {
      error: 'Method Not Allowed',
      code: 'METHOD_NOT_ALLOWED',
    });
  };
}

export default createManifestsHandler();

export const config: Config = {
  path: '/api/manifests',
  method: ['POST', 'PATCH'],
};

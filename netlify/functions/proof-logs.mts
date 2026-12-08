import type { Config, Context } from '@netlify/functions';
import { type AuditRepo, createAuditRepo } from '../lib/audit-repo';
import { MAX_LIVE_RUNS } from './bouncer-audit.mts';

export interface ProofLogsDeps {
  repo?: AuditRepo;
  auditRepo?: AuditRepo;
}

export function createProofLogsHandler(deps?: ProofLogsDeps) {
  const repo = deps?.repo ?? deps?.auditRepo ?? createAuditRepo();

  return async (req: Request, _context?: Context): Promise<Response> => {
    if (req.method !== 'GET') {
      return Response.json(
        { error: 'Method Not Allowed', code: 'METHOD_NOT_ALLOWED' },
        { status: 405 }
      );
    }

    const url = new URL(req.url, 'http://localhost');
    const rawLimit = url.searchParams.get('limit');
    let limit = 10;
    if (rawLimit !== null && rawLimit.trim() !== '') {
      const parsed = Number.parseInt(rawLimit, 10);
      if (Number.isFinite(parsed)) {
        limit = Math.max(1, Math.min(MAX_LIVE_RUNS, parsed));
      }
    }

    const { dbStatus, totalRunsStored, usedAttempts, runs } = await repo.listProofLogs(limit);
    const effectiveUsed = Math.max(totalRunsStored, usedAttempts ?? 0);

    return Response.json(
      {
        dbStatus,
        totalRunsStored,
        maxRuns: MAX_LIVE_RUNS,
        remainingQuota: Math.max(0, MAX_LIVE_RUNS - effectiveUsed),
        runs,
      },
      { status: 200 }
    );
  };
}

export default createProofLogsHandler();

export const config: Config = {
  path: '/api/proof-logs',
  method: 'GET',
};

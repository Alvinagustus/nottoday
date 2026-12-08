import crypto from 'node:crypto';
import type {
  AuditItemResult,
  AuditVerdict,
  DbStatus,
  HydratedAuditRun,
  PersistedAuditItem,
} from '../../src/shared/types';
import { connectDbClient, withDbFallback } from './db';
import type { AuditRunRow, FallbackStore } from './fallback-store';

export interface InsertAuditRunInput {
  sessionLabel: string;
  weeklyNorthStar: string;
  modelUsed: string;
  latencyMs: number;
  audits: AuditItemResult[];
}

export interface AuditRepo {
  countRuns(): Promise<{ dbStatus: DbStatus; count: number }>;
  reserveQuota?(
    scopeKey: string,
    limit: number
  ): Promise<{ dbStatus: DbStatus; allowed: boolean; usedCount: number }>;
  insertAuditRun(
    input: InsertAuditRunInput
  ): Promise<{ dbStatus: DbStatus; run: HydratedAuditRun }>;
  listProofLogs(limit: number): Promise<{
    dbStatus: DbStatus;
    totalRunsStored: number;
    usedAttempts?: number;
    runs: HydratedAuditRun[];
  }>;
}

interface RawAuditRunRow {
  id: string;
  session_label: string;
  weekly_north_star: string;
  model_used: string;
  latency_ms: number | string;
  total_tasks: number | string;
  aligned_count: number | string;
  bounced_count: number | string;
  created_at: Date | string;
}

interface RawAuditItemRow {
  id: string;
  run_id: string;
  task_title: string;
  alignment_score: number | string;
  verdict: AuditVerdict;
  diagnosis: string;
  created_at: Date | string;
}

function toIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function mapRunRow(row: RawAuditRunRow): AuditRunRow {
  return {
    id: String(row.id),
    session_label: String(row.session_label),
    weekly_north_star: String(row.weekly_north_star),
    model_used: String(row.model_used),
    latency_ms: Number(row.latency_ms),
    total_tasks: Number(row.total_tasks),
    aligned_count: Number(row.aligned_count),
    bounced_count: Number(row.bounced_count),
    created_at: toIsoString(row.created_at),
  };
}

function mapItemRow(row: RawAuditItemRow): PersistedAuditItem {
  return {
    id: String(row.id),
    run_id: String(row.run_id),
    task_title: String(row.task_title),
    alignment_score: Number(row.alignment_score),
    verdict: row.verdict,
    diagnosis: String(row.diagnosis),
    created_at: toIsoString(row.created_at),
  };
}

export function createAuditRepo(customStore?: FallbackStore): AuditRepo {
  return {
    async countRuns() {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const rows = await db.sql<{ count: number }>`
            SELECT COUNT(*)::int AS count FROM ai_audit_runs
          `;
          return Number(rows[0]?.count ?? 0);
        },
        (store) => store.aiAuditRuns.length,
        customStore
      );

      return { dbStatus, count: data };
    },

    async reserveQuota(scopeKey: string, limit: number) {
      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const rows = await db.sql<{ used_count: number }>`
            INSERT INTO ai_quota_usage (scope_key, used_count, updated_at)
            VALUES (${scopeKey}, 1, NOW())
            ON CONFLICT (scope_key) DO UPDATE
              SET used_count = ai_quota_usage.used_count + 1,
                  updated_at = NOW()
              WHERE ai_quota_usage.used_count < ${limit}
            RETURNING used_count::int AS used_count
          `;
          if (rows.length > 0) {
            return { allowed: true, usedCount: Number(rows[0].used_count) };
          }
          const cur = await db.sql<{ used_count: number }>`
            SELECT used_count::int AS used_count
            FROM ai_quota_usage
            WHERE scope_key = ${scopeKey}
            LIMIT 1
          `;
          return {
            allowed: false,
            usedCount: Number(cur[0]?.used_count ?? limit),
          };
        },
        (store) => {
          store.aiQuotaUsage = store.aiQuotaUsage ?? {};
          const baseline =
            scopeKey === 'bouncer-audit:global'
              ? Math.max(store.aiQuotaUsage[scopeKey] ?? 0, store.aiAuditRuns.length)
              : store.aiQuotaUsage[scopeKey] ?? 0;
          if (baseline >= limit) {
            store.aiQuotaUsage[scopeKey] = baseline;
            return { allowed: false, usedCount: baseline };
          }
          const next = baseline + 1;
          store.aiQuotaUsage[scopeKey] = next;
          return { allowed: true, usedCount: next };
        },
        customStore
      );

      return { dbStatus, ...data };
    },

    async insertAuditRun(input: InsertAuditRunInput) {
      const totalTasks = input.audits.length;
      const alignedCount = input.audits.filter(
        (item) => item.verdict === 'ALIGNED'
      ).length;
      const bouncedCount = totalTasks - alignedCount;

      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const client = await connectDbClient(db);
          try {
            await client.query('BEGIN');
            const runResult = await client.query<
              RawAuditRunRow & Record<string, unknown>
            >(
              `
                INSERT INTO ai_audit_runs (
                  session_label,
                  weekly_north_star,
                  model_used,
                  latency_ms,
                  total_tasks,
                  aligned_count,
                  bounced_count
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                RETURNING
                  id,
                  session_label,
                  weekly_north_star,
                  model_used,
                  latency_ms,
                  total_tasks,
                  aligned_count,
                  bounced_count,
                  created_at
              `,
              [
                input.sessionLabel,
                input.weeklyNorthStar,
                input.modelUsed,
                input.latencyMs,
                totalTasks,
                alignedCount,
                bouncedCount,
              ]
            );

            const insertedRun = mapRunRow(runResult.rows[0]);
            const items: PersistedAuditItem[] = [];

            for (const item of input.audits) {
              const itemResult = await client.query<
                RawAuditItemRow & Record<string, unknown>
              >(
                `
                  INSERT INTO ai_audit_items (
                    run_id,
                    task_title,
                    alignment_score,
                    verdict,
                    diagnosis
                  )
                  VALUES ($1, $2, $3, $4, $5)
                  RETURNING
                    id,
                    run_id,
                    task_title,
                    alignment_score,
                    verdict,
                    diagnosis,
                    created_at
                `,
                [
                  insertedRun.id,
                  item.title,
                  item.alignment_score,
                  item.verdict,
                  item.diagnosis,
                ]
              );
              items.push(mapItemRow(itemResult.rows[0]));
            }

            await client.query('COMMIT');
            return {
              ...insertedRun,
              items,
            } satisfies HydratedAuditRun;
          } catch (err) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw err;
          } finally {
            client.release();
          }
        },
        (store) => {
          const nowIso = new Date().toISOString();
          const runId = crypto.randomUUID();
          const runRow: AuditRunRow = {
            id: runId,
            session_label: input.sessionLabel,
            weekly_north_star: input.weeklyNorthStar,
            model_used: input.modelUsed,
            latency_ms: input.latencyMs,
            total_tasks: totalTasks,
            aligned_count: alignedCount,
            bounced_count: bouncedCount,
            created_at: nowIso,
          };

          const items: PersistedAuditItem[] = input.audits.map((audit) => ({
            id: crypto.randomUUID(),
            run_id: runId,
            task_title: audit.title,
            alignment_score: audit.alignment_score,
            verdict: audit.verdict,
            diagnosis: audit.diagnosis,
            created_at: nowIso,
          }));

          store.aiAuditRuns.push(runRow);
          store.aiAuditItems.push(...items);

          return {
            ...runRow,
            items: structuredClone(items),
          } satisfies HydratedAuditRun;
        },
        customStore
      );

      return { dbStatus, run: data };
    },

    async listProofLogs(limit: number) {
      const clampedLimit = Math.max(1, Math.min(20, Math.trunc(limit) || 10));

      const { dbStatus, data } = await withDbFallback(
        async (db) => {
          const countRows = await db.sql<{ count: number }>`
            SELECT COUNT(*)::int AS count FROM ai_audit_runs
          `;
          const totalRunsStored = Number(countRows[0]?.count ?? 0);
          const quotaRows = await db.sql<{ used_count: number }>`
            SELECT used_count::int AS used_count
            FROM ai_quota_usage
            WHERE scope_key = 'bouncer-audit:global'
            LIMIT 1
          `;
          const usedAttempts = Math.max(
            totalRunsStored,
            Number(quotaRows[0]?.used_count ?? 0)
          );

          const rawRuns = await db.sql<RawAuditRunRow>`
            SELECT
              id,
              session_label,
              weekly_north_star,
              model_used,
              latency_ms,
              total_tasks,
              aligned_count,
              bounced_count,
              created_at
            FROM ai_audit_runs
            ORDER BY created_at DESC
            LIMIT ${clampedLimit}
          `;

          if (rawRuns.length === 0) {
            return { totalRunsStored, usedAttempts, runs: [] as HydratedAuditRun[] };
          }

          const mappedRuns = rawRuns.map(mapRunRow);
          const runIds = mappedRuns.map((r) => r.id);

          const rawItems = await db.sql<RawAuditItemRow>`
            SELECT
              id,
              run_id,
              task_title,
              alignment_score,
              verdict,
              diagnosis,
              created_at
            FROM ai_audit_items
            WHERE run_id = ANY(${runIds}::uuid[])
            ORDER BY alignment_score DESC, created_at ASC
          `;

          const itemsByRun = new Map<string, PersistedAuditItem[]>();
          for (const rawItem of rawItems) {
            const item = mapItemRow(rawItem);
            const list = itemsByRun.get(item.run_id);
            if (list) {
              list.push(item);
            } else {
              itemsByRun.set(item.run_id, [item]);
            }
          }

          const runs: HydratedAuditRun[] = mappedRuns.map((run) => ({
            ...run,
            items: itemsByRun.get(run.id) ?? [],
          }));

          return { totalRunsStored, usedAttempts, runs };
        },
        (store) => {
          const totalRunsStored = store.aiAuditRuns.length;
          const usedAttempts = Math.max(
            totalRunsStored,
            store.aiQuotaUsage?.['bouncer-audit:global'] ?? 0
          );
          const sortedRuns = [...store.aiAuditRuns]
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .slice(0, clampedLimit);

          const runs: HydratedAuditRun[] = sortedRuns.map((run) => {
            const items = store.aiAuditItems
              .filter((item) => item.run_id === run.id)
              .sort((a, b) => b.alignment_score - a.alignment_score);
            return {
              ...structuredClone(run),
              items: structuredClone(items),
            };
          });

          return { totalRunsStored, usedAttempts, runs };
        },
        customStore
      );

      return {
        dbStatus,
        totalRunsStored: data.totalRunsStored,
        usedAttempts: data.usedAttempts,
        runs: data.runs,
      };
    },
  };
}

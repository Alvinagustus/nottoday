import { getDatabase } from '@netlify/database';
import type { DbStatus } from '../../src/shared/types';
import { getEnv } from './env';
import {
  type FallbackStore,
  getSharedFallbackStore,
  persistSharedFallbackStore,
} from './fallback-store';

export type DatabaseClient = ReturnType<typeof getDatabase>;

export interface PoolQueryClient {
  query<R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: R[]; rowCount?: number | null }>;
  release(err?: unknown): void;
}

let hasLoggedConnectionRefused = false;
let schemaReadyPromise: Promise<void> | null = null;

async function ensureSchema(db: DatabaseClient): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await db.sql`
        DO $$
        BEGIN
          IF to_regclass('public.manifest_slots') IS NOT NULL
             AND NOT EXISTS (
               SELECT 1
               FROM pg_constraint
               WHERE conrelid = 'public.manifest_slots'::regclass
                 AND conname = 'manifest_slots_slot_order_check'
                 AND pg_get_constraintdef(oid) LIKE '%4%'
             )
          THEN
            ALTER TABLE manifest_slots
              DROP CONSTRAINT IF EXISTS manifest_slots_slot_order_check;
            ALTER TABLE manifest_slots
              ADD CONSTRAINT manifest_slots_slot_order_check
              CHECK (slot_order BETWEEN 1 AND 4);
          END IF;
        EXCEPTION
          WHEN duplicate_object THEN NULL;
        END $$;
      `;
      await db.sql`
        CREATE TABLE IF NOT EXISTS team_notifications (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          sender_name VARCHAR(80) NOT NULL,
          recipient_name VARCHAR(80) NOT NULL,
          kind VARCHAR(30) NOT NULL CHECK (kind IN ('EOD_SUMMARY', 'HANDOFF_TAG', 'OVERLAP_ALERT', 'LEADER_NUDGE', 'TASK_AVAILABLE')),
          message TEXT NOT NULL,
          related_task TEXT,
          is_read BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await db.sql`
        DO $$
        BEGIN
          IF to_regclass('public.team_notifications') IS NOT NULL
             AND NOT EXISTS (
               SELECT 1
               FROM pg_constraint
               WHERE conrelid = 'public.team_notifications'::regclass
                 AND conname = 'team_notifications_kind_check'
                 AND pg_get_constraintdef(oid) LIKE '%LEADER_NUDGE%'
             )
          THEN
            ALTER TABLE team_notifications
              DROP CONSTRAINT IF EXISTS team_notifications_kind_check;
            ALTER TABLE team_notifications
              ADD CONSTRAINT team_notifications_kind_check
              CHECK (kind IN ('EOD_SUMMARY', 'HANDOFF_TAG', 'OVERLAP_ALERT', 'LEADER_NUDGE', 'TASK_AVAILABLE'));
          END IF;
        EXCEPTION
          WHEN duplicate_object THEN NULL;
        END $$;
      `;
      await db.sql`
        ALTER TABLE workspaces
          ADD COLUMN IF NOT EXISTS room_passcode VARCHAR(128)
      `;
      await db.sql`
        ALTER TABLE workspaces
          ALTER COLUMN room_passcode TYPE VARCHAR(128)
      `;
      await db.sql`
        CREATE TABLE IF NOT EXISTS workspace_members (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          member_name VARCHAR(80) NOT NULL,
          member_role VARCHAR(40) NOT NULL DEFAULT 'MEMBER',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (workspace_id, member_name)
        )
      `;
      await db.sql`
        CREATE TABLE IF NOT EXISTS ai_quota_usage (
          scope_key VARCHAR(120) PRIMARY KEY,
          used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await db.sql`
        CREATE INDEX IF NOT EXISTS idx_team_notifications_workspace_created
          ON team_notifications (workspace_id, created_at DESC)
      `;
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  await schemaReadyPromise;
}

function resolveLazyDatabase(): DatabaseClient | null {
  const netlifyDbUrl = getEnv('NETLIFY_DB_URL')?.trim();
  if (netlifyDbUrl) {
    return getDatabase();
  }

  const legacyUrl =
    getEnv('NETLIFY_DATABASE_URL')?.trim() ||
    getEnv('NETLIFY_DATABASE_URL_UNPOOLED')?.trim();

  if (legacyUrl) {
    return getDatabase({ connectionString: legacyUrl });
  }

  return null;
}

function isConnectionRefusedError(err: unknown, depth = 0): boolean {
  if (!err || typeof err !== 'object' || depth > 4) {
    return false;
  }

  const record = err as {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
    errors?: unknown;
  };

  if (record.code === 'ECONNREFUSED') {
    return true;
  }

  if (
    typeof record.message === 'string' &&
    record.message.includes('ECONNREFUSED')
  ) {
    return true;
  }

  if (record.cause && isConnectionRefusedError(record.cause, depth + 1)) {
    return true;
  }

  if (
    Array.isArray(record.errors) &&
    record.errors.some((nested) => isConnectionRefusedError(nested, depth + 1))
  ) {
    return true;
  }

  return false;
}

export async function connectDbClient(
  db: DatabaseClient
): Promise<PoolQueryClient> {
  const pool = db.pool as unknown as {
    connect: () => Promise<PoolQueryClient>;
  };
  return pool.connect();
}

export async function withDbFallback<T>(
  pgFn: (db: DatabaseClient) => Promise<T>,
  fallbackFn: (store: FallbackStore) => Promise<T> | T,
  customStore?: FallbackStore
): Promise<{ dbStatus: DbStatus; data: T }> {
  if (customStore) {
    const data = await fallbackFn(customStore);
    return { dbStatus: 'LOCAL_FALLBACK', data };
  }

  const db = resolveLazyDatabase();
  if (!db) {
    if (getEnv('CONTEXT')?.trim() === 'production') {
      throw new Error(
        'NETLIFY_DB_URL is required in production; refusing to fall back to ephemeral /tmp storage.'
      );
    }
    const store = getSharedFallbackStore();
    const data = await fallbackFn(store);
    persistSharedFallbackStore(store);
    return { dbStatus: 'LOCAL_FALLBACK', data };
  }

  try {
    await ensureSchema(db);
    const data = await pgFn(db);
    return { dbStatus: 'CONNECTED', data };
  } catch (err) {
    const isProduction = getEnv('CONTEXT') === 'production';
    if (!isProduction && isConnectionRefusedError(err)) {
      if (!hasLoggedConnectionRefused) {
        hasLoggedConnectionRefused = true;
        console.warn(
          '[nottoday] Postgres connection refused in non-production environment; using LOCAL_FALLBACK store.'
        );
      }
      const store = getSharedFallbackStore();
      const data = await fallbackFn(store);
      persistSharedFallbackStore(store);
      return { dbStatus: 'LOCAL_FALLBACK', data };
    }
    throw err;
  }
}

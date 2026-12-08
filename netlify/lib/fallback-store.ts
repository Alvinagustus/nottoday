import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  DailyManifestRecord,
  HydratedAuditRun,
  IceboxItemRecord,
  PersistedAuditItem,
  TeamNotificationRecord,
  WorkspaceRecord,
} from '../../src/shared/types';
import {
  DEFAULT_NORTH_STAR,
  DEFAULT_WORKSPACE_ID,
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_SLUG,
  INITIAL_ICEBOX_SEED,
  TEAM_MANIFESTS_SEED,
} from '../../src/shared/simulator-engine';

export type AuditRunRow = Omit<HydratedAuditRun, 'items'>;

export interface WorkspaceMemberRow {
  workspace_id: string;
  member_name: string;
  member_role: string;
}

export interface FallbackStore {
  workspaces: WorkspaceRecord[];
  roomPasscodes?: Record<string, string>;
  workspaceMembers?: WorkspaceMemberRow[];
  aiQuotaUsage?: Record<string, number>;
  iceboxItems: IceboxItemRecord[];
  dailyManifests: DailyManifestRecord[];
  aiAuditRuns: AuditRunRow[];
  aiAuditItems: PersistedAuditItem[];
  teamNotifications: TeamNotificationRecord[];
}

const SEED_TIMESTAMP = '2026-12-05T08:00:00.000Z';
const FALLBACK_STORE_FILE = path.join(os.tmpdir(), 'nottoday-fallback-store.json');
const GLOBAL_STORE_KEY = '__nottodaySharedFallbackStore';

function getGlobalSlot(): Record<string, FallbackStore | undefined> {
  return globalThis as unknown as Record<string, FallbackStore | undefined>;
}

export function createFallbackStore(): FallbackStore {
  return {
    workspaces: [
      {
        id: DEFAULT_WORKSPACE_ID,
        slug: DEFAULT_WORKSPACE_SLUG,
        name: DEFAULT_WORKSPACE_NAME,
        weekly_north_star: DEFAULT_NORTH_STAR,
        created_at: SEED_TIMESTAMP,
        updated_at: SEED_TIMESTAMP,
      },
    ],
    iceboxItems: structuredClone(INITIAL_ICEBOX_SEED),
    dailyManifests: structuredClone(TEAM_MANIFESTS_SEED),
    aiAuditRuns: [],
    aiAuditItems: [],
    teamNotifications: [],
  };
}

function isValidFallbackStore(candidate: unknown): candidate is FallbackStore {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const obj = candidate as Partial<FallbackStore>;
  return (
    Array.isArray(obj.workspaces) &&
    Array.isArray(obj.iceboxItems) &&
    Array.isArray(obj.dailyManifests) &&
    Array.isArray(obj.aiAuditRuns) &&
    Array.isArray(obj.aiAuditItems) &&
    (obj.teamNotifications === undefined || Array.isArray(obj.teamNotifications))
  );
}

export function persistSharedFallbackStore(store: FallbackStore): void {
  getGlobalSlot()[GLOBAL_STORE_KEY] = store;
  try {
    fs.writeFileSync(FALLBACK_STORE_FILE, JSON.stringify(store), 'utf8');
  } catch {
    // Fall back silently to globalThis in environments where tmpdir writes fail.
  }
}

export function getSharedFallbackStore(): FallbackStore {
  try {
    const raw = fs.readFileSync(FALLBACK_STORE_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (isValidFallbackStore(parsed)) {
      if (!Array.isArray(parsed.teamNotifications)) {
        parsed.teamNotifications = [];
      }
      getGlobalSlot()[GLOBAL_STORE_KEY] = parsed;
      return parsed;
    }
  } catch {
    // File does not exist yet or could not be read; fall through to memory/seed.
  }

  const existingMemory = getGlobalSlot()[GLOBAL_STORE_KEY];
  if (existingMemory && isValidFallbackStore(existingMemory)) {
    if (!Array.isArray(existingMemory.teamNotifications)) {
      existingMemory.teamNotifications = [];
    }
    return existingMemory;
  }

  const seeded = createFallbackStore();
  persistSharedFallbackStore(seeded);
  return seeded;
}

export type AuditVerdict = 'ALIGNED' | 'SCOPE_CREEP' | 'BUSYWORK';
export type TaskCategory = AuditVerdict | 'UNAUDITED';
export type BounceCategory = 'SCOPE_CREEP' | 'BUSYWORK';
export type DbStatus = 'CONNECTED' | 'LOCAL_FALLBACK';

export interface IntakeTask {
  id: string;
  title: string;
  score: number | null;
  category: TaskCategory;
  diagnosis: string;
  audited: boolean;
  ownerRole?: string;
  relatedRole?: string;
  relatedMemberName?: string;
  recommendedForToday?: boolean;
  aiOverlapWith?: string | null;
  suggestedOwnerRole?: string | null;
}

export interface AuditItemResult {
  title: string;
  alignment_score: number;
  verdict: AuditVerdict;
  diagnosis: string;
  recommended_for_today?: boolean;
  overlap_with?: string | null;
  suggested_owner_role?: string | null;
}

export interface PersistedAuditItem {
  id: string;
  run_id: string;
  task_title: string;
  alignment_score: number;
  verdict: AuditVerdict;
  diagnosis: string;
  created_at: string;
}

export interface HydratedAuditRun {
  id: string;
  session_label: string;
  weekly_north_star: string;
  model_used: string;
  latency_ms: number;
  total_tasks: number;
  aligned_count: number;
  bounced_count: number;
  created_at: string;
  items: PersistedAuditItem[];
}

export interface WorkspaceRecord {
  id: string;
  slug: string;
  name: string;
  weekly_north_star: string;
  has_passcode?: boolean;
  created_at: string;
  updated_at: string;
}

export interface IceboxItemRecord {
  id: string;
  workspace_id: string;
  title: string;
  bounce_category: BounceCategory;
  alignment_score: number;
  diagnosis: string | null;
  parked_label: string;
  created_at: string;
}

export interface ManifestSlotRecord {
  id: string;
  manifest_id: string;
  slot_order: 1 | 2 | 3 | 4;
  task_title: string;
  alignment_score: number;
  completed: boolean;
  proof_url?: string | null;
  proof_note?: string | null;
  completed_at?: string | null;
  created_at: string;
}

export interface DailyManifestRecord {
  id: string;
  workspace_id: string;
  member_name: string;
  member_role: string;
  manifest_date: string;
  is_sealed: boolean;
  sealed_at: string | null;
  bounced_count: number;
  focus_score: number;
  created_at: string;
  updated_at: string;
  slots: ManifestSlotRecord[];
}

export interface WorkspacePayload {
  dbStatus: DbStatus;
  workspace: WorkspaceRecord;
  iceboxItems: IceboxItemRecord[];
  manifests: DailyManifestRecord[];
  tomorrowManifests?: DailyManifestRecord[];
}

export interface ApiErrorResponse {
  error: string;
  code: string;
  maxRuns?: number;
  currentRuns?: number;
}

export type TeamActionType = 'ASSIGN' | 'REVISION' | 'FLAG_BUG' | 'NUDGE' | 'SHARE_IDEA';

export interface TeamActionRequest {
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

export interface TeamActionResponse {
  ok: true;
  dbStatus: DbStatus;
  manifests: DailyManifestRecord[];
  notifications: TeamNotificationRecord[];
}

export type AiAssistRequest =
  | { mode: 'sharpen_goal'; draftGoal: string; memberRole?: string }
  | { mode: 'midday_triage'; idea: string; weeklyNorthStar: string; currentSlots?: string[] }
  | {
      mode: 'eod_brief';
      weeklyNorthStar: string;
      memberName?: string;
      memberRole?: string;
      completedSlots: string[];
      unfinishedSlots: string[];
      teammateSlots?: Array<{ memberName: string; memberRole: string; title: string }>;
    };

export type AiAssistResponse =
  | { mode: 'sharpen_goal'; sharpenedGoal: string; reason: string; modelUsed: string; latencyMs: number }
  | {
      mode: 'midday_triage';
      decision: 'PARK_ICEBOX' | 'URGENT_SWAP';
      score: number;
      reason: string;
      modelUsed: string;
      latencyMs: number;
    }
  | {
      mode: 'eod_brief';
      handoffNote: string;
      suggestedTags: Array<{ name: string; reason: string }>;
      modelUsed: string;
      latencyMs: number;
    };

export type NotificationKind =
  | 'EOD_SUMMARY'
  | 'HANDOFF_TAG'
  | 'OVERLAP_ALERT'
  | 'LEADER_NUDGE'
  | 'TASK_AVAILABLE';

export interface TeamNotificationRecord {
  id: string;
  workspace_id: string;
  sender_name: string;
  recipient_name: string; // 'TEAM_LEAD' | 'ALL' | specific teammate name
  kind: NotificationKind;
  message: string;
  related_task: string | null;
  is_read: boolean;
  created_at: string;
}

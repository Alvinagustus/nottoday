import type {
  ApiErrorResponse,
  AuditItemResult,
  BounceCategory,
  DailyManifestRecord,
  DbStatus,
  HydratedAuditRun,
  AiAssistRequest,
  AiAssistResponse,
  TeamActionRequest,
  TeamActionResponse,
  IceboxItemRecord,
  TeamNotificationRecord,
  WorkspaceRecord,
} from '../shared/types';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly maxRuns?: number;
  readonly currentRuns?: number;

  constructor(
    status: number,
    message: string,
    code = 'API_ERROR',
    meta?: { maxRuns?: number; currentRuns?: number }
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.maxRuns = meta?.maxRuns;
    this.currentRuns = meta?.currentRuns;
  }
}

let activeRoomPasscode = '';
let activeMemberToken = '';

export function setActiveRoomPasscode(passcode: string | null | undefined): void {
  activeRoomPasscode = passcode?.trim() ?? '';
}

export function setActiveMemberToken(token: string | null | undefined): void {
  activeMemberToken = token?.trim() ?? '';
}

const ROOM_PROTECTED_PATHS = [
  '/api/workspaces',
  '/api/manifests',
  '/api/icebox',
  '/api/eod-wrapup',
  '/api/team-actions',
];

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const isRoomEndpoint = ROOM_PROTECTED_PATHS.some((prefix) =>
    url.startsWith(prefix)
  );
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(isRoomEndpoint && activeRoomPasscode
          ? { 'x-room-passcode': activeRoomPasscode }
          : {}),
        ...(isRoomEndpoint && activeMemberToken
          ? { 'x-member-token': activeMemberToken }
          : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    throw new ApiError(
      0,
      err instanceof Error ? err.message : 'Network connection failed.',
      'NETWORK_ERROR'
    );
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    if (!response.ok) {
      throw new ApiError(
        response.status,
        `Request failed with status ${response.status}`,
        'HTTP_ERROR'
      );
    }
    throw new ApiError(response.status, 'Invalid JSON response from server.', 'INVALID_JSON');
  }

  if (!response.ok) {
    const errBody = data as Partial<ApiErrorResponse>;
    throw new ApiError(
      response.status,
      errBody.error || `Request failed (${response.status})`,
      errBody.code || 'HTTP_ERROR',
      {
        maxRuns: errBody.maxRuns,
        currentRuns: errBody.currentRuns,
      }
    );
  }

  return data as T;
}

export interface WorkspaceGetResponse {
  dbStatus: DbStatus;
  workspace: WorkspaceRecord;
  iceboxItems: IceboxItemRecord[];
  manifests: DailyManifestRecord[];
  tomorrowManifests?: DailyManifestRecord[];
}

export interface WorkspaceMutateResponse {
  dbStatus: DbStatus;
  workspace: WorkspaceRecord;
  currentMemberManifest: DailyManifestRecord;
  iceboxItems: IceboxItemRecord[];
  manifests: DailyManifestRecord[];
  memberToken?: string;
}

export interface WorkspacePatchResponse {
  dbStatus: DbStatus;
  workspace: WorkspaceRecord;
}

export interface SaveManifestPayload {
  workspaceSlug: string;
  memberName: string;
  memberRole?: string;
  manifestDate?: string;
  clientToday?: string;
  isSealed: boolean;
  bouncedCount: number;
  focusScore?: number;
  slots: Array<{
    title: string;
    alignmentScore: number;
    completed?: boolean;
    proofUrl?: string | null;
    proofNote?: string | null;
    completedAt?: string | null;
  }>;
  unselectedItems?: Array<{
    title: string;
    bounceCategory: BounceCategory;
    alignmentScore: number;
    diagnosis?: string;
    parkedLabel?: string;
  }>;
}

export interface SaveManifestResponse {
  dbStatus: DbStatus;
  manifest: DailyManifestRecord;
  iceboxItems: IceboxItemRecord[];
  manifests: DailyManifestRecord[];
}

export interface ToggleSlotPayload {
  workspaceSlug: string;
  memberName: string;
  slotOrder: 1 | 2 | 3 | 4;
  completed: boolean;
  proofUrl?: string | null;
  proofNote?: string | null;
  manifestDate?: string;
}

export interface ToggleSlotResponse {
  dbStatus: DbStatus;
  manifest: DailyManifestRecord;
}

export interface ParkIceboxPayload {
  workspaceSlug: string;
  title: string;
  bounceCategory: BounceCategory;
  alignmentScore: number;
  diagnosis?: string;
  parkedLabel?: string;
}

export interface ParkIceboxResponse {
  dbStatus: DbStatus;
  item: IceboxItemRecord;
}

export interface DeleteIceboxResponse {
  dbStatus: DbStatus;
  deletedId: string;
}

export interface ProofLogsResponse {
  dbStatus: DbStatus;
  totalRunsStored: number;
  maxRuns: number;
  remainingQuota: number;
  runs: HydratedAuditRun[];
}

export interface BouncerAuditPayload {
  sessionLabel?: string;
  weeklyNorthStar: string;
  tasks: string[];
  memberRole?: string;
  teammateSlots?: Array<{ memberName: string; memberRole: string; title: string; completed?: boolean }>;
}

export interface BouncerAuditResponse {
  dbStatus: DbStatus;
  runId: string;
  sessionLabel: string;
  weeklyNorthStar: string;
  createdAt: string;
  modelUsed: string;
  latencyMs: number;
  totalTasks: number;
  alignedCount: number;
  bouncedCount: number;
  remainingQuota: number;
  maxRuns: number;
  audits: AuditItemResult[];
}

export function fetchWorkspace(
  slug?: string,
  today?: string
): Promise<WorkspaceGetResponse> {
  const params = new URLSearchParams();
  if (slug) {
    params.set('slug', slug);
  }
  if (today) {
    params.set('today', today);
  }
  const qs = params.toString();
  return requestJson<WorkspaceGetResponse>(
    `/api/workspaces${qs ? `?${qs}` : ''}`
  );
}

export function createOrJoinWorkspace(payload: {
  mode: 'create' | 'join';
  slug: string;
  name?: string;
  weeklyNorthStar?: string;
  memberName: string;
  memberRole?: string;
  roomPasscode?: string;
  manifestDate?: string;
}): Promise<WorkspaceMutateResponse> {
  return requestJson<WorkspaceMutateResponse>('/api/workspaces', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateWorkspaceNorthStar(
  slug: string,
  weeklyNorthStar: string
): Promise<WorkspacePatchResponse> {
  return requestJson<WorkspacePatchResponse>('/api/workspaces', {
    method: 'PATCH',
    body: JSON.stringify({ slug, weeklyNorthStar }),
  });
}

export function saveManifest(payload: SaveManifestPayload): Promise<SaveManifestResponse> {
  return requestJson<SaveManifestResponse>('/api/manifests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function toggleManifestSlot(payload: ToggleSlotPayload): Promise<ToggleSlotResponse> {
  return requestJson<ToggleSlotResponse>('/api/manifests', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function parkIceboxItem(payload: ParkIceboxPayload): Promise<ParkIceboxResponse> {
  return requestJson<ParkIceboxResponse>('/api/icebox', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteIceboxItem(
  id: string,
  workspaceSlug: string
): Promise<DeleteIceboxResponse> {
  const params = new URLSearchParams({ id, workspaceSlug });
  return requestJson<DeleteIceboxResponse>(`/api/icebox?${params.toString()}`, {
    method: 'DELETE',
  });
}

export function fetchProofLogs(limit = 10): Promise<ProofLogsResponse> {
  return requestJson<ProofLogsResponse>(`/api/proof-logs?limit=${limit}`);
}

export interface TeamNotificationsResponse {
  dbStatus: DbStatus;
  notifications: TeamNotificationRecord[];
}

export interface SubmitEodWrapUpPayload {
  workspaceSlug: string;
  memberName: string;
  memberRole?: string;
  completedCount: number;
  totalCount: number;
  carriedCount: number;
  parkedCount: number;
  handoffNote?: string;
  taggedTeammates?: Array<{
    name: string;
    taskTitle?: string;
    kind?: 'HANDOFF_TAG' | 'OVERLAP_ALERT';
  }>;
}

export interface SubmitEodWrapUpResponse {
  dbStatus: DbStatus;
  created: TeamNotificationRecord[];
  notifications: TeamNotificationRecord[];
}

export interface MarkNotificationsReadPayload {
  workspaceSlug: string;
  notificationId?: string;
  markAllRead?: boolean;
}

export function fetchTeamNotifications(
  workspaceSlug: string
): Promise<TeamNotificationsResponse> {
  const params = new URLSearchParams({ slug: workspaceSlug });
  return requestJson<TeamNotificationsResponse>(
    `/api/eod-wrapup?${params.toString()}`
  );
}

export function submitEodWrapUp(
  payload: SubmitEodWrapUpPayload
): Promise<SubmitEodWrapUpResponse> {
  return requestJson<SubmitEodWrapUpResponse>('/api/eod-wrapup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function markNotificationsRead(
  payload: MarkNotificationsReadPayload
): Promise<TeamNotificationsResponse> {
  return requestJson<TeamNotificationsResponse>('/api/eod-wrapup', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function runLiveBouncerAudit(
  passcode: string,
  payload: BouncerAuditPayload
): Promise<BouncerAuditResponse> {
  return requestJson<BouncerAuditResponse>('/api/bouncer-audit', {
    method: 'POST',
    headers: {
      'x-admin-passcode': passcode,
    },
    body: JSON.stringify(payload),
  });
}

export function runAiAssist(
  passcode: string,
  payload: AiAssistRequest
): Promise<AiAssistResponse> {
  return requestJson<AiAssistResponse>('/api/ai-assist', {
    method: 'POST',
    headers: { 'x-admin-passcode': passcode },
    body: JSON.stringify(payload),
  });
}

export function submitTeamAction(
  payload: TeamActionRequest
): Promise<TeamActionResponse> {
  return requestJson<TeamActionResponse>('/api/team-actions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
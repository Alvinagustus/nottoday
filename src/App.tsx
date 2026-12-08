import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Info } from 'lucide-react';
import { AiProofShowcasePage } from './components/AiProofShowcasePage';
import { CloseDayModal, type CloseDaySubmission } from './components/CloseDayModal';
import { HeaderBar, type AppRoute, type DrawerPanel } from './components/HeaderBar';
import { IceboxPanel } from './components/IceboxPanel';
import { LandingPage } from './components/LandingPage';
import {
  LiveAuditBannerToast,
  ProofLedgerSection,
  type LiveAuditBanner,
} from './components/LiveProofPage';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { ScenarioRoleModal } from './components/ScenarioRoleModal';
import {
  SimulatorWorkspace,
  type ArmedSlot,
  type RitualStep,
  type SlotProofSubmission,
} from './components/SimulatorWorkspace';
import { SiteFooter } from './components/SiteFooter';
import { TeamFeedPanel } from './components/TeamFeedPanel';
import { WorkspaceModal, type WorkspaceSession } from './components/WorkspaceModal';
import {
  ApiError,
  createOrJoinWorkspace,
  deleteIceboxItem,
  fetchProofLogs,
  fetchTeamNotifications,
  fetchWorkspace,
  markNotificationsRead,
  parkIceboxItem,
  runAiAssist,
  runLiveBouncerAudit,
  saveManifest,
  setActiveMemberToken,
  setActiveRoomPasscode,
  submitEodWrapUp,
  submitTeamAction,
  toggleManifestSlot,
  updateWorkspaceNorthStar,
} from './lib/api';
import { getDownstreamHandoffTargets } from './shared/overlap-detector';
import { isLeaderRole } from './shared/role-utils';
import {
  DEFAULT_WORKSPACE_NAME,
  DEFAULT_WORKSPACE_SLUG,
  MESSY_MORNING_SCENARIOS,
  evaluateTaskAgainstNorthStar,
  getScenarioTasksForRole,
  getScenarioTeamManifests,
  pickRandomMessyScenario,
} from './shared/simulator-engine';
import type {
  BounceCategory,
  DailyManifestRecord,
  DbStatus,
  HydratedAuditRun,
  IceboxItemRecord,
  IntakeTask,
  TeamActionRequest,
  TeamNotificationRecord,
  WorkspaceRecord,
} from './shared/types';

const SESSION_STORAGE_KEY = 'nottoday_workspace_session';
const JUDGE_SESSION_STORAGE_KEY = 'nottoday_judge_workspace_session';

const DEFAULT_SESSION: WorkspaceSession = {
  workspaceSlug: DEFAULT_WORKSPACE_SLUG,
  memberName: 'You',
  memberRole: 'MEMBER',
};

const DEFAULT_JUDGE_SESSION: WorkspaceSession = {
  workspaceSlug: '',
  memberName: 'You',
  memberRole: 'MEMBER',
};

function getRouteFromPathname(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '');
  if (clean === '/demo' || clean === '/simulator') return 'simulator';
  if (clean === '/live' || clean === '/proof') return 'live';
  if (clean === '/ai-proof') return 'ai-proof';
  return 'home';
}

function getLocalDateIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function readRoomPasscode(slug: string): string | undefined {
  if (!slug) return undefined;
  try {
    const val = window.localStorage.getItem(`nottoday_room_pin:${slug}`);
    return val && val.trim() ? val.trim() : undefined;
  } catch {
    return undefined;
  }
}

function writeRoomPasscode(slug: string, passcode?: string): void {
  if (!slug) return;
  try {
    const key = `nottoday_room_pin:${slug}`;
    if (passcode && passcode.trim()) {
      window.localStorage.setItem(key, passcode.trim());
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function readMemberToken(slug: string): string | undefined {
  if (!slug) return undefined;
  try {
    const val = window.localStorage.getItem(`nottoday_member_token:${slug}`);
    return val && val.trim() ? val.trim() : undefined;
  } catch {
    return undefined;
  }
}

function writeMemberToken(slug: string, token?: string): void {
  if (!slug) return;
  try {
    const key = `nottoday_member_token:${slug}`;
    if (token && token.trim()) {
      window.localStorage.setItem(key, token.trim());
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

function readStoredSession(
  storageKey: string,
  fallback: WorkspaceSession
): WorkspaceSession {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSession>;
    const slug =
      typeof parsed.workspaceSlug === 'string' && parsed.workspaceSlug.trim()
        ? parsed.workspaceSlug.trim().toLowerCase()
        : fallback.workspaceSlug;
    return {
      workspaceSlug: slug,
      memberName:
        typeof parsed.memberName === 'string' && parsed.memberName.trim()
          ? parsed.memberName.trim()
          : fallback.memberName,
      memberRole:
        typeof parsed.memberRole === 'string' && parsed.memberRole.trim()
          ? parsed.memberRole.trim().toUpperCase()
          : fallback.memberRole,
      roomPasscode: readRoomPasscode(slug),
      memberToken: readMemberToken(slug),
    };
  } catch {
    return fallback;
  }
}

function writeStoredSession(storageKey: string, session: WorkspaceSession): void {
  try {
    const { roomPasscode, memberToken, ...persisted } = session;
    window.localStorage.setItem(storageKey, JSON.stringify(persisted));
    writeRoomPasscode(session.workspaceSlug, roomPasscode);
    writeMemberToken(session.workspaceSlug, memberToken);
  } catch {
    // Ignore storage quota errors
  }
}

function mapManifestToArmedSlots(manifest: DailyManifestRecord): ArmedSlot[] {
  return [...manifest.slots]
    .sort((a, b) => a.slot_order - b.slot_order)
    .map((s) => ({
      id: s.id,
      title: s.task_title,
      score: s.alignment_score,
      completed: s.completed,
      proofUrl: s.proof_url ?? null,
      proofNote: s.proof_note ?? null,
      completedAt: s.completed_at ?? null,
    }));
}

const PERSONAL_LIVE_STORAGE_KEY = 'nottoday_personal_live_state_v1';

interface PersonalLiveState {
  northStar: string;
  intakeTasks: IntakeTask[];
  manifestSlots: ArmedSlot[];
  tomorrowSlots: ArmedSlot[];
  iceboxItems: IceboxItemRecord[];
  isSealed: boolean;
  isDayClosed: boolean;
}

function readPersonalLiveState(): PersonalLiveState | null {
  try {
    const raw = window.localStorage.getItem(PERSONAL_LIVE_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<PersonalLiveState>;
    return {
      northStar: typeof p.northStar === 'string' ? p.northStar : '',
      intakeTasks: Array.isArray(p.intakeTasks) ? p.intakeTasks : [],
      manifestSlots: Array.isArray(p.manifestSlots) ? p.manifestSlots : [],
      tomorrowSlots: Array.isArray(p.tomorrowSlots) ? p.tomorrowSlots : [],
      iceboxItems: Array.isArray(p.iceboxItems) ? p.iceboxItems : [],
      isSealed: Boolean(p.isSealed),
      isDayClosed: Boolean(p.isDayClosed),
    };
  } catch {
    return null;
  }
}

function generateLocalUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    getRouteFromPathname(window.location.pathname)
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('nottoday_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try {
        window.localStorage.setItem('nottoday_theme', next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const [activeDrawer, setActiveDrawer] = useState<DrawerPanel>('none');
  const [simSession, setSimSession] = useState<WorkspaceSession>(() =>
    readStoredSession(SESSION_STORAGE_KEY, DEFAULT_SESSION)
  );
  const [judgeSession, setJudgeSession] = useState<WorkspaceSession>(() =>
    readStoredSession(JUDGE_SESSION_STORAGE_KEY, DEFAULT_JUDGE_SESSION)
  );
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false);

  const [dbStatus, setDbStatus] = useState<DbStatus>('LOCAL_FALLBACK');
  const [isHydrating, setIsHydrating] = useState(true);
  const [simWorkspace, setSimWorkspace] = useState<WorkspaceRecord | null>(null);
  const [judgeWorkspace, setJudgeWorkspace] = useState<WorkspaceRecord | null>(null);
  const [simManifests, setSimManifests] = useState<DailyManifestRecord[]>([]);
  const [judgeManifests, setJudgeManifests] = useState<DailyManifestRecord[]>([]);
  const [isRefreshingTeam, setIsRefreshingTeam] = useState(false);

  // Simulator (/) state — ephemeral on default demo workspace, persisted on custom workspaces
  const [simStep, setSimStep] = useState<RitualStep>(1);
  const [simNorthStar, setSimNorthStar] = useState('');
  const [simIntakeTasks, setSimIntakeTasks] = useState<IntakeTask[]>([]);
  const [simManifestSlots, setSimManifestSlots] = useState<ArmedSlot[]>([]);
  const [simTomorrowSlots, setSimTomorrowSlots] = useState<ArmedSlot[]>([]);
  const [simIsSealed, setSimIsSealed] = useState(false);
  const [simIsDayClosed, setSimIsDayClosed] = useState(false);
  const [simNotifications, setSimNotifications] = useState<TeamNotificationRecord[]>([]);
  const [simManifestError, setSimManifestError] = useState<string | null>(null);
  const [simIceboxItems, setSimIceboxItems] = useState<IceboxItemRecord[]>([]);

  // Judge AI Test (/proof) state — strictly isolated from Simulator!
  const [judgeStep, setJudgeStep] = useState<RitualStep>(1);
  const [judgeNorthStar, setJudgeNorthStar] = useState('');
  const [judgeIntakeTasks, setJudgeIntakeTasks] = useState<IntakeTask[]>([]);
  const [judgeManifestSlots, setJudgeManifestSlots] = useState<ArmedSlot[]>([]);
  const [judgeTomorrowSlots, setJudgeTomorrowSlots] = useState<ArmedSlot[]>([]);
  const [judgeIsSealed, setJudgeIsSealed] = useState(false);
  const [judgeIsDayClosed, setJudgeIsDayClosed] = useState(false);
  const [judgeNotifications, setJudgeNotifications] = useState<TeamNotificationRecord[]>([]);
  const [judgeManifestError, setJudgeManifestError] = useState<string | null>(null);
  const [judgeIceboxItems, setJudgeIceboxItems] = useState<IceboxItemRecord[]>([]);

  const [isCloseDayModalOpen, setIsCloseDayModalOpen] = useState(false);
  const [urgentMiddayAlert, setUrgentMiddayAlert] = useState<{
    title: string;
    score: number;
    reason: string;
  } | null>(null);
  const personalHydratedRef = useRef(false);
  const [isScenarioModalOpen, setIsScenarioModalOpen] = useState(false);
  const [pendingScenarioId, setPendingScenarioId] = useState<string | null>(null);
  const [isSubmittingCloseDay, setIsSubmittingCloseDay] = useState(false);
  const [isUpdatingNotifications, setIsUpdatingNotifications] = useState(false);

  const [iceboxBusyIds, setIceboxBusyIds] = useState<Set<string>>(() => new Set());
  const [isScanning, setIsScanning] = useState(false);
  const [isSyncingManifest, setIsSyncingManifest] = useState(false);
  const [lastScenarioId, setLastScenarioId] = useState<string | null>(null);

  // Live Judge AI Test (/proof) & AI Proof (/ai-proof) ledger state
  const [proofRuns, setProofRuns] = useState<HydratedAuditRun[]>([]);
  const [totalRunsStored, setTotalRunsStored] = useState(0);
  const [maxRuns, setMaxRuns] = useState(20);
  const [remainingQuota, setRemainingQuota] = useState(20);
  const [isLoadingLedger, setIsLoadingLedger] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [judgePasscode, setJudgePasscode] = useState('');
  const [liveAuditBanner, setLiveAuditBanner] = useState<LiveAuditBanner | null>(null);

  const [telemetryMsg, setTelemetryMsg] = useState(
    'Ready — set one weekly goal or click "Try Example Morning".'
  );
  const [toast, setToast] = useState<{
    id: number;
    message: string;
    kind: 'success' | 'info';
  } | null>(null);

  const showToast = useCallback((message: string, kind: 'success' | 'info' = 'success') => {
    setToast({ id: Date.now(), message, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((prev) => (prev?.id === toast.id ? null : prev));
    }, toast.message.length > 60 ? 5200 : 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const isJudgeMode = route === 'live';
  const session = isJudgeMode ? judgeSession : simSession;
  const setSession = isJudgeMode ? setJudgeSession : setSimSession;
  const workspace = isJudgeMode ? judgeWorkspace : simWorkspace;
  const setWorkspace = isJudgeMode ? setJudgeWorkspace : setSimWorkspace;
  const manifests = isJudgeMode ? judgeManifests : simManifests;
  const setManifests = isJudgeMode ? setJudgeManifests : setSimManifests;
  const isDemoSandbox =
    !session.workspaceSlug || session.workspaceSlug === DEFAULT_WORKSPACE_SLUG;
  const shouldPersistWorkspace =
    Boolean(session.workspaceSlug) && session.workspaceSlug !== DEFAULT_WORKSPACE_SLUG;

  // Active mode projections
  const activeStep = isJudgeMode ? judgeStep : simStep;
  const setActiveStep = isJudgeMode ? setJudgeStep : setSimStep;
  const northStar = isJudgeMode ? judgeNorthStar : simNorthStar;
  const setNorthStar = isJudgeMode ? setJudgeNorthStar : setSimNorthStar;
  const intakeTasks = isJudgeMode ? judgeIntakeTasks : simIntakeTasks;
  const setIntakeTasks = isJudgeMode ? setJudgeIntakeTasks : setSimIntakeTasks;
  const manifestSlots = isJudgeMode ? judgeManifestSlots : simManifestSlots;
  const setManifestSlots = isJudgeMode ? setJudgeManifestSlots : setSimManifestSlots;
  const tomorrowSlots = isJudgeMode ? judgeTomorrowSlots : simTomorrowSlots;
  const setTomorrowSlots = isJudgeMode ? setJudgeTomorrowSlots : setSimTomorrowSlots;
  const isManifestSealed = isJudgeMode ? judgeIsSealed : simIsSealed;
  const setIsManifestSealed = isJudgeMode ? setJudgeIsSealed : setSimIsSealed;
  const isDayClosed = isJudgeMode ? judgeIsDayClosed : simIsDayClosed;
  const setIsDayClosed = isJudgeMode ? setJudgeIsDayClosed : setSimIsDayClosed;
  const notifications = isJudgeMode ? judgeNotifications : simNotifications;
  const setNotifications = isJudgeMode ? setJudgeNotifications : setSimNotifications;
  const manifestError = isJudgeMode ? judgeManifestError : simManifestError;
  const setManifestError = isJudgeMode ? setJudgeManifestError : setSimManifestError;
  const iceboxItems = isJudgeMode ? judgeIceboxItems : simIceboxItems;
  const setIceboxItems = isJudgeMode ? setJudgeIceboxItems : setSimIceboxItems;

  useEffect(() => {
    const handlePopState = () => {
      setRoute(getRouteFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleNavigate = useCallback((nextRoute: AppRoute) => {
    const targetPath =
      nextRoute === 'simulator'
        ? '/demo'
        : nextRoute === 'live'
        ? '/live'
        : nextRoute === 'ai-proof'
        ? '/ai-proof'
        : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(nextRoute);
    setActiveDrawer('none');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Hydrate active mode's workspace from /api/workspaces?today=YYYY-MM-DD (strictly isolated between Simulator & Judge AI Test)
  useEffect(() => {
    let cancelled = false;
    setIsHydrating(true);

    const hydrate = async () => {
      personalHydratedRef.current = false;
      if (isJudgeMode && !session.workspaceSlug) {
        // Personal Live AI session (not joined to any Team Room yet — zero Simulator demo bleed!)
        setWorkspace(null);
        setManifests([]);
        const stored = readPersonalLiveState();
        setNorthStar(stored?.northStar ?? '');
        setIntakeTasks(stored?.intakeTasks ?? []);
        setManifestSlots(stored?.manifestSlots ?? []);
        setTomorrowSlots(stored?.tomorrowSlots ?? []);
        setIsManifestSealed(stored?.isSealed ?? false);
        setIsDayClosed(stored?.isDayClosed ?? false);
        setNotifications([]);
        setActiveStep(
          stored && (stored.manifestSlots.length > 0 || stored.isSealed)
            ? 3
            : stored && stored.intakeTasks.length > 0
            ? 2
            : 1
        );
        setIceboxItems(stored?.iceboxItems ?? []);
        personalHydratedRef.current = true;
        setIsHydrating(false);
        return;
      }

      try {
        setActiveRoomPasscode(session.roomPasscode);
        setActiveMemberToken(session.memberToken);
        const res = await fetchWorkspace(session.workspaceSlug, getLocalDateIso(0));
        if (cancelled) return;

        setDbStatus(res.dbStatus);
        setWorkspace(res.workspace);

        const isDefaultDemo = session.workspaceSlug === DEFAULT_WORKSPACE_SLUG;
        if (isDefaultDemo) {
          // Always start Demo Room 100% clean — never leak stale core-product-w50 DB rows (e.g. old teammates)
          setManifests([]);
          setLastScenarioId(null);
          setNorthStar('');
          setIntakeTasks([]);
          setManifestSlots([]);
          setTomorrowSlots([]);
          setIsManifestSealed(false);
          setIsDayClosed(false);
          setNotifications([]);
          setActiveStep(1);
          setIceboxItems([]);
        } else {
          // Real custom Team Room (works in BOTH Simulator AND Judge AI Test, isolated per mode!)
          setManifests(res.manifests);
          setIceboxItems(res.iceboxItems);
          setNorthStar(res.workspace.weekly_north_star);
          setIsDayClosed(false);

          const ownManifest = res.manifests.find(
            (m) =>
              m.member_name.trim().toLowerCase() ===
              session.memberName.trim().toLowerCase()
          );
          if (ownManifest) {
            setIsManifestSealed(ownManifest.is_sealed);
            const slots = mapManifestToArmedSlots(ownManifest);
            setManifestSlots(slots);
            setActiveStep(slots.length > 0 || ownManifest.is_sealed ? 3 : 1);
          } else {
            setIsManifestSealed(false);
            setManifestSlots([]);
            setActiveStep(1);
          }

          const ownTomorrow = (res.tomorrowManifests ?? []).find(
            (m) =>
              m.member_name.trim().toLowerCase() ===
              session.memberName.trim().toLowerCase()
          );
          setTomorrowSlots(ownTomorrow ? mapManifestToArmedSlots(ownTomorrow) : []);

          try {
            const notifRes = await fetchTeamNotifications(session.workspaceSlug);
            if (!cancelled) {
              setNotifications(notifRes.notifications);
            }
          } catch {
            if (!cancelled) setNotifications([]);
          }
        }
      } catch {
        if (!cancelled) setDbStatus('LOCAL_FALLBACK');
      } finally {
        if (!cancelled) setIsHydrating(false);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [
    isJudgeMode,
    session.workspaceSlug,
    session.memberName,
    setActiveStep,
    setIceboxItems,
    setIntakeTasks,
    setIsManifestSealed,
    setIsDayClosed,
    setManifestSlots,
    setManifests,
    setNorthStar,
    setNotifications,
    setTomorrowSlots,
    setWorkspace,
  ]);

  const loadProofLedger = useCallback(async () => {
    setIsLoadingLedger(true);
    setLedgerError(null);
    try {
      const res = await fetchProofLogs();
      setDbStatus(res.dbStatus);
      setProofRuns(res.runs);
      setTotalRunsStored(res.totalRunsStored);
      setMaxRuns(res.maxRuns);
      setRemainingQuota(res.remainingQuota);
    } catch (err) {
      setLedgerError(
        err instanceof Error ? err.message : 'Unable to load persisted AI audit runs.'
      );
    } finally {
      setIsLoadingLedger(false);
    }
  }, []);

  useEffect(() => {
    if (route === 'home' || route === 'live' || route === 'ai-proof') {
      void loadProofLedger();
    }
  }, [route, loadProofLedger]);

  // Persist solo Live AI state so a refresh never loses work
  useEffect(() => {
    if (!isJudgeMode || session.workspaceSlug || isHydrating) return;
    if (!personalHydratedRef.current) return;
    try {
      const state: PersonalLiveState = {
        northStar: judgeNorthStar,
        intakeTasks: judgeIntakeTasks,
        manifestSlots: judgeManifestSlots,
        tomorrowSlots: judgeTomorrowSlots,
        iceboxItems: judgeIceboxItems,
        isSealed: judgeIsSealed,
        isDayClosed: judgeIsDayClosed,
      };
      window.localStorage.setItem(PERSONAL_LIVE_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    isJudgeMode,
    session.workspaceSlug,
    isHydrating,
    judgeNorthStar,
    judgeIntakeTasks,
    judgeManifestSlots,
    judgeTomorrowSlots,
    judgeIceboxItems,
    judgeIsSealed,
    judgeIsDayClosed,
  ]);

  // Auto-sync Saved Team Rooms: 15s visible poll + focus + drawer open (never in Demo Mode)
  useEffect(() => {
    if (!shouldPersistWorkspace || (!isJudgeMode && isDemoSandbox)) return;
    if (isHydrating) return;
    let cancelled = false;
    const slug = session.workspaceSlug;
    const syncNow = async () => {
      try {
        const [res, notifRes] = await Promise.all([
          fetchWorkspace(slug, getLocalDateIso(0)),
          fetchTeamNotifications(slug).catch(() => null),
        ]);
        if (cancelled) return;
        setDbStatus(res.dbStatus);
        setManifests(res.manifests);
        if (notifRes) setNotifications(notifRes.notifications);
      } catch {
        // Keep last known state
      }
    };
    if (activeDrawer === 'team' || activeDrawer === 'notifications') {
      void syncNow();
    }
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void syncNow();
    }, 15000);
    const handleFocus = () => void syncNow();
    window.addEventListener('focus', handleFocus);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
    };
  }, [
    shouldPersistWorkspace,
    isJudgeMode,
    isDemoSandbox,
    isHydrating,
    session.workspaceSlug,
    activeDrawer,
    setManifests,
    setNotifications,
  ]);

  const activeDemoScenario = useMemo(
    () =>
      !isJudgeMode && isDemoSandbox && lastScenarioId
        ? MESSY_MORNING_SCENARIOS.find((s) => s.id === lastScenarioId) ?? null
        : null,
    [isJudgeMode, isDemoSandbox, lastScenarioId]
  );

  const workspaceName =
    activeDemoScenario
      ? `${activeDemoScenario.label.toUpperCase()} · DEMO`
      : workspace?.name ??
        (isJudgeMode && !session.workspaceSlug
          ? 'Personal Live AI'
          : DEFAULT_WORKSPACE_NAME);

  const teamMemberCount = useMemo(() => {
    const self = session.memberName.trim().toLowerCase();
    const others = manifests.filter(
      (m) => m.member_name.trim().toLowerCase() !== self
    ).length;
    return others + 1;
  }, [manifests, session.memberName]);

  const flaggedDriftCount = useMemo(
    () =>
      intakeTasks.filter(
        (t) => t.category === 'SCOPE_CREEP' || t.category === 'BUSYWORK'
      ).length,
    [intakeTasks]
  );

  const unreadNotificationsCount = useMemo(() => {
    const roleUpper = (session.memberRole || 'MEMBER').trim().toUpperCase();
    const isLeader = isLeaderRole(session.memberRole);
    const nameLower = session.memberName.trim().toLowerCase();

    return notifications.filter((n) => {
      if (n.is_read) return false;
      const rec = n.recipient_name.trim().toLowerCase();
      if (isLeader) {
        return (
          rec === 'team_lead' ||
          rec === 'all' ||
          rec === 'all_team' ||
          rec.includes('team leader') ||
          rec.includes(nameLower)
        );
      }
      if (rec === 'all_team' || rec === 'all' || rec === nameLower) return true;
      if (rec.includes(roleUpper.toLowerCase()) || rec.includes(nameLower)) return true;
      if (n.kind === 'LEADER_NUDGE' && (rec === 'all_team' || rec.includes(nameLower))) {
        return true;
      }
      return false;
    }).length;
  }, [notifications, session.memberName, session.memberRole]);

  const handleSaveNorthStar = async (value: string): Promise<boolean> => {
    if (shouldPersistWorkspace) {
      if (!isLeaderRole(session.memberRole)) {
        const msg = 'Only the Team Leader can update the room Weekly Goal.';
        setManifestError(msg);
        showToast(msg, 'info');
        return false;
      }
      const previousNorthStar = northStar;
      setNorthStar(value);
      setManifestError(null);
      try {
        const res = await updateWorkspaceNorthStar(session.workspaceSlug, value);
        setDbStatus(res.dbStatus);
        setWorkspace(res.workspace);
        setNorthStar(res.workspace.weekly_north_star);
        setTelemetryMsg('Weekly goal saved.');
        showToast('Weekly goal saved', 'success');
        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Failed to save Weekly Goal.';
        setNorthStar(previousNorthStar);
        setManifestError(msg);
        showToast(msg, 'info');
        return false;
      }
    }

    setNorthStar(value);
    setManifestError(null);
    setTelemetryMsg('Weekly goal saved.');
    showToast('Weekly goal saved', 'success');
    return true;
  };

  const handleAddIntakeTask = (
    title: string,
    related?: { role: string; memberName?: string }
  ) => {
    const newTask: IntakeTask = {
      id: generateLocalUuid(),
      title,
      score: null,
      category: 'UNAUDITED',
      diagnosis: '',
      audited: false,
      relatedRole: related?.role,
      relatedMemberName: related?.memberName,
    };
    setIntakeTasks((prev) => [newTask, ...prev]);

    if (related?.role) {
      const nowIso = new Date().toISOString();
      const recipientLabel = related.memberName
        ? `${related.memberName} (${related.role})`
        : related.role;
      const relatedNotif: TeamNotificationRecord = {
        id: generateLocalUuid(),
        workspace_id: workspace?.id ?? generateLocalUuid(),
        sender_name: `${session.memberName} (${session.memberRole})`,
        recipient_name: recipientLabel,
        kind: 'TASK_AVAILABLE',
        message: `${session.memberName} (${session.memberRole}) added a new task related to ${related.role}: "${title}"`,
        related_task: title,
        is_read: false,
        created_at: nowIso,
      };
      setNotifications((prev) => [relatedNotif, ...prev]);
      if (shouldPersistWorkspace) {
        void syncTeamAction({
          action: 'SHARE_IDEA',
          targetName: related.memberName || related.role,
          targetRole: related.role,
          taskTitle: title,
        });
      }
      showToast(`Added your task (linked to ${related.role})`, 'success');
      setTelemetryMsg(
        `Added "${title.slice(0, 34)}" linked to ${related.role} & notified ${recipientLabel}.`
      );
      return;
    }

    setTelemetryMsg(`Added "${title.slice(0, 36)}" to your morning dump.`);
  };

  const syncTeamAction = async (
    payload: Omit<TeamActionRequest, 'workspaceSlug' | 'actorName' | 'actorRole'>
  ) => {
    try {
      const res = await submitTeamAction({
        workspaceSlug: session.workspaceSlug,
        actorName: session.memberName,
        actorRole: session.memberRole,
        manifestDate: getLocalDateIso(0),
        ...payload,
      });
      setDbStatus(res.dbStatus);
      if (Array.isArray(res.manifests)) setManifests(res.manifests);
      if (Array.isArray(res.notifications)) setNotifications(res.notifications);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        showToast(err.message || 'Session expired — reconnect in Team Room.', 'info');
        if (err.status === 401 || err.code === 'INVALID_MEMBER_TOKEN' || err.code === 'ROOM_PASSCODE_REQUIRED') {
          setIsWorkspaceModalOpen(true);
        }
      }
    }
  };

  const handleAssignTaskToTeammate = (payload: {
    title: string;
    targetName: string;
    targetRole: string;
  }) => {
    const nowIso = new Date().toISOString();
    const evalRes = evaluateTaskAgainstNorthStar(
      payload.title,
      northStar.trim() || 'Weekly Goal'
    );
    const assignedScore = Math.max(88, evalRes.score);

    // Add directly to the target teammate's board if they have an open slot (< 4)
    setManifests((prev) =>
      prev.map((m) => {
        if (
          m.member_name.trim().toLowerCase() !== payload.targetName.trim().toLowerCase()
        ) {
          return m;
        }
        if (m.slots.length >= 4) return m;
        const nextOrder = (m.slots.length + 1) as 1 | 2 | 3 | 4;
        return {
          ...m,
          slots: [
            ...m.slots,
            {
              id: generateLocalUuid(),
              manifest_id: m.id,
              slot_order: nextOrder,
              task_title: payload.title,
              alignment_score: assignedScore,
              completed: false,
              created_at: nowIso,
            },
          ],
        };
      })
    );

    const leaderNotif: TeamNotificationRecord = {
      id: generateLocalUuid(),
      workspace_id: workspace?.id ?? generateLocalUuid(),
      sender_name: `${session.memberName} (${session.memberRole})`,
      recipient_name: `${payload.targetName} (${payload.targetRole})`,
      kind: 'LEADER_NUDGE',
      message: `${session.memberName} (${session.memberRole}) assigned a task to ${payload.targetRole}: "${payload.title}"`,
      related_task: payload.title,
      is_read: false,
      created_at: nowIso,
    };
    setNotifications((prev) => [leaderNotif, ...prev]);

    if (shouldPersistWorkspace) {
      void syncTeamAction({
        action: 'ASSIGN',
        targetName: payload.targetName,
        targetRole: payload.targetRole,
        taskTitle: payload.title,
        note: `Assigned task to ${payload.targetRole}: "${payload.title}"`,
      });
    }

    showToast(
      `Assigned task to ${payload.targetName} (${payload.targetRole}) & sent notification!`,
      'success'
    );
    setTelemetryMsg(
      `Assigned "${payload.title.slice(0, 34)}" to ${payload.targetName} (${payload.targetRole}).`
    );
  };

  const handleRunBouncerAudit = async () => {
    if (intakeTasks.length === 0 || isScanning) return;
    const trimmedObjective = northStar.trim();
    if (
      !trimmedObjective ||
      trimmedObjective.toLowerCase() === 'define weekly north star milestone'
    ) {
      setManifestError('Set a real Weekly Objective in Step 1 before sorting.');
      setActiveStep(1);
      return;
    }
    setManifestError(null);

    if (isJudgeMode) {
      setLiveAuditBanner(null);
      setIsScanning(true);
      setTelemetryMsg('Calling live Netlify AI Gateway...');
      try {
        const teammateSlots =
          shouldPersistWorkspace
            ? manifests
                .filter(
                  (m) =>
                    m.member_name.trim().toLowerCase() !==
                    session.memberName.trim().toLowerCase()
                )
                .flatMap((m) =>
                  m.slots.map((s) => ({
                    memberName: m.member_name,
                    memberRole: m.member_role,
                    title: s.task_title,
                    completed: s.completed,
                  }))
                )
                .slice(0, 12)
            : [];
        const res = await runLiveBouncerAudit(judgePasscode, {
          sessionLabel: session.workspaceSlug
            ? `${session.memberName} • ${session.workspaceSlug}`
            : `${session.memberName} (${session.memberRole})`,
          weeklyNorthStar: trimmedObjective,
          tasks: intakeTasks.slice(0, 15).map((t) => t.title),
          memberRole: session.memberRole,
          ...(teammateSlots.length > 0 ? { teammateSlots } : {}),
        });

        setDbStatus(res.dbStatus);
        setRemainingQuota(res.remainingQuota);
        setTotalRunsStored(res.maxRuns - res.remainingQuota);
        setMaxRuns(res.maxRuns);

        const evaluated: IntakeTask[] = intakeTasks.map((task, idx) => {
          const matched =
            res.audits[idx] ??
            res.audits.find(
              (a) => a.title.trim().toLowerCase() === task.title.trim().toLowerCase()
            );
          if (!matched) return task;
          return {
            ...task,
            score: matched.alignment_score,
            category: matched.verdict,
            diagnosis: matched.diagnosis,
            audited: true,
            recommendedForToday: matched.recommended_for_today === true,
            aiOverlapWith: matched.overlap_with ?? null,
            suggestedOwnerRole: matched.suggested_owner_role ?? null,
          };
        });
        evaluated.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        setJudgeIntakeTasks(evaluated);

        setLiveAuditBanner({
          kind: 'success',
          title: `LIVE AI AUDIT COMPLETE • ${res.modelUsed} (${res.latencyMs} ms)`,
          detail: `Audited ${res.totalTasks} tasks via Netlify AI Gateway — ${res.alignedCount} aligned, ${res.bouncedCount} bounced. Logged to Postgres (${res.remainingQuota}/${res.maxRuns} quota left).`,
        });
        setTelemetryMsg(
          `Live AI done (${res.modelUsed} · ${res.latencyMs}ms) — pick up to 3 aligned tasks.`
        );
        await loadProofLedger();
      } catch (err) {
        if (err instanceof ApiError) {
          setLiveAuditBanner({
            kind: err.status === 503 || err.status === 429 ? 'warning' : 'error',
            statusCode: err.status,
            title: `${err.status || 'NET'} ${err.code}`,
            detail: err.message,
          });
        } else {
          setLiveAuditBanner({
            kind: 'error',
            statusCode: 0,
            title: 'AI REQUEST FAILED',
            detail: err instanceof Error ? err.message : 'Unexpected failure.',
          });
        }
      } finally {
        setIsScanning(false);
      }
      return;
    }

    setIsScanning(true);
    setTelemetryMsg('Sorting morning tasks against your Weekly Goal...');
    window.setTimeout(() => {
      const evaluated = intakeTasks.map((task) => {
        const res = evaluateTaskAgainstNorthStar(task.title, trimmedObjective);
        return {
          ...task,
          score: res.score,
          category: res.category,
          diagnosis: res.diagnosis,
          audited: true,
        };
      });
      evaluated.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      setSimIntakeTasks(evaluated);
      setIsScanning(false);

      const bounced = evaluated.filter(
        (t) => t.category === 'SCOPE_CREEP' || t.category === 'BUSYWORK'
      ).length;
      setTelemetryMsg(
        `Sorted: ${evaluated.length - bounced} fit your goal · ${bounced} said "Not Today". Tap up to 3.`
      );
    }, 350);
  };

  const handlePromoteToSlot = (task: IntakeTask) => {
    if (isManifestSealed) return;
    if (manifestSlots.some((s) => s.id === task.id)) return;
    if (manifestSlots.length >= 3) {
      setManifestError('Maximum 3 focus slots per day.');
      return;
    }
    setManifestError(null);
    setManifestSlots((prev) => [
      ...prev,
      { id: task.id, title: task.title, score: task.score ?? 88, completed: false },
    ]);
  };

  const handleRemoveFromSlot = (id: string) => {
    if (isManifestSealed) return;
    setManifestError(null);
    setManifestSlots((prev) => prev.filter((s) => s.id !== id));
  };

  const handleMutationError = (err: unknown, fallbackMessage: string) => {
    const message = err instanceof Error ? err.message : fallbackMessage;
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      setManifestError(message || 'Session expired — reconnect in Team Room to save.');
      showToast(message || 'Session expired — reconnect in Team Room to save.', 'info');
      setIsWorkspaceModalOpen(true);
      return;
    }
    setManifestError(message || fallbackMessage);
    showToast(message || fallbackMessage, 'info');
  };

  const handleParkToIcebox = async (task: IntakeTask) => {
    const bounceCategory: BounceCategory =
      task.category === 'BUSYWORK' ? 'BUSYWORK' : 'SCOPE_CREEP';
    const score = task.score ?? 20;
    const parkedLabel = `TODAY • ${new Date().toTimeString().slice(0, 5)}`;

    const prevIntake = intakeTasks;
    const prevSlots = manifestSlots;
    setIntakeTasks((prev) => prev.filter((t) => t.id !== task.id));
    setManifestSlots((prev) => prev.filter((s) => s.id !== task.id));

    if (shouldPersistWorkspace) {
      try {
        const res = await parkIceboxItem({
          workspaceSlug: session.workspaceSlug,
          title: task.title,
          bounceCategory,
          alignmentScore: score,
          diagnosis: task.diagnosis,
          parkedLabel,
        });
        setDbStatus(res.dbStatus);
        setIceboxItems((prev) => [res.item, ...prev]);
        showToast('Parked safely in Icebox', 'info');
        return;
      } catch (err) {
        setIntakeTasks(prevIntake);
        setManifestSlots(prevSlots);
        handleMutationError(err, 'Could not park item to Icebox.');
        return;
      }
    }

    showToast('Parked safely in Icebox', 'info');
    setIceboxItems((prev) => [
      {
        id: generateLocalUuid(),
        workspace_id: workspace?.id ?? generateLocalUuid(),
        title: task.title,
        bounce_category: bounceCategory,
        alignment_score: score,
        diagnosis: task.diagnosis,
        parked_label: parkedLabel,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
  };

  const handleToggleSealManifest = async () => {
    if (manifestSlots.length === 0 || isSyncingManifest) return;
    const nextSealed = !isManifestSealed;
    const nextSlots = nextSealed ? manifestSlots.slice(0, 3) : manifestSlots.slice(0, 3);
    setIsSyncingManifest(true);
    setManifestError(null);

    const driftToPark = nextSealed
      ? intakeTasks.filter(
          (t) =>
            !nextSlots.some((s) => s.id === t.id) &&
            t.category !== 'ALIGNED'
        )
      : [];

    const prevIntakeTasks = intakeTasks;
    const prevIceboxItems = iceboxItems;
    if (nextSealed && driftToPark.length > 0) {
      const parkedSet = new Set(driftToPark.map((t) => t.id));
      setIntakeTasks((prev) => prev.filter((t) => !parkedSet.has(t.id)));
      const nowLabel = `TODAY • ${new Date().toTimeString().slice(0, 5)}`;

      if (shouldPersistWorkspace) {
        try {
          const parkedResults = await Promise.all(
            driftToPark.map((item) =>
              parkIceboxItem({
                workspaceSlug: session.workspaceSlug,
                title: item.title,
                bounceCategory: item.category === 'BUSYWORK' ? 'BUSYWORK' : 'SCOPE_CREEP',
                alignmentScore: item.score ?? 18,
                diagnosis: item.diagnosis ?? undefined,
                parkedLabel: nowLabel,
              })
            )
          );
          const persistedItems = parkedResults.map((r) => r.item);
          setIceboxItems((prev) => [...persistedItems, ...prev]);
        } catch (err) {
          setIntakeTasks(prevIntakeTasks);
          setIsSyncingManifest(false);
          handleMutationError(err, 'Could not park off-goal tasks to Icebox.');
          return;
        }
      } else {
        const localItems: IceboxItemRecord[] = driftToPark.map((t) => ({
          id: generateLocalUuid(),
          workspace_id: workspace?.id ?? generateLocalUuid(),
          title: t.title,
          bounce_category: t.category === 'BUSYWORK' ? 'BUSYWORK' : 'SCOPE_CREEP',
          alignment_score: t.score ?? 18,
          diagnosis: t.diagnosis,
          parked_label: nowLabel,
          created_at: new Date().toISOString(),
        }));
        setIceboxItems((prev) => [...localItems, ...prev]);
      }
    }

    const prevSlots = manifestSlots;
    const prevSealed = isManifestSealed;
    setManifestSlots(nextSlots);
    setIsManifestSealed(nextSealed);

    if (shouldPersistWorkspace) {
      try {
        const res = await saveManifest({
          workspaceSlug: session.workspaceSlug,
          memberName: session.memberName,
          memberRole: session.memberRole,
          isSealed: nextSealed,
          bouncedCount: driftToPark.length + prevIceboxItems.length,
          manifestDate: getLocalDateIso(0),
          clientToday: getLocalDateIso(0),
          slots: nextSlots.map((s) => ({
            title: s.title,
            alignmentScore: s.score,
            completed: s.completed,
            proofUrl: s.proofUrl ?? null,
            proofNote: s.proofNote ?? null,
          })),
        });
        setDbStatus(res.dbStatus);
        setManifestSlots(mapManifestToArmedSlots(res.manifest));
      } catch (err) {
        setManifestSlots(prevSlots);
        setIsManifestSealed(prevSealed);
        setIntakeTasks(prevIntakeTasks);
        setIceboxItems(prevIceboxItems);
        setIsSyncingManifest(false);
        handleMutationError(err, 'Could not save your Focus Lock.');
        return;
      }
    }

    setIsSyncingManifest(false);
    setTelemetryMsg(
      nextSealed
        ? `Locked today’s ${nextSlots.length} focus tasks. Mark Done + Proof as you ship!`
        : 'Manifest unlocked — you can adjust your picks.'
    );
    showToast(
      nextSealed
        ? `Locked today’s ${nextSlots.length} focus tasks`
        : 'Manifest unlocked for edits',
      nextSealed ? 'success' : 'info'
    );
  };

  const handleToggleSlotComplete = async (
    id: string,
    submission: SlotProofSubmission
  ) => {
    const slotIdx = manifestSlots.findIndex((s) => s.id === id);
    if (slotIdx === -1) return;
    const slotOrder = (slotIdx + 1) as 1 | 2 | 3 | 4;

    const prevSlots = manifestSlots;
    setManifestSlots((prev) =>
      prev.map((s) =>
        s.id === id
          ? {
              ...s,
              completed: submission.completed,
              proofUrl: submission.completed ? submission.proofUrl ?? null : null,
              proofNote: submission.completed ? submission.proofNote ?? null : null,
              completedAt: submission.completed ? new Date().toISOString() : null,
            }
          : s
      )
    );

    if (shouldPersistWorkspace) {
      try {
        const res = await toggleManifestSlot({
          workspaceSlug: session.workspaceSlug,
          memberName: session.memberName,
          slotOrder,
          completed: submission.completed,
          proofUrl: submission.proofUrl ?? null,
          proofNote: submission.proofNote ?? null,
          manifestDate: getLocalDateIso(0),
        });
        setDbStatus(res.dbStatus);
      } catch (err) {
        setManifestSlots(prevSlots);
        handleMutationError(err, 'Could not update task completion.');
        return;
      }
    }

    const completedSlot = manifestSlots[slotIdx];
    let nudgedNames: string[] = [];
    if (submission.completed && completedSlot) {
      const downstream = getDownstreamHandoffTargets(
        session.memberName,
        session.memberRole,
        completedSlot.title,
        manifests
      );
      if (downstream.length > 0) {
        nudgedNames = downstream.map((d) => d.recipientName);
        const nowIso = new Date().toISOString();
        const handoffNotifs: TeamNotificationRecord[] = downstream.map((d) => ({
          id: generateLocalUuid(),
          workspace_id: workspace?.id ?? generateLocalUuid(),
          sender_name: session.memberName,
          recipient_name: `${d.recipientName} (${d.recipientRole})`,
          kind: 'HANDOFF_TAG',
          message: d.reason,
          related_task: completedSlot.title,
          is_read: false,
          created_at: nowIso,
        }));
        setNotifications((prev) => [...handoffNotifs, ...prev]);
      }
    }

    setTelemetryMsg(
      submission.completed ? 'Completion note recorded!' : 'Slot reopened.'
    );
    showToast(
      submission.completed
        ? nudgedNames.length > 0
          ? `Done! Nudged ${nudgedNames.join(', ')} for handoff`
          : 'Completion note saved'
        : 'Focus slot reopened',
      submission.completed ? 'success' : 'info'
    );
  };

  const handleQueueForTomorrow = async (task: IntakeTask) => {
    if (tomorrowSlots.length >= 3) return;
    if (
      tomorrowSlots.some(
        (s) => s.title.trim().toLowerCase() === task.title.trim().toLowerCase()
      )
    ) {
      return;
    }

    const prevTomorrow = tomorrowSlots;
    const nextTomorrow: ArmedSlot[] = [
      ...tomorrowSlots,
      { id: generateLocalUuid(), title: task.title, score: task.score ?? 90, completed: false },
    ];
    setTomorrowSlots(nextTomorrow);

    if (shouldPersistWorkspace) {
      try {
        const res = await saveManifest({
          workspaceSlug: session.workspaceSlug,
          memberName: session.memberName,
          memberRole: session.memberRole,
          isSealed: false,
          bouncedCount: 0,
          manifestDate: getLocalDateIso(1),
          clientToday: getLocalDateIso(0),
          slots: nextTomorrow.map((s) => ({
            title: s.title,
            alignmentScore: s.score,
          })),
        });
        setDbStatus(res.dbStatus);
        setTomorrowSlots(mapManifestToArmedSlots(res.manifest));
      } catch (err) {
        setTomorrowSlots(prevTomorrow);
        handleMutationError(err, 'Could not queue task for tomorrow.');
        return;
      }
    }
    setTelemetryMsg(`Queued "${task.title.slice(0, 34)}" for tomorrow morning.`);
    showToast('Queued for tomorrow morning', 'success');
  };

  const handleRemoveTomorrowSlot = async (id: string) => {
    const prevTomorrow = tomorrowSlots;
    const nextTomorrow = tomorrowSlots.filter((s) => s.id !== id);
    setTomorrowSlots(nextTomorrow);
    if (shouldPersistWorkspace) {
      try {
        await saveManifest({
          workspaceSlug: session.workspaceSlug,
          memberName: session.memberName,
          memberRole: session.memberRole,
          isSealed: false,
          bouncedCount: 0,
          manifestDate: getLocalDateIso(1),
          clientToday: getLocalDateIso(0),
          slots: nextTomorrow.map((s) => ({
            title: s.title,
            alignmentScore: s.score,
          })),
        });
      } catch (err) {
        setTomorrowSlots(prevTomorrow);
        handleMutationError(err, 'Could not remove tomorrow task.');
      }
    }
  };

  const handleClaimOvertimeBounty = async (task: IntakeTask) => {
    const core = manifestSlots.slice(0, 3);
    if (!isManifestSealed || core.length !== 3 || !core.every((s) => s.completed)) return;
    if (manifestSlots.length >= 4 || (task.score ?? 0) < 85) return;

    const prevSlots = manifestSlots;
    const bonus: ArmedSlot = {
      id: task.id,
      title: task.title,
      score: task.score ?? 90,
      completed: false,
    };
    const nextSlots = [...core, bonus];
    setManifestSlots(nextSlots);

    if (shouldPersistWorkspace) {
      try {
        const res = await saveManifest({
          workspaceSlug: session.workspaceSlug,
          memberName: session.memberName,
          memberRole: session.memberRole,
          isSealed: true,
          bouncedCount: iceboxItems.length,
          manifestDate: getLocalDateIso(0),
          clientToday: getLocalDateIso(0),
          slots: nextSlots.map((s) => ({
            title: s.title,
            alignmentScore: s.score,
            completed: s.completed,
            proofUrl: s.proofUrl ?? null,
            proofNote: s.proofNote ?? null,
          })),
        });
        setDbStatus(res.dbStatus);
        setManifestSlots(mapManifestToArmedSlots(res.manifest));
      } catch (err) {
        setManifestSlots(prevSlots);
        handleMutationError(err, 'Could not claim +1 Overtime Bonus.');
        return;
      }
    }
    setTelemetryMsg(`Claimed +1 Overtime Bonus: "${task.title.slice(0, 36)}".`);
    showToast('Claimed +1 Overtime Bonus', 'success');
  };

  const handleInterceptMiddayIdea = async (title: string) => {
    const trimmed = title.trim();
    let aiScore = 12;
    let aiDiagnosis = 'Parked mid-day to protect your 3-slot focus lock.';
    let aiToast: string | null = null;
    if (isJudgeMode && judgePasscode.trim()) {
      try {
        const ai = await runAiAssist(judgePasscode, {
          mode: 'midday_triage',
          idea: trimmed,
          weeklyNorthStar: northStar,
          currentSlots: manifestSlots.map((s) => s.title),
        });
        if (ai.mode === 'midday_triage') {
          aiScore = Math.max(0, Math.min(100, Math.round(ai.score)));
          aiDiagnosis = ai.reason;
          if (ai.decision === 'URGENT_SWAP') {
            setUrgentMiddayAlert({ title: trimmed, score: aiScore, reason: ai.reason });
            aiToast = `AI Bouncer flagged urgent blocker (${aiScore}% fit) — tap "Unlock & Swap in Step 2" below if needed!`;
          } else {
            aiToast = `AI Bouncer: Parked in Icebox (${aiScore}% fit) — ${ai.reason}`;
          }
        }
      } catch {
        // Graceful fallback to local park
      }
    }
    const item: IceboxItemRecord = {
      id: generateLocalUuid(),
      workspace_id: workspace?.id ?? generateLocalUuid(),
      title,
      bounce_category: 'SCOPE_CREEP',
      alignment_score: aiScore,
      diagnosis: aiDiagnosis,
      parked_label:
        aiScore >= 75 && isJudgeMode
          ? `URGENT • AI SWAP`
          : `MIDDAY • ${new Date().toTimeString().slice(0, 5)}`,
      created_at: new Date().toISOString(),
    };
    setIceboxItems((prev) => [item, ...prev]);

    if (shouldPersistWorkspace) {
      try {
        const res = await parkIceboxItem({
          workspaceSlug: session.workspaceSlug,
          title,
          bounceCategory: 'SCOPE_CREEP',
          alignmentScore: aiScore,
          diagnosis: item.diagnosis ?? undefined,
          parkedLabel: item.parked_label,
        });
        setDbStatus(res.dbStatus);
        setIceboxItems((prev) => [res.item, ...prev.filter((i) => i.id !== item.id)]);
      } catch {
        // Keep local
      }
    }
    setTelemetryMsg(`Parked "${title.slice(0, 34)}" in Icebox.`);
    showToast(aiToast ?? 'Parked safely in Icebox', 'info');
  };

  const handleRestoreFromIcebox = async (item: IceboxItemRecord) => {
    setIceboxBusyIds((prev) => new Set(prev).add(item.id));
    if (shouldPersistWorkspace) {
      try {
        await deleteIceboxItem(item.id, session.workspaceSlug);
      } catch {
        // Ignore
      }
    }
    setIceboxBusyIds((prev) => {
      const next = new Set(prev);
      next.delete(item.id);
      return next;
    });
    setIceboxItems((prev) => prev.filter((i) => i.id !== item.id));
    setIntakeTasks((prev) => [
      {
        id: generateLocalUuid(),
        title: item.title,
        score: null,
        category: 'UNAUDITED',
        diagnosis: '',
        audited: false,
      },
      ...prev,
    ]);
    if (!isManifestSealed) {
      setActiveStep(2);
    }
    setActiveDrawer('none');
    setTelemetryMsg(`Restored "${item.title.slice(0, 34)}" to Step 2.`);
  };

  const handleDeleteIceboxItem = async (id: string) => {
    setIceboxBusyIds((prev) => new Set(prev).add(id));
    if (shouldPersistWorkspace) {
      try {
        await deleteIceboxItem(id, session.workspaceSlug);
      } catch (err) {
        setIceboxBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        handleMutationError(err, 'Could not delete Icebox item.');
        return;
      }
    }
    setIceboxBusyIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setIceboxItems((prev) => prev.filter((i) => i.id !== id));
  };

  const applyScenarioSelection = (scenarioId?: string, chosenRole?: string) => {
    const scenario =
      (scenarioId
        ? MESSY_MORNING_SCENARIOS.find((s) => s.id === scenarioId)
        : undefined) ?? pickRandomMessyScenario(lastScenarioId);
    setLastScenarioId(scenario.id);
    if (!shouldPersistWorkspace || isLeaderRole(session.memberRole)) {
      setNorthStar(scenario.weeklyObjective);
    }
    setIntakeTasks(scenario.tasks.map((t) => ({ ...t })));
    setManifestSlots([]);
    setIsManifestSealed(false);
    setIsDayClosed(false);
    setManifestError(null);
    setActiveStep(2);
    if (route === 'ai-proof') {
      handleNavigate('simulator');
    }

    if (isJudgeMode) {
      // Real Live AI workspace: role-tailored sample tasks, NEVER simulated teammates.
      // Never mutate role inside a persisted custom Team Room (role is bound to memberToken).
      const roleToPlay = shouldPersistWorkspace
        ? session.memberRole || 'MEMBER'
        : chosenRole?.trim().toUpperCase() || session.memberRole || 'MEMBER';
      if (!shouldPersistWorkspace && chosenRole?.trim()) {
        const updatedSession: WorkspaceSession = { ...judgeSession, memberRole: roleToPlay };
        setJudgeSession(updatedSession);
        writeStoredSession(JUDGE_SESSION_STORAGE_KEY, updatedSession);
      }
      const roleTasks = getScenarioTasksForRole(scenario.id, roleToPlay);
      setIntakeTasks(roleTasks);
      if (shouldPersistWorkspace && isLeaderRole(session.memberRole)) {
        void updateWorkspaceNorthStar(
          session.workspaceSlug,
          scenario.weeklyObjective
        ).catch(() => undefined);
      }
      setTelemetryMsg(
        `Loaded "${scenario.label}" as ${roleToPlay} (${roleTasks.length} tasks) — click Run Live AI Audit.`
      );
      showToast(`Loaded "${scenario.label}" sample tasks as ${roleToPlay}`, 'success');
      return;
    }

    if (!isJudgeMode && isDemoSandbox) {
      const roleToPlay = chosenRole?.trim().toUpperCase() || session.memberRole || 'TEAM LEADER';
      const updatedSession: WorkspaceSession = {
        ...simSession,
        memberRole: roleToPlay,
      };
      setSimSession(updatedSession);
      try {
        window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updatedSession));
      } catch {
        // Ignore storage errors
      }
      const roleTasks = getScenarioTasksForRole(scenario.id, roleToPlay);
      const simulated = getScenarioTeamManifests(scenario.id, roleToPlay);
      setIntakeTasks(roleTasks);
      setManifests(simulated);
      setIceboxItems([]);
      setTomorrowSlots([]);
      setNotifications([]);
      setTelemetryMsg(
        `Playing as ${roleToPlay} in "${scenario.label}" (${roleTasks.length} role-tailored tasks · ${simulated.length} teammates simulated) — click Sort with AI Bouncer.`
      );
      showToast(
        `Loaded "${scenario.label}" as ${roleToPlay} (${simulated.length} teammates simulated)`,
        'success'
      );
      return;
    }

    if (shouldPersistWorkspace && isLeaderRole(session.memberRole)) {
      void updateWorkspaceNorthStar(
        session.workspaceSlug,
        scenario.weeklyObjective
      ).catch(() => undefined);
    }
    setTelemetryMsg(
      `Loaded "${scenario.label}" (${scenario.tasks.length} tasks) — click Sort with AI Bouncer.`
    );
  };

  const handleLoadMessyMorning = (scenarioId?: string) => {
    // Only allow interactive role switching in the local Demo/Live sandbox (never in a persisted Team Room)
    if (isDemoSandbox) {
      setPendingScenarioId(scenarioId ?? lastScenarioId ?? MESSY_MORNING_SCENARIOS[0].id);
      setIsScenarioModalOpen(true);
      return;
    }
    applyScenarioSelection(scenarioId);
  };

  const handleConfirmScenarioRole = (scenarioId: string, chosenRole: string) => {
    setIsScenarioModalOpen(false);
    applyScenarioSelection(scenarioId, chosenRole);
  };

  const handleSimulateTeamActivity = () => {
    const self = session.memberName.trim().toLowerCase();
    const targetManifest = manifests.find(
      (m) =>
        m.member_name.trim().toLowerCase() !== self &&
        m.slots.some((s) => !s.completed)
    );

    if (!targetManifest) {
      showToast('All demo teammates already finished their slots!', 'info');
      return;
    }

    const openSlot = targetManifest.slots.find((s) => !s.completed);
    if (!openSlot) return;

    const nowIso = new Date().toISOString();
    const updatedManifests = manifests.map((m) =>
      m.id !== targetManifest.id
        ? m
        : {
            ...m,
            slots: m.slots.map((s) =>
              s.id !== openSlot.id
                ? s
                : {
                    ...s,
                    completed: true,
                    proof_note: 'Verified and ready for team handoff.',
                    completed_at: nowIso,
                  }
            ),
          }
    );
    setManifests(updatedManifests);

    const updatedMember = updatedManifests.find((m) => m.id === targetManifest.id);
    const doneCount = updatedMember?.slots.filter((s) => s.completed).length ?? 1;
    const totalCount = updatedMember?.slots.length ?? 1;

    const downstream = getDownstreamHandoffTargets(
      targetManifest.member_name,
      targetManifest.member_role,
      openSlot.task_title,
      updatedManifests,
      {
        name: session.memberName,
        role: session.memberRole,
        tasks: manifestSlots.map((s) => ({ title: s.title, completed: s.completed })),
      }
    );

    const createdNotifs: TeamNotificationRecord[] = [
      {
        id: generateLocalUuid(),
        workspace_id: workspace?.id ?? generateLocalUuid(),
        sender_name: targetManifest.member_name,
        recipient_name: 'TEAM_LEAD',
        kind: 'EOD_SUMMARY',
        message: `${targetManifest.member_name} (${targetManifest.member_role}) finished "${openSlot.task_title}" (${doneCount}/${totalCount} done).`,
        related_task: openSlot.task_title,
        is_read: false,
        created_at: nowIso,
      },
      ...downstream.map((d) => ({
        id: generateLocalUuid(),
        workspace_id: workspace?.id ?? generateLocalUuid(),
        sender_name: targetManifest.member_name,
        recipient_name: `${d.recipientName} (${d.recipientRole})`,
        kind: 'HANDOFF_TAG' as const,
        message: d.reason,
        related_task: openSlot.task_title,
        is_read: false,
        created_at: nowIso,
      })),
    ];

    setNotifications((prev) => [...createdNotifs, ...prev]);
    const downstreamLabel =
      downstream.length > 0
        ? ` & nudged ${downstream.map((d) => d.recipientName).join(', ')}`
        : '';
    showToast(
      `${targetManifest.member_name} finished a task${downstreamLabel}!`,
      'success'
    );
  };

  const handleRequestSlotRevision = async (payload: {
    manifestId: string;
    slotId: string;
    slotOrder: 1 | 2 | 3 | 4;
    memberName: string;
    memberRole: string;
    taskTitle: string;
    revisionNote: string;
  }) => {
    const nowIso = new Date().toISOString();
    const formattedNote = `Revision requested by ${session.memberName}: ${payload.revisionNote}`;

    // 1. Reopen the teammate's slot and attach the revision feedback
    setManifests((prev) =>
      prev.map((m) =>
        m.id !== payload.manifestId
          ? m
          : {
              ...m,
              slots: m.slots.map((s) =>
                s.id !== payload.slotId
                  ? s
                  : {
                      ...s,
                      completed: false,
                      completed_at: null,
                      proof_note: formattedNote,
                    }
              ),
            }
      )
    );

    // 2. Notify the teammate directly (and CC TEAM_LEAD when flagged by a peer role)
    const senderIsLeader = isLeaderRole(session.memberRole);

    const revisionNotif: TeamNotificationRecord = {
      id: generateLocalUuid(),
      workspace_id: workspace?.id ?? generateLocalUuid(),
      sender_name: `${session.memberName} (${session.memberRole})`,
      recipient_name: `${payload.memberName} (${payload.memberRole})`,
      kind: senderIsLeader ? 'LEADER_NUDGE' : 'HANDOFF_TAG',
      message: `Revision requested on "${payload.taskTitle}": ${payload.revisionNote}`,
      related_task: payload.taskTitle,
      is_read: false,
      created_at: nowIso,
    };
    const extraLeaderCc: TeamNotificationRecord[] = senderIsLeader
      ? []
      : [
          {
            id: generateLocalUuid(),
            workspace_id: workspace?.id ?? generateLocalUuid(),
            sender_name: `${session.memberName} (${session.memberRole})`,
            recipient_name: 'TEAM_LEAD',
            kind: 'OVERLAP_ALERT',
            message: `${session.memberName} (${session.memberRole}) flagged a bug/revision for ${payload.memberName} (${payload.memberRole}) on "${payload.taskTitle}": ${payload.revisionNote}`,
            related_task: payload.taskTitle,
            is_read: false,
            created_at: nowIso,
          },
        ];
    setNotifications((prev) => [revisionNotif, ...extraLeaderCc, ...prev]);

    // 3. Persist to Postgres if in a custom Team Room
    if (shouldPersistWorkspace) {
      void syncTeamAction({
        action: senderIsLeader ? 'REVISION' : 'FLAG_BUG',
        targetName: payload.memberName,
        targetRole: payload.memberRole,
        taskTitle: payload.taskTitle,
        slotOrder: payload.slotOrder,
        note: payload.revisionNote,
      });
    }

    showToast(
      `Sent revision request to ${payload.memberName} (${payload.memberRole}) — task reopened!`,
      'info'
    );
  };

  const handleSendLeaderSlotRevision = async (payload: {
    slotId: string;
    slotTitle: string;
    targetName: string;
    targetRole: string;
    revisionNote: string;
  }) => {
    const nowIso = new Date().toISOString();
    const waitingText = `Waiting revision from ${payload.targetName} (${payload.targetRole}): ${payload.revisionNote}`;

    // 1. Keep Team Leader's own slot OPEN (not Completed!) with a clear Waiting Revision banner
    setManifestSlots((prev) =>
      prev.map((s) =>
        s.id !== payload.slotId
          ? s
          : {
              ...s,
              completed: false,
              proofNote: waitingText,
              completedAt: null,
            }
      )
    );

    // 2. If the targeted teammate has a completed slot in Team Check-In, reopen their latest completed slot with Needs Revision
    setManifests((prev) =>
      prev.map((m) => {
        if (m.member_name.trim().toLowerCase() !== payload.targetName.trim().toLowerCase()) {
          return m;
        }
        const targetCompleted = m.slots.find((s) => s.completed);
        if (!targetCompleted) return m;
        return {
          ...m,
          slots: m.slots.map((s) =>
            s.id !== targetCompleted.id
              ? s
              : {
                  ...s,
                  completed: false,
                  completed_at: null,
                  proof_note: `Revision requested by ${session.memberName}: ${payload.revisionNote}`,
                }
          ),
        };
      })
    );

    // 3. Send a targeted revision notification to that teammate (and CC TEAM_LEAD if flagged by a peer role)
    const senderIsLeader = isLeaderRole(session.memberRole);

    const revisionNotif: TeamNotificationRecord = {
      id: generateLocalUuid(),
      workspace_id: workspace?.id ?? generateLocalUuid(),
      sender_name: `${session.memberName} (${session.memberRole})`,
      recipient_name: `${payload.targetName} (${payload.targetRole})`,
      kind: senderIsLeader ? 'LEADER_NUDGE' : 'HANDOFF_TAG',
      message: `Revision requested on "${payload.slotTitle}": ${payload.revisionNote}`,
      related_task: payload.slotTitle,
      is_read: false,
      created_at: nowIso,
    };
    const extraLeaderCc: TeamNotificationRecord[] = senderIsLeader
      ? []
      : [
          {
            id: generateLocalUuid(),
            workspace_id: workspace?.id ?? generateLocalUuid(),
            sender_name: `${session.memberName} (${session.memberRole})`,
            recipient_name: 'TEAM_LEAD',
            kind: 'OVERLAP_ALERT',
            message: `${session.memberName} (${session.memberRole}) flagged a bug/revision for ${payload.targetName} (${payload.targetRole}) on "${payload.slotTitle}": ${payload.revisionNote}`,
            related_task: payload.slotTitle,
            is_read: false,
            created_at: nowIso,
          },
        ];
    setNotifications((prev) => [revisionNotif, ...extraLeaderCc, ...prev]);

    if (shouldPersistWorkspace) {
      void syncTeamAction({
        action: senderIsLeader ? 'REVISION' : 'FLAG_BUG',
        targetName: payload.targetName,
        targetRole: payload.targetRole,
        taskTitle: payload.slotTitle,
        note: payload.revisionNote,
      });
    }

    showToast(
      `Revision sent to ${payload.targetName} (${payload.targetRole}) — slot kept open!`,
      'info'
    );
  };

  const handleSharpenGoalWithAi = async (
    draft: string
  ): Promise<{ sharpenedGoal: string; reason: string } | null> => {
    if (!judgePasscode.trim()) {
      showToast('Enter the Access Passcode in the bar above to use Live AI.', 'info');
      return null;
    }
    try {
      const ai = await runAiAssist(judgePasscode, {
        mode: 'sharpen_goal',
        draftGoal: draft,
        memberRole: session.memberRole,
      });
      if (ai.mode !== 'sharpen_goal') return null;
      return { sharpenedGoal: ai.sharpenedGoal, reason: ai.reason };
    } catch (err) {
      showToast(
        err instanceof Error ? `AI unavailable: ${err.message}` : 'AI unavailable right now.',
        'info'
      );
      return null;
    }
  };

  const handleDraftAiHandoff = async () => {
    if (!judgePasscode.trim()) {
      showToast('Enter the Access Passcode in the bar above to use Live AI.', 'info');
      return null;
    }
    try {
      const self = session.memberName.trim().toLowerCase();
      const ai = await runAiAssist(judgePasscode, {
        mode: 'eod_brief',
        weeklyNorthStar: northStar,
        memberName: session.memberName,
        memberRole: session.memberRole,
        completedSlots: manifestSlots.filter((s) => s.completed).map((s) => s.title),
        unfinishedSlots: manifestSlots.filter((s) => !s.completed).map((s) => s.title),
        teammateSlots: manifests
          .filter((m) => m.member_name.trim().toLowerCase() !== self)
          .flatMap((m) =>
            m.slots.map((s) => ({
              memberName: m.member_name,
              memberRole: m.member_role,
              title: s.task_title,
            }))
          )
          .slice(0, 12),
      });
      if (ai.mode !== 'eod_brief') return null;
      return { handoffNote: ai.handoffNote, suggestedTags: ai.suggestedTags };
    } catch {
      return null;
    }
  };

  const handleRefreshTeam = async () => {
    if (!shouldPersistWorkspace) {
      // Never pull stale core-product-w50 DB rows into Demo Mode or Personal Live AI
      showToast(
        activeDemoScenario
          ? `Demo team is synced for "${activeDemoScenario.label}".`
          : 'Pick a scenario in Try Example Morning to load simulated teammates.',
        'info'
      );
      return;
    }
    setIsRefreshingTeam(true);
    try {
      const res = await fetchWorkspace(session.workspaceSlug, getLocalDateIso(0));
      setDbStatus(res.dbStatus);
      setManifests(res.manifests);
    } catch {
      // Ignore
    } finally {
      setIsRefreshingTeam(false);
    }
  };

  const handleSubmitCloseDay = async (submission: CloseDaySubmission) => {
    if (isSubmittingCloseDay) return;
    setIsSubmittingCloseDay(true);

    try {
      const completedCount = manifestSlots.filter((s) => s.completed).length;
      const totalCount = manifestSlots.length;
      const carrySet = new Set(submission.carrySlotIds);
      const parkSet = new Set(submission.parkSlotIds);

      const slotsToCarry = manifestSlots.filter((s) => !s.completed && carrySet.has(s.id));
      const slotsToPark = manifestSlots.filter((s) => !s.completed && parkSet.has(s.id));

      // 1. Carry selected unfinished slots to tomorrow (deduplicated, max 3)
      if (slotsToCarry.length > 0) {
        const existingTitles = new Set(
          tomorrowSlots.map((s) => s.title.trim().toLowerCase())
        );
        const mergedTomorrow: ArmedSlot[] = [...tomorrowSlots];
        for (const slot of slotsToCarry) {
          const key = slot.title.trim().toLowerCase();
          if (!existingTitles.has(key) && mergedTomorrow.length < 3) {
            existingTitles.add(key);
            mergedTomorrow.push({
              id: generateLocalUuid(),
              title: slot.title,
              score: slot.score,
              completed: false,
            });
          }
        }
        setTomorrowSlots(mergedTomorrow);

        if (shouldPersistWorkspace) {
          try {
            const res = await saveManifest({
              workspaceSlug: session.workspaceSlug,
              memberName: session.memberName,
              memberRole: session.memberRole,
              isSealed: false,
              bouncedCount: 0,
              manifestDate: getLocalDateIso(1),
          clientToday: getLocalDateIso(0),
              slots: mergedTomorrow.map((s) => ({
                title: s.title,
                alignmentScore: s.score,
              })),
            });
            setDbStatus(res.dbStatus);
            setTomorrowSlots(mapManifestToArmedSlots(res.manifest));
          } catch {
            // Keep optimistic local state
          }
        }
      }

      // 2. Park unselected unfinished slots in Icebox
      if (slotsToPark.length > 0) {
        const nowLabel = `EOD • ${new Date().toTimeString().slice(0, 5)}`;
        if (shouldPersistWorkspace) {
          const parkedResults = await Promise.all(
            slotsToPark.map((slot) =>
              parkIceboxItem({
                workspaceSlug: session.workspaceSlug,
                title: slot.title,
                bounceCategory: 'SCOPE_CREEP',
                alignmentScore: slot.score,
                diagnosis: 'Parked during End-of-Day wrap-up.',
                parkedLabel: nowLabel,
              })
            )
          );
          const persistedRecords = parkedResults.map((r) => r.item);
          setIceboxItems((prev) => [...persistedRecords, ...prev]);
        } else {
          const parkedRecords: IceboxItemRecord[] = slotsToPark.map((s) => ({
            id: generateLocalUuid(),
            workspace_id: workspace?.id ?? generateLocalUuid(),
            title: s.title,
            bounce_category: 'SCOPE_CREEP',
            alignment_score: s.score,
            diagnosis: 'Parked during End-of-Day wrap-up.',
            parked_label: nowLabel,
            created_at: new Date().toISOString(),
          }));
          setIceboxItems((prev) => [...parkedRecords, ...prev]);
        }
      }

      // 3. Submit End-of-Day wrap-up notifications (persisted in custom room, local in Demo/Live AI)
      const noteText = submission.handoffNote.trim();
      if (shouldPersistWorkspace) {
        try {
          const res = await submitEodWrapUp({
            workspaceSlug: session.workspaceSlug,
            memberName: session.memberName,
            memberRole: session.memberRole,
            completedCount,
            totalCount,
            carriedCount: slotsToCarry.length,
            parkedCount: slotsToPark.length,
            handoffNote: noteText || undefined,
            taggedTeammates: submission.taggedTeammates,
          });
          setDbStatus(res.dbStatus);
          setNotifications(res.notifications);
        } catch {
          // Fallback to local notifications if network fails
          const fallbackNow = new Date().toISOString();
          const wsId = workspace?.id ?? generateLocalUuid();
          const localCreated: TeamNotificationRecord[] = [];
          if (submission.notifyLeader) {
            localCreated.push({
              id: generateLocalUuid(),
              workspace_id: wsId,
              sender_name: session.memberName,
              recipient_name: 'TEAM_LEAD',
              kind: 'EOD_SUMMARY',
              message: `${session.memberName} wrapped up: ${completedCount}/${totalCount} done · ${slotsToCarry.length} carried to tomorrow · ${slotsToPark.length} parked.${noteText ? ` Note: ${noteText}` : ''}`,
              related_task: null,
              is_read: false,
              created_at: fallbackNow,
            });
          }
          for (const tagged of submission.taggedTeammates) {
            localCreated.push({
              id: generateLocalUuid(),
              workspace_id: wsId,
              sender_name: session.memberName,
              recipient_name: tagged.name,
              kind: tagged.kind,
              message:
                tagged.kind === 'OVERLAP_ALERT'
                  ? `${session.memberName} flagged a task overlap with you.${noteText ? ` "${noteText}"` : ''}`
                  : `${session.memberName} tagged you in an end-of-day handoff.${noteText ? ` "${noteText}"` : ''}`,
              related_task: tagged.taskTitle ?? null,
              is_read: false,
              created_at: fallbackNow,
            });
          }
          if (localCreated.length > 0) {
            setNotifications((prev) => [...localCreated, ...prev]);
          }
        }
      } else {
        const nowIso = new Date().toISOString();
        const wsId = workspace?.id ?? generateLocalUuid();
        const localCreated: TeamNotificationRecord[] = [];

        if (submission.notifyLeader) {
          localCreated.push({
            id: generateLocalUuid(),
            workspace_id: wsId,
            sender_name: session.memberName,
            recipient_name: 'TEAM_LEAD',
            kind: 'EOD_SUMMARY',
            message: `${session.memberName} wrapped up: ${completedCount}/${totalCount} done · ${slotsToCarry.length} carried to tomorrow · ${slotsToPark.length} parked.${noteText ? ` Note: ${noteText}` : ''}`,
            related_task: null,
            is_read: false,
            created_at: nowIso,
          });
        }

        for (const tagged of submission.taggedTeammates) {
          localCreated.push({
            id: generateLocalUuid(),
            workspace_id: wsId,
            sender_name: session.memberName,
            recipient_name: tagged.name,
            kind: tagged.kind,
            message:
              tagged.kind === 'OVERLAP_ALERT'
                ? `${session.memberName} flagged a task overlap with you.${noteText ? ` "${noteText}"` : ''}`
                : `${session.memberName} tagged you in an end-of-day handoff.${noteText ? ` "${noteText}"` : ''}`,
            related_task: tagged.taskTitle ?? null,
            is_read: false,
            created_at: nowIso,
          });
        }

        if (localCreated.length > 0) {
          setNotifications((prev) => [...localCreated, ...prev]);
        }
      }

      setIsDayClosed(true);
      setIsCloseDayModalOpen(false);
      setTelemetryMsg(
        `Day closed (${completedCount}/${totalCount} done) · Team Leader & teammates notified.`
      );
      showToast('Day closed · Team Leader & teammates notified!', 'success');
    } finally {
      setIsSubmittingCloseDay(false);
    }
  };

  const handleAddNotificationTaskToDump = (notif: TeamNotificationRecord) => {
    const baseTitle = notif.related_task?.trim() || notif.message.trim();
    if (!baseTitle) return;
    const isLeaderReview =
      notif.kind === 'EOD_SUMMARY' &&
      notif.recipient_name.trim().toLowerCase() === 'team_lead';
    const finalTitle = isLeaderReview
      ? `Review ${notif.sender_name}'s work: ${baseTitle}`
      : baseTitle;

    const alreadyExists = intakeTasks.some(
      (t) =>
        t.title.trim().toLowerCase() === finalTitle.toLowerCase() ||
        t.title.trim().toLowerCase() === baseTitle.toLowerCase()
    );
    if (!alreadyExists) {
      const newTask: IntakeTask = {
        id: generateLocalUuid(),
        title: finalTitle,
        score: null,
        category: 'UNAUDITED',
        diagnosis: '',
        audited: false,
        ownerRole: session.memberRole,
        relatedMemberName: notif.sender_name,
      };
      setIntakeTasks((prev) => [newTask, ...prev]);
    }
    if (!notif.is_read) {
      void handleMarkOneNotificationRead(notif.id);
    }
    setActiveDrawer('none');
    if (!isManifestSealed) {
      setActiveStep(2);
    }
    showToast(
      isLeaderReview
        ? `Added review of ${notif.sender_name}'s work to your Morning Dump!`
        : `Added handoff task to your Morning Dump!`,
      'success'
    );
  };

  const handleSendLeaderNudge = (payload: { recipient: string; message: string }) => {
    const actorIsLeader = isLeaderRole(session.memberRole);
    const nudge: TeamNotificationRecord = {
      id: generateLocalUuid(),
      workspace_id: workspace?.id ?? generateLocalUuid(),
      sender_name: `${session.memberName} (${session.memberRole})`,
      recipient_name: payload.recipient,
      kind: actorIsLeader ? 'LEADER_NUDGE' : 'HANDOFF_TAG',
      message: payload.message,
      related_task: null,
      is_read: false,
      created_at: new Date().toISOString(),
    };
    setNotifications((prev) => [nudge, ...prev]);
    if (shouldPersistWorkspace) {
      const isAll = payload.recipient.trim().toUpperCase() === 'ALL';
      void syncTeamAction({
        action: 'NUDGE',
        targetName: isAll ? 'ALL_TEAM' : payload.recipient,
        note: payload.message,
      });
    }
    const targetDisplay =
      payload.recipient === 'ALL'
        ? 'Whole Team'
        : payload.recipient === 'TEAM_LEAD'
        ? 'Team Leader'
        : payload.recipient;
    showToast(
      `${actorIsLeader ? 'Leader nudge' : 'Nudge'} sent to ${targetDisplay}!`,
      'success'
    );
  };

  const handleSwapUrgentMiddayToStep2 = () => {
    if (!urgentMiddayAlert) return;
    const { title, score, reason } = urgentMiddayAlert;
    setIntakeTasks((prev) => {
      if (prev.some((t) => t.title.trim().toLowerCase() === title.trim().toLowerCase())) {
        return prev;
      }
      return [
        {
          id: generateLocalUuid(),
          title,
          score,
          category: 'ALIGNED',
          diagnosis: reason,
          audited: true,
          ownerRole: session.memberRole,
          recommendedForToday: true,
        },
        ...prev,
      ];
    });
    setIsManifestSealed(false);
    setActiveStep(2);
    setUrgentMiddayAlert(null);
    showToast('Plan unlocked — urgent blocker added to Step 2 for swap!', 'info');
  };

  const handleMarkAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    if (shouldPersistWorkspace) {
      setIsUpdatingNotifications(true);
      try {
        const res = await markNotificationsRead({
          workspaceSlug: session.workspaceSlug,
          markAllRead: true,
        });
        setDbStatus(res.dbStatus);
        setNotifications(res.notifications);
      } catch {
        // Keep optimistic read state
      } finally {
        setIsUpdatingNotifications(false);
      }
    }
  };

  const handleMarkOneNotificationRead = async (notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n))
    );
    if (shouldPersistWorkspace) {
      setIsUpdatingNotifications(true);
      try {
        const res = await markNotificationsRead({
          workspaceSlug: session.workspaceSlug,
          notificationId,
        });
        setDbStatus(res.dbStatus);
        setNotifications(res.notifications);
      } catch {
        // Keep optimistic read state
      } finally {
        setIsUpdatingNotifications(false);
      }
    }
  };

  const handleWorkspaceSubmit = async (payload: {
    mode: 'create' | 'join';
    slug: string;
    name?: string;
    weeklyNorthStar?: string;
    memberName: string;
    memberRole: string;
    roomPasscode?: string;
  }) => {
    const res = await createOrJoinWorkspace({
      mode: payload.mode,
      slug: payload.slug,
      name: payload.name,
      weeklyNorthStar:
        payload.weeklyNorthStar ||
        (payload.mode === 'create' && isJudgeMode && !session.workspaceSlug && northStar.trim()
          ? northStar.trim()
          : undefined),
      memberName: payload.memberName,
      memberRole: payload.memberRole,
      roomPasscode: payload.roomPasscode,
      manifestDate: getLocalDateIso(0),
    });
    setDbStatus(res.dbStatus);
    const cleanRoomPin = payload.roomPasscode?.trim() || undefined;
    const nextMemberToken = res.memberToken?.trim() || undefined;
    const resolvedMemberName =
      res.currentMemberManifest?.member_name?.trim() || payload.memberName;
    const resolvedMemberRole =
      res.currentMemberManifest?.member_role?.trim().toUpperCase() ||
      payload.memberRole;
    setActiveRoomPasscode(cleanRoomPin);
    setActiveMemberToken(nextMemberToken);
    const nextSession: WorkspaceSession = {
      workspaceSlug: res.workspace.slug,
      memberName: resolvedMemberName,
      memberRole: resolvedMemberRole,
      roomPasscode: cleanRoomPin,
      memberToken: nextMemberToken,
    };
    writeStoredSession(
      isJudgeMode ? JUDGE_SESSION_STORAGE_KEY : SESSION_STORAGE_KEY,
      nextSession
    );
    setSession(nextSession);
    if (
      resolvedMemberName.toLowerCase() !== payload.memberName.trim().toLowerCase()
    ) {
      showToast(
        `Joined as "${resolvedMemberName}" so an existing teammate's name isn't overwritten.`,
        'info'
      );
    }
    setTelemetryMsg(`Connected to team room "${res.workspace.name}".`);
  };

  const handleQuickStartLiveRoom = async () => {
    const suffix = Math.random().toString(36).slice(2, 6);
    const slug = `team-room-${suffix}`;
    try {
      await handleWorkspaceSubmit({
        mode: 'create',
        slug,
        name: `Live Team Room ${suffix.toUpperCase()}`,
        weeklyNorthStar:
          northStar.trim() ||
          'Ship checkout v2 with zero failed webhooks before Friday 17:00',
        memberName: session.memberName === 'You' ? 'Alex' : session.memberName,
        memberRole: 'TEAM LEADER',
      });
      showToast(
        `Live Postgres Team Room "${slug}" created! Share code "${slug}" to sync teammates.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Unable to start a live Team Room right now.',
        'info'
      );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <HeaderBar
        route={route}
        theme={theme}
        activeDrawer={activeDrawer}
        workspaceName={workspaceName}
        workspaceSlug={session.workspaceSlug}
        memberName={session.memberName}
        iceboxCount={iceboxItems.length}
        teamCount={teamMemberCount}
        unreadNotificationsCount={unreadNotificationsCount}
        onNavigate={handleNavigate}
        onToggleTheme={handleToggleTheme}
        onToggleDrawer={(d) =>
          setActiveDrawer((prev) => (prev === d ? 'none' : d))
        }
        onOpenWorkspaceModal={() => setIsWorkspaceModalOpen(true)}
      />

      <main key={route} className="flex-1 w-full flex flex-col animate-route-in">
          {route === 'home' ? (
            <LandingPage
              onNavigate={handleNavigate}
              totalRunsStored={totalRunsStored}
            />
          ) : route === 'ai-proof' ? (
            <AiProofShowcasePage
              dbStatus={dbStatus}
              runs={proofRuns}
              totalRunsStored={totalRunsStored}
              maxRuns={maxRuns}
              remainingQuota={remainingQuota}
              isLoadingLedger={isLoadingLedger}
              ledgerError={ledgerError}
              onRefreshLedger={loadProofLedger}
              onGoToJudgeTest={() => handleNavigate('live')}
            />
          ) : isHydrating ? (
            <div
              className="flex-1 flex flex-col px-4 sm:px-8 py-5 sm:py-7 gap-6 animate-pulse"
              aria-busy="true"
              aria-label="Preparing your morning desk"
            >
              {/* Stepper skeleton */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="h-9 w-28 rounded-full bg-[#EBE6DB]" />
                  <div className="h-9 w-28 rounded-full bg-[#EBE6DB]/75" />
                  <div className="h-9 w-24 rounded-full bg-[#EBE6DB]/60" />
                </div>
                <div className="h-9 w-40 rounded-full bg-[#EBE6DB]/80" />
              </div>

              {/* Hero skeleton */}
              <div className="max-w-2xl w-full mx-auto pt-2 flex flex-col items-center gap-3">
                <div className="h-9 w-64 sm:w-80 rounded-2xl bg-[#EBE6DB]" />
                <div className="h-11 w-52 sm:w-72 rounded-2xl bg-[#E5DFD3]" />
                <div className="h-4 w-72 sm:w-96 rounded-full bg-[#EBE6DB]/80 mt-1" />
              </div>

              {/* Main workspace card skeleton */}
              <div className="max-w-2xl w-full mx-auto linen-card rounded-[22px] p-6 sm:p-8 space-y-6">
                <div className="space-y-2">
                  <div className="h-3.5 w-36 rounded-full bg-[#EBE6DB]" />
                  <div className="h-7 w-3/4 rounded-xl bg-[#E5DFD3]" />
                </div>
                <div className="h-12 w-full rounded-2xl bg-[#EBE6DB]/85" />
                <div className="flex flex-wrap gap-2">
                  <div className="h-9 w-28 rounded-full bg-[#EBE6DB]/70" />
                  <div className="h-9 w-32 rounded-full bg-[#EBE6DB]/70" />
                  <div className="h-9 w-28 rounded-full bg-[#EBE6DB]/70" />
                </div>
                <div className="pt-2 flex items-center justify-between gap-3">
                  <div className="h-4 w-44 rounded-full bg-[#EBE6DB]/70" />
                  <div className="h-11 w-40 rounded-full bg-[#E5DFD3]" />
                </div>
              </div>
            </div>
          ) : (
            <>
              {isJudgeMode && (
                <LiveAuditBannerToast
                  banner={liveAuditBanner}
                  onDismissBanner={() => setLiveAuditBanner(null)}
                />
              )}

              <SimulatorWorkspace
                step={activeStep}
                onSelectStep={setActiveStep}
                northStar={northStar}
                onSaveNorthStar={handleSaveNorthStar}
                intakeTasks={intakeTasks}
                manifestSlots={manifestSlots}
                tomorrowSlots={tomorrowSlots}
                isManifestSealed={isManifestSealed}
                isDayClosed={isDayClosed}
                onOpenCloseDayModal={() => setIsCloseDayModalOpen(true)}
                onReopenDay={() => {
                  setIsDayClosed(false);
                  showToast('Day reopened — you can continue checking off tasks', 'info');
                }}
                onOpenNotifications={() => setActiveDrawer('notifications')}
                isScanning={isScanning}
                isSyncingManifest={isSyncingManifest}
                manifestError={manifestError}
                onClearManifestError={() => setManifestError(null)}
                onAddIntakeTask={handleAddIntakeTask}
                onAssignTaskToTeammate={handleAssignTaskToTeammate}
                onRunBouncerAudit={() => void handleRunBouncerAudit()}
                onPromoteToSlot={handlePromoteToSlot}
                onRemoveFromSlot={handleRemoveFromSlot}
                onParkToIcebox={handleParkToIcebox}
                onToggleSealManifest={handleToggleSealManifest}
                onToggleSlotComplete={handleToggleSlotComplete}
                onSendLeaderSlotRevision={handleSendLeaderSlotRevision}
                onInterceptMiddayIdea={handleInterceptMiddayIdea}
                urgentMiddayAlert={urgentMiddayAlert}
                onSwapUrgentMiddayToStep2={handleSwapUrgentMiddayToStep2}
                onDismissUrgentMidday={() => setUrgentMiddayAlert(null)}
                onQueueForTomorrow={handleQueueForTomorrow}
                onRemoveTomorrowSlot={handleRemoveTomorrowSlot}
                onClaimOvertimeBounty={handleClaimOvertimeBounty}
                onLoadMessyMorning={handleLoadMessyMorning}
                isLiveAiMode={isJudgeMode}
                isDemoSandbox={isDemoSandbox}
                judgePasscode={judgePasscode}
                onJudgePasscodeChange={setJudgePasscode}
                remainingQuota={remainingQuota}
                maxRuns={maxRuns}
                dbStatus={dbStatus}
                telemetryMsg={telemetryMsg}
                teammateManifests={manifests}
                currentMemberName={session.memberName}
                currentMemberRole={session.memberRole}
                onNotify={(msg) => showToast(msg, 'info')}
                onSharpenGoalWithAi={isJudgeMode ? handleSharpenGoalWithAi : undefined}
                onQuickStartLiveRoom={!shouldPersistWorkspace ? handleQuickStartLiveRoom : undefined}
              />

              {isJudgeMode && (
                <div className="max-w-[1680px] w-full mx-auto px-4 sm:px-8 pb-12">
                  <ProofLedgerSection
                    runs={proofRuns}
                    isLoadingLedger={isLoadingLedger}
                    ledgerError={ledgerError}
                    onRetry={loadProofLedger}
                  />
                </div>
              )}
            </>
          )}
      </main>

      <SiteFooter onNavigate={handleNavigate} />

      {/* SLIDE-OVER DRAWERS FOR ICEBOX & TEAM FEED */}
      {activeDrawer !== 'none' && (
        <div
          className="fixed inset-0 z-30 flex justify-end bg-[#1A1917]/28 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveDrawer('none');
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md h-full shadow-2xl border-l border-[#E5DFD3] overflow-hidden"
          >
            {activeDrawer === 'icebox' ? (
              <IceboxPanel
                items={iceboxItems}
                busyIds={iceboxBusyIds}
                onRestoreToGate={handleRestoreFromIcebox}
                onDeletePermanently={handleDeleteIceboxItem}
                onClose={() => setActiveDrawer('none')}
              />
            ) : activeDrawer === 'notifications' ? (
              <NotificationsDrawer
                notifications={notifications}
                currentMemberName={session.memberName}
                currentMemberRole={session.memberRole}
                teammateNames={manifests
                  .map((m) => m.member_name)
                  .filter(
                    (n) =>
                      n.trim().toLowerCase() !== session.memberName.trim().toLowerCase() &&
                      n.trim().toLowerCase() !== 'you'
                  )}
                isBusy={isUpdatingNotifications}
                onMarkAllRead={handleMarkAllNotificationsRead}
                onMarkOneRead={handleMarkOneNotificationRead}
                onSendLeaderNudge={handleSendLeaderNudge}
                onAddTaskToDump={handleAddNotificationTaskToDump}
                existingDumpTitles={intakeTasks.map((t) => t.title)}
                onClose={() => setActiveDrawer('none')}
              />
            ) : (
              <TeamFeedPanel
                workspaceName={workspaceName}
                workspaceSlug={session.workspaceSlug}
                currentMemberName={session.memberName}
                currentMemberRole={session.memberRole}
                isManifestSealed={isManifestSealed}
                manifestSlots={manifestSlots}
                tomorrowCount={tomorrowSlots.length}
                iceboxCount={iceboxItems.length}
                flaggedDriftCount={flaggedDriftCount}
                manifests={manifests}
                isRefreshing={isRefreshingTeam}
                onRefreshTeam={handleRefreshTeam}
                onSimulateTeamActivity={
                  !isJudgeMode && isDemoSandbox ? handleSimulateTeamActivity : undefined
                }
                onRequestSlotRevision={handleRequestSlotRevision}
                onOpenWorkspaceModal={() => setIsWorkspaceModalOpen(true)}
                onNotify={(msg) => showToast(msg, 'info')}
                onClose={() => setActiveDrawer('none')}
              />
            )}
          </div>
        </div>
      )}

      <WorkspaceModal
        isOpen={isWorkspaceModalOpen}
        onClose={() => setIsWorkspaceModalOpen(false)}
        currentSession={session}
        currentWorkspaceName={workspaceName}
        availableRoles={Array.from(
          new Set(
            manifests
              .map((m) => m.member_role?.trim())
              .filter((r): r is string => Boolean(r && r.toLowerCase() !== 'member'))
          )
        )}
        onSubmitWorkspace={handleWorkspaceSubmit}
        onNotify={(msg) => showToast(msg, 'info')}
      />

      <CloseDayModal
        isOpen={isCloseDayModalOpen}
        onClose={() => setIsCloseDayModalOpen(false)}
        manifestSlots={manifestSlots}
        teammateManifests={manifests}
        currentMemberName={session.memberName}
        isSubmitting={isSubmittingCloseDay}
        onSubmitCloseDay={handleSubmitCloseDay}
        onDraftAiHandoff={isJudgeMode ? handleDraftAiHandoff : undefined}
      />

      <ScenarioRoleModal
        isOpen={isScenarioModalOpen}
        mode={isJudgeMode ? 'live' : 'demo'}
        initialScenarioId={pendingScenarioId ?? lastScenarioId}
        initialRole={isJudgeMode ? judgeSession.memberRole : simSession.memberRole}
        onClose={() => setIsScenarioModalOpen(false)}
        onConfirm={handleConfirmScenarioRole}
      />

      {/* FLOATING BOTTOM TOAST MICRO-INTERACTION */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] animate-[toast-in_220ms_ease-out]"
        >
          <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#1A1917] text-white border border-white/10 shadow-[0_14px_32px_rgba(26,25,23,0.24)] text-xs font-medium">
            {toast.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#2DD4BF] shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-[#FDBA74] shrink-0" />
            )}
            <span className="truncate">{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}

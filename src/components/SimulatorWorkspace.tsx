import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Moon,
  Plus,
  RotateCcw,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trophy,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { findTeammateClaim } from '../shared/overlap-detector';
import { isLeaderRole } from '../shared/role-utils';
import { MESSY_MORNING_SCENARIOS } from '../shared/simulator-engine';
import type { DailyManifestRecord, DbStatus, IntakeTask } from '../shared/types';

export interface ArmedSlot {
  id: string;
  title: string;
  score: number;
  completed: boolean;
  proofUrl?: string | null;
  proofNote?: string | null;
  completedAt?: string | null;
}

export interface SlotProofSubmission {
  completed: boolean;
  proofUrl?: string | null;
  proofNote?: string | null;
}

export type RitualStep = 1 | 2 | 3;

interface SimulatorWorkspaceProps {
  step: RitualStep;
  onSelectStep: (step: RitualStep) => void;
  northStar: string;
  onSaveNorthStar: (value: string) => Promise<boolean | void> | boolean | void;
  intakeTasks: IntakeTask[];
  manifestSlots: ArmedSlot[];
  tomorrowSlots: ArmedSlot[];
  isManifestSealed: boolean;
  isDayClosed: boolean;
  onOpenCloseDayModal: () => void;
  onReopenDay: () => void;
  onOpenNotifications: () => void;
  isScanning: boolean;
  isSyncingManifest: boolean;
  manifestError: string | null;
  onClearManifestError: () => void;
  onAddIntakeTask: (
    title: string,
    related?: { role: string; memberName?: string }
  ) => void;
  onAssignTaskToTeammate?: (payload: {
    title: string;
    targetName: string;
    targetRole: string;
  }) => void;
  onRunBouncerAudit: () => void;
  onPromoteToSlot: (task: IntakeTask) => void;
  onRemoveFromSlot: (id: string) => void;
  onParkToIcebox: (task: IntakeTask) => Promise<void> | void;
  onToggleSealManifest: () => Promise<void> | void;
  onToggleSlotComplete: (
    id: string,
    submission: SlotProofSubmission
  ) => Promise<void> | void;
  onSendLeaderSlotRevision?: (payload: {
    slotId: string;
    slotTitle: string;
    targetName: string;
    targetRole: string;
    revisionNote: string;
  }) => Promise<void> | void;
  onInterceptMiddayIdea: (title: string) => Promise<void> | void;
  urgentMiddayAlert?: { title: string; score: number; reason: string } | null;
  onSwapUrgentMiddayToStep2?: () => void;
  onDismissUrgentMidday?: () => void;
  onQueueForTomorrow: (task: IntakeTask) => Promise<void> | void;
  onRemoveTomorrowSlot: (id: string) => Promise<void> | void;
  onClaimOvertimeBounty: (task: IntakeTask) => Promise<void> | void;
  onLoadMessyMorning: (scenarioId?: string) => void;
  isLiveAiMode: boolean;
  isDemoSandbox: boolean;
  judgePasscode: string;
  onJudgePasscodeChange: (val: string) => void;
  remainingQuota: number;
  maxRuns: number;
  dbStatus: DbStatus;
  telemetryMsg: string;
  teammateManifests?: DailyManifestRecord[];
  currentMemberName?: string;
  currentMemberRole?: string;
  onNotify?: (msg: string) => void;
  onSharpenGoalWithAi?: (
    draft: string
  ) => Promise<{ sharpenedGoal: string; reason: string } | null>;
  onQuickStartLiveRoom?: () => Promise<void> | void;
}

const STARTER_CHIPS = [
  { id: 'saas-checkout', label: 'SaaS Launch' },
  { id: 'coffee-popup', label: 'Coffee Pop-Up' },
  { id: 'creator-cohort', label: 'Course Launch' },
];

export function SimulatorWorkspace({
  step,
  onSelectStep,
  northStar,
  onSaveNorthStar,
  intakeTasks,
  manifestSlots,
  tomorrowSlots,
  isManifestSealed,
  isDayClosed,
  onOpenCloseDayModal,
  onReopenDay,
  onOpenNotifications,
  isScanning,
  isSyncingManifest,
  manifestError,
  onClearManifestError,
  onAddIntakeTask,
  onAssignTaskToTeammate,
  onRunBouncerAudit,
  onPromoteToSlot,
  onRemoveFromSlot,
  onParkToIcebox,
  onToggleSealManifest,
  onToggleSlotComplete,
  onSendLeaderSlotRevision,
  onInterceptMiddayIdea,
  urgentMiddayAlert = null,
  onSwapUrgentMiddayToStep2,
  onDismissUrgentMidday,
  onQueueForTomorrow,
  onRemoveTomorrowSlot,
  onClaimOvertimeBounty,
  onLoadMessyMorning,
  isLiveAiMode,
  isDemoSandbox,
  judgePasscode,
  onJudgePasscodeChange,
  remainingQuota,
  maxRuns,
  dbStatus,
  telemetryMsg,
  teammateManifests = [],
  currentMemberName = 'You',
  currentMemberRole = 'MEMBER',
  onNotify,
  onSharpenGoalWithAi,
}: SimulatorWorkspaceProps) {
  const [isSharpening, setIsSharpening] = useState(false);
  const [goalDraft, setGoalDraft] = useState(northStar);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [newTaskText, setNewTaskText] = useState('');
  const [selectedTargetKey, setSelectedTargetKey] = useState('');
  const [middayText, setMiddayText] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [showBouncedAccordion, setShowBouncedAccordion] = useState(false);

  const [provingSlotId, setProvingSlotId] = useState<string | null>(null);
  const [proofFormMode, setProofFormMode] = useState<'done' | 'revision'>('done');
  const [revisionTargetKey, setRevisionTargetKey] = useState('');
  const [proofUrlDraft, setProofUrlDraft] = useState('');
  const [proofNoteDraft, setProofNoteDraft] = useState('');
  const [proofFormError, setProofFormError] = useState<string | null>(null);

  useEffect(() => {
    setGoalDraft(northStar);
    setGoalError(null);
  }, [northStar]);

  const coreSlots = useMemo(() => manifestSlots.slice(0, 3), [manifestSlots]);
  const bonusSlot = manifestSlots[3] ?? null;
  const isDayCleared =
    isManifestSealed && coreSlots.length === 3 && coreSlots.every((s) => s.completed);

  const slotIndexById = useMemo(() => {
    const map = new Map<string, number>();
    manifestSlots.forEach((s, idx) => map.set(s.id, idx + 1));
    return map;
  }, [manifestSlots]);

  const tomorrowTitles = useMemo(
    () => new Set(tomorrowSlots.map((s) => s.title.trim().toLowerCase())),
    [tomorrowSlots]
  );

  const normalizedMyRole = (currentMemberRole || 'MEMBER').trim().toUpperCase();

  const isTaskOwnedByMyRole = (task: IntakeTask) =>
    Boolean(task.ownerRole && task.ownerRole.trim().toUpperCase() === normalizedMyRole);

  const alignedTasks = useMemo(() => {
    const filtered = intakeTasks.filter((t) => t.category === 'ALIGNED');
    return [...filtered].sort((a, b) => {
      const aMine = a.ownerRole?.trim().toUpperCase() === normalizedMyRole ? 2 : !a.ownerRole ? 1 : 0;
      const bMine = b.ownerRole?.trim().toUpperCase() === normalizedMyRole ? 2 : !b.ownerRole ? 1 : 0;
      if (bMine !== aMine) return bMine - aMine;
      return (b.score ?? 0) - (a.score ?? 0);
    });
  }, [intakeTasks, normalizedMyRole]);
  const driftTasks = useMemo(
    () => intakeTasks.filter((t) => t.category === 'SCOPE_CREEP' || t.category === 'BUSYWORK'),
    [intakeTasks]
  );
  const unauditedTasks = useMemo(
    () => intakeTasks.filter((t) => !t.audited || t.category === 'UNAUDITED'),
    [intakeTasks]
  );
  const hasAudited = intakeTasks.length > 0 && unauditedTasks.length === 0;

  const remainingAlignedOverflow = useMemo(() => {
    const usedIds = new Set(manifestSlots.map((s) => s.id));
    const usedTitles = new Set(manifestSlots.map((s) => s.title.trim().toLowerCase()));
    return alignedTasks.filter(
      (t) => !usedIds.has(t.id) && !usedTitles.has(t.title.trim().toLowerCase())
    );
  }, [alignedTasks, manifestSlots]);

  const handleGoalContinue = async (e: FormEvent) => {
    e.preventDefault();
    if (isGoalReadOnly) {
      onSelectStep(2);
      return;
    }
    const trimmed = goalDraft.trim();
    if (!trimmed) {
      setGoalError('Write one clear Weekly Goal before moving to Step 2.');
      return;
    }
    setGoalError(null);
    const saved = await onSaveNorthStar(trimmed);
    if (saved === false) return;
    onSelectStep(2);
  };

  const handleSharpenGoal = async () => {
    const draft = goalDraft.trim();
    if (!onSharpenGoalWithAi || !draft || isSharpening) return;
    setIsSharpening(true);
    try {
      const result = await onSharpenGoalWithAi(draft);
      if (result?.sharpenedGoal) {
        setGoalDraft(result.sharpenedGoal.slice(0, 220));
        setGoalError(null);
        onNotify?.(`✨ AI sharpened your goal — ${result.reason}`);
      }
    } finally {
      setIsSharpening(false);
    }
  };

  const handlePickAiTop3 = () => {
    if (isManifestSealed) return;
    const open = 3 - coreSlots.length;
    if (open <= 0) return;
    const available = alignedTasks.filter((t) => !slotIndexById.has(t.id));
    const recommended = available.filter((t) => t.recommendedForToday);
    const byScore = [...available].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    const picks = (recommended.length > 0 ? recommended : byScore).slice(0, open);
    picks.forEach((t) => onPromoteToSlot(t));
    if (picks.length > 0) {
      onNotify?.(`✨ Picked ${picks.length} task${picks.length === 1 ? '' : 's'} for Today.`);
    }
  };

  const isTeamLeader = useMemo(
    () => isLeaderRole(currentMemberRole),
    [currentMemberRole]
  );
  const isGoalReadOnly = !isDemoSandbox && !isTeamLeader;

  const availableTeammates = useMemo(() => {
    const self = currentMemberName.trim().toLowerCase();
    return teammateManifests.filter(
      (m) =>
        m.member_name.trim().toLowerCase() !== self &&
        m.member_name.trim().toLowerCase() !== 'you'
    );
  }, [teammateManifests, currentMemberName]);

  const selectedTeammate = useMemo(
    () =>
      availableTeammates.find(
        (m) => `${m.member_name}::${m.member_role}` === selectedTargetKey
      ) ?? null,
    [availableTeammates, selectedTargetKey]
  );

  useEffect(() => {
    if (selectedTargetKey && !selectedTeammate) {
      setSelectedTargetKey('');
    }
  }, [selectedTargetKey, selectedTeammate]);

  const handleAddTaskSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    if (isTeamLeader && selectedTeammate && onAssignTaskToTeammate) {
      onAssignTaskToTeammate({
        title: trimmed,
        targetName: selectedTeammate.member_name,
        targetRole: selectedTeammate.member_role,
      });
      setNewTaskText('');
      return;
    }
    onAddIntakeTask(
      trimmed,
      !isTeamLeader && selectedTeammate
        ? {
            role: selectedTeammate.member_role,
            memberName: selectedTeammate.member_name,
          }
        : undefined
    );
    setNewTaskText('');
  };

  const handleMiddaySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = middayText.trim();
    if (!trimmed) return;
    await onInterceptMiddayIdea(trimmed);
    setMiddayText('');
  };

  const openProofForm = (slot: ArmedSlot) => {
    setProvingSlotId(slot.id);
    setProofFormMode('done');
    // Pre-select the most relevant teammate if user switches to Request Revision / Flag Bug
    if (availableTeammates.length > 0) {
      const claim = findTeammateClaim(slot.title, teammateManifests, currentMemberName);
      const matched = claim
        ? availableTeammates.find(
            (m) => m.member_name.trim().toLowerCase() === claim.teammateName.trim().toLowerCase()
          )
        : null;
      const defaultTarget = matched ?? availableTeammates[0];
      setRevisionTargetKey(`${defaultTarget.member_name}::${defaultTarget.member_role}`);
    } else {
      setRevisionTargetKey('');
    }
    setProofUrlDraft(slot.proofUrl ?? '');
    setProofNoteDraft(
      slot.proofNote && !slot.proofNote.startsWith('Waiting revision') ? slot.proofNote : ''
    );
    setProofFormError(null);
  };

  const handleSubmitSlotProof = async (e: FormEvent, slot: ArmedSlot) => {
    e.preventDefault();
    const trimmedUrl = proofUrlDraft.trim();
    const trimmedNote = proofNoteDraft.trim();

    if (proofFormMode === 'revision' && onSendLeaderSlotRevision) {
      if (!trimmedNote) {
        setProofFormError('Write a short revision note so your teammate knows what to fix.');
        return;
      }
      const target =
        availableTeammates.find(
          (m) => `${m.member_name}::${m.member_role}` === revisionTargetKey
        ) ?? availableTeammates[0];
      if (!target) {
        setProofFormError('Pick a teammate to send this revision to.');
        return;
      }
      setProofFormError(null);
      await onSendLeaderSlotRevision({
        slotId: slot.id,
        slotTitle: slot.title,
        targetName: target.member_name,
        targetRole: target.member_role,
        revisionNote: trimmedNote,
      });
      setProvingSlotId(null);
      setProofUrlDraft('');
      setProofNoteDraft('');
      return;
    }

    if (!trimmedUrl && !trimmedNote) {
      setProofFormError('Add a proof link (PR, photo, receipt) or a 1-line note.');
      return;
    }
    if (trimmedUrl && !/^https?:\/\/\S+$/i.test(trimmedUrl)) {
      setProofFormError('Proof link must start with https:// or http://');
      return;
    }
    setProofFormError(null);
    await onToggleSlotComplete(slot.id, {
      completed: true,
      proofUrl: trimmedUrl || null,
      proofNote: trimmedNote || null,
    });
    setProvingSlotId(null);
    setProofUrlDraft('');
    setProofNoteDraft('');
  };

  const handleToggleAlignedPick = (task: IntakeTask) => {
    if (isManifestSealed) return;
    if (slotIndexById.has(task.id)) {
      onRemoveFromSlot(task.id);
    } else {
      if (!isTaskOwnedByMyRole(task)) {
        const claim = findTeammateClaim(task.title, teammateManifests, currentMemberName);
        if (claim && onNotify) {
          onNotify(
            claim.completed
              ? `Heads up: ${claim.teammateName} (${claim.teammateRole}) already finished related work.`
              : `Heads up: ${claim.teammateName} (${claim.teammateRole}) is already on related work.`
          );
        }
      }
      onPromoteToSlot(task);
    }
  };

  return (
    <div className="w-full max-w-[1680px] mx-auto flex-1 flex flex-col justify-between px-4 sm:px-8 py-6 sm:py-8 gap-6">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(320px,32%)_1fr] gap-6 lg:gap-8 items-stretch">
        {/* LEFT 30% SATURATED TERRACOTTA BRAND ANCHOR */}
        <aside className="rounded-2xl bg-[var(--brand-surface)] text-[#faf7f2] p-6 sm:p-7 flex flex-col justify-between gap-6 lg:sticky lg:top-20 shadow-sm transition-colors">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl font-extrabold tracking-[-0.025em] leading-[1.15] text-[#faf7f2]">
                {isLiveAiMode ? 'Live AI Workspace' : 'Interactive Demo'}
              </h1>
              <span className="font-tabular text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#faf7f2]/15 text-[#faf7f2] border border-[#faf7f2]/25">
                {currentMemberRole}
              </span>
            </div>

            {/* Active Weekly Goal anchored on Terracotta */}
            <div className="rounded-xl bg-[#1d1512]/18 border border-[#faf7f2]/20 p-4 space-y-1.5">
              <div className="font-tabular text-[10px] uppercase tracking-wider text-[#faf7f2]/75">
                Weekly Goal Anchor
              </div>
              <p className="text-sm font-semibold leading-snug text-[#faf7f2] break-words">
                {northStar.trim() || 'No weekly goal set yet — define one in Step 1.'}
              </p>
              <div className="pt-1 font-tabular text-[11px] text-[#faf7f2]/85 flex items-center justify-between">
                <span>{manifestSlots.length} / 3 locked</span>
                <span>{manifestSlots.filter((s) => s.completed).length} shipped</span>
              </div>
            </div>

            {/* VERTICAL 3-STEP RITUAL STEPPER */}
            <nav
              className="flex flex-col gap-2"
              role="tablist"
              aria-label="Morning ritual steps"
            >
              {(
                [
                  { num: 1 as const, label: 'Your Goal', done: Boolean(northStar.trim()) },
                  { num: 2 as const, label: 'Dump & Sort', done: hasAudited },
                  { num: 3 as const, label: "Today's 3", done: isDayCleared },
                ] as const
              ).map((s) => (
                <button
                  key={s.num}
                  type="button"
                  role="tab"
                  aria-selected={step === s.num}
                  onClick={() => onSelectStep(s.num)}
                  className={`w-full flex items-center justify-between gap-3 text-sm font-semibold px-3.5 py-2.5 min-h-[44px] rounded-xl border transition-all text-left ${
                    step === s.num
                      ? 'bg-[#faf7f2] text-[#1d1512] border-[#faf7f2] shadow-sm'
                      : 'bg-[#faf7f2]/10 border-[#faf7f2]/20 text-[#faf7f2] hover:bg-[#faf7f2]/18'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <span
                      className={`w-6 h-6 rounded-md font-tabular text-xs font-bold flex items-center justify-center shrink-0 ${
                        s.done
                          ? 'bg-[#15803d] text-white'
                          : step === s.num
                          ? 'bg-[var(--brand-primary)] text-[#faf7f2]'
                          : 'bg-[#faf7f2]/20 text-[#faf7f2]'
                      }`}
                    >
                      {s.done ? <Check className="w-3.5 h-3.5" /> : s.num}
                    </span>
                    <span>{s.label}</span>
                  </span>
                </button>
              ))}
            </nav>
          </div>

          <div className="pt-4 border-t border-[#faf7f2]/20 space-y-3">
            <p className="text-xs text-[#faf7f2]/85 leading-relaxed">
              {step === 1 && 'Anchor your week to one measurable Weekly Goal.'}
              {step === 2 && 'Dump morning tasks and let the AI Bouncer separate real progress from busywork.'}
              {step === 3 &&
                (isDayCleared
                  ? 'All 3 focus tasks finished. Queue tomorrow or claim one optional bonus.'
                  : isManifestSealed
                  ? 'Your top 3 are locked. Check off tasks with a quick completion note.'
                  : 'Lock up to 3 aligned tasks to start your focus day.')}
            </p>
            <button
              type="button"
              onClick={() => onLoadMessyMorning()}
              className="w-full min-h-[42px] px-4 py-2 rounded-full bg-[#faf7f2] text-[#1d1512] text-xs font-bold inline-flex items-center justify-center gap-2 hover:bg-white transition-colors"
            >
              <Sparkles className="w-4 h-4 shrink-0 text-[var(--brand-primary)]" />
              <span>Try Example Morning</span>
            </button>
          </div>
        </aside>

        {/* RIGHT 70% CALM BONE-PAPER WORKBENCH */}
        <div className="space-y-6 min-w-0">

        {manifestError && (
          <div
            role="alert"
            className="w-full flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-[#C2410C]/8 border border-[#C2410C]/25 text-xs text-[#9A3412]"
          >
            <span className="break-words">{manifestError}</span>
            <button
              type="button"
              onClick={onClearManifestError}
              className="font-tabular text-[11px] font-medium underline shrink-0 min-h-[44px] sm:min-h-0 px-2 inline-flex items-center"
            >
              Dismiss
            </button>
          </div>
        )}

        {isLiveAiMode && (
          <div className="w-full flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-2xl bg-white/85 border border-[#E85226]/25 shadow-[0_2px_10px_-6px_rgba(26,25,23,0.12)]">
            <div className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-3.5 h-3.5 text-[#E85226] shrink-0" />
              <span className="font-tabular text-[11px] uppercase tracking-wider font-semibold text-[#1A1917] shrink-0">
                Access Passcode
              </span>
              <span
                className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full font-tabular text-[10px] font-medium ${
                  judgePasscode.trim()
                    ? 'bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]'
                    : 'bg-[#FFF7ED] text-[#9A3412] border border-[#FED7AA]'
                }`}
              >
                {judgePasscode.trim() ? 'Ready for Live AI' : 'Required for Live AI'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 pl-3 pr-1 py-1 rounded-full bg-[#FAF8F4] border border-[#E5DFD3] focus-within:border-[#E85226]">
              <input
                type={showPasscode ? 'text' : 'password'}
                autoComplete="off"
                aria-label="Access Passcode"
                value={judgePasscode}
                onChange={(e) => onJudgePasscodeChange(e.target.value)}
                placeholder="Enter passcode once..."
                className="w-40 sm:w-48 bg-transparent border-none outline-none font-tabular text-[12px] text-[#1A1917] placeholder:text-[#9A9488]"
              />
              <button
                type="button"
                onClick={() => setShowPasscode((p) => !p)}
                aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                className="w-11 h-11 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-[#5C5851] hover:text-[#1A1917]"
              >
                {showPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STEP 1: YOUR 1 GOAL THIS WEEK                                */}
        {/* ============================================================ */}
        {step === 1 && (
          <section className="w-full linen-card rounded-[22px] p-6 sm:p-8 space-y-6">
            <div className="space-y-1">
              <div className="font-tabular text-[11px] uppercase tracking-wider text-[#E85226]">
                Step 1 of 3 · Weekly Goal
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#1A1917]">
                What’s the ONE thing that matters this week?
              </h2>
            </div>

            <form onSubmit={(e) => void handleGoalContinue(e)} className="space-y-4">
              <div className="space-y-1.5">
                {isGoalReadOnly ? (
                  <div className="flex items-center justify-between gap-2 text-xs text-[#5C5851]">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Lock className="w-3.5 h-3.5 text-[#E85226]" />
                      Team Room Goal · Set by Team Leader
                    </span>
                  </div>
                ) : (
                  isLiveAiMode &&
                  onSharpenGoalWithAi && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleSharpenGoal()}
                        disabled={!goalDraft.trim() || isSharpening}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-full text-[12.5px] font-semibold border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5] disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors"
                      >
                        {isSharpening ? 'Sharpening…' : '✨ Sharpen with AI'}
                      </button>
                    </div>
                  )
                )}
                <input
                  type="text"
                  aria-label="Weekly Goal"
                  readOnly={isGoalReadOnly}
                  value={goalDraft}
                  onChange={(e) => {
                    if (isGoalReadOnly) return;
                    setGoalDraft(e.target.value);
                    if (goalError) setGoalError(null);
                  }}
                  maxLength={220}
                  placeholder="e.g. Open our weekend coffee pop-up with 100 paying customers"
                  className={`w-full px-4 py-3.5 rounded-2xl border text-[15px] transition-colors ${
                    isGoalReadOnly
                      ? 'bg-[#F5F2EB] border-[#E5DFD3] text-[#3E3B36] cursor-default'
                      : 'bg-white border-[#E5DFD3] focus:border-[#1A1917] text-[#1A1917] placeholder:text-[#9A9488]'
                  }`}
                />
                {goalError && (
                  <p role="alert" className="text-xs text-[#C2410C]">
                    {goalError}
                  </p>
                )}
              </div>

              {isGoalReadOnly ? (
                <p className="text-xs text-[#5C5851]">
                  Only the Team Leader can edit this Team Room&apos;s Weekly Goal. Continue to Step 2 to dump and audit your tasks against it.
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs text-[#5C5851]">Or pick an example scenario to try right away:</div>
                  <div className="flex flex-wrap gap-2">
                    {STARTER_CHIPS.map((chip) => {
                      const scenario = MESSY_MORNING_SCENARIOS.find((s) => s.id === chip.id);
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => onLoadMessyMorning(chip.id)}
                          title={scenario?.weeklyObjective}
                          className="paper-btn-ghost text-xs font-medium px-3.5 py-2 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3 h-3 text-[#E85226]" />
                          <span>{chip.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#5C5851]">
                  Takes 30 seconds · protects your whole day
                </span>
                <button
                  type="submit"
                  className="paper-btn-primary text-[13.5px] font-semibold px-6 py-3 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-2"
                >
                  <span>{isGoalReadOnly ? 'Continue: Dump Tasks' : 'Next: Dump Tasks'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          </section>
        )}

        {/* ============================================================ */}
        {/* STEP 2: DUMP & SORT WITH AI BOUNCER                          */}
        {/* ============================================================ */}
        {step === 2 && (
          <section className="w-full space-y-4">
            {/* Compact Goal Pill Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl linen-well">
              <div className="flex items-center gap-2 min-w-0 text-xs sm:text-[13px] text-[#3E3B36]">
                <span className="font-tabular text-[10.5px] uppercase tracking-wider text-[#E85226] shrink-0">
                  Goal
                </span>
                <span className="truncate font-medium text-[#1A1917]">
                  {northStar.trim() || 'No weekly goal set yet'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSelectStep(1)}
                className="text-xs font-medium text-[#5C5851] hover:text-[#1A1917] inline-flex items-center gap-1 shrink-0 min-h-[44px] sm:min-h-0 px-2"
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </button>
            </div>

            {/* Add Task + Sort with AI Bouncer Card */}
            <div className="linen-card rounded-[22px] overflow-hidden">
              {isScanning && (
                <div className="h-1 w-full bg-[#EBE6DB] overflow-hidden">
                  <div className="h-full w-1/3 bg-[#E85226] animate-hw-scan" />
                </div>
              )}

              {/* Input Row */}
              <div className="p-4 sm:p-5 border-b border-[#E5DFD3] space-y-3">
                <form onSubmit={handleAddTaskSubmit} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto px-3.5 py-2.5 rounded-full bg-white border border-[#E5DFD3] focus-within:border-[#1A1917] transition-colors">
                    <Plus className="w-4 h-4 text-[#5C5851] shrink-0" />
                    <input
                      type="text"
                      aria-label="Add a morning task"
                      value={newTaskText}
                      onChange={(e) => setNewTaskText(e.target.value)}
                      maxLength={240}
                      placeholder={
                        isTeamLeader && selectedTeammate
                          ? `Assign a task to ${selectedTeammate.member_name} (${selectedTeammate.member_role})...`
                          : !isTeamLeader && selectedTeammate
                          ? `Add your ${currentMemberRole} task related to ${selectedTeammate.member_role}...`
                          : 'Add a task on your mind this morning...'
                      }
                      className="flex-1 min-w-0 bg-transparent border-none outline-none text-sm text-[#1A1917] placeholder:text-[#9A9488]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!newTaskText.trim()}
                    className={`text-xs font-semibold px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-full disabled:opacity-45 shrink-0 transition-colors ${
                      isTeamLeader && selectedTeammate
                        ? 'paper-btn-primary'
                        : 'paper-btn-ghost'
                    }`}
                  >
                    {isTeamLeader && selectedTeammate
                      ? `Assign to ${selectedTeammate.member_role}`
                      : 'Add Task'}
                  </button>
                </form>

                {/* Role-Aware Task Target Bar: Team Leader assigns to roles; Specialists link related roles */}
                {availableTeammates.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="font-tabular text-[10.5px] uppercase tracking-wider text-[#5C5851] mr-1">
                      {isTeamLeader ? 'Assign to:' : 'Related role:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedTargetKey('')}
                      className={`text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors ${
                        !selectedTargetKey
                          ? 'bg-[#1A1917] text-white border-[#1A1917]'
                          : 'bg-white text-[#5C5851] border-[#E5DFD3] hover:border-[#CFC7B7] hover:text-[#1A1917]'
                      }`}
                    >
                      {isTeamLeader ? `My Plan (${currentMemberRole})` : 'Just my role'}
                    </button>
                    {availableTeammates.map((m) => {
                      const key = `${m.member_name}::${m.member_role}`;
                      const isActive = selectedTargetKey === key;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedTargetKey(isActive ? '' : key)}
                          className={`text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors ${
                            isActive
                              ? isTeamLeader
                                ? 'bg-[#D9481E] text-white border-[#D9481E]'
                                : 'bg-[#0F766E] text-white border-[#0F766E]'
                              : 'bg-white text-[#3A3732] border-[#E5DFD3] hover:border-[#CFC7B7]'
                          }`}
                        >
                          {isTeamLeader
                            ? `${m.member_name} · ${m.member_role}`
                            : m.member_role}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Action Bar: Judge Passcode (when /proof) + Sort with AI Bouncer */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="text-xs text-[#5C5851]">
                    {intakeTasks.length === 0
                      ? 'Add 3–8 morning tasks, or click Try Example Morning above.'
                      : hasAudited
                      ? `${alignedTasks.length} fit your goal · ${driftTasks.length} flagged "Not Today"`
                      : `${intakeTasks.length} ${intakeTasks.length === 1 ? 'task' : 'tasks'} ready to sort`}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        isScanning ||
                        intakeTasks.length === 0 ||
                        (isLiveAiMode && !judgePasscode.trim())
                      }
                      title={
                        isLiveAiMode && !judgePasscode.trim()
                          ? 'Enter the Access Passcode in the bar above to enable Live AI'
                          : undefined
                      }
                      onClick={onRunBouncerAudit}
                      className="paper-btn-spark text-[13px] font-semibold px-5 py-2 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5 disabled:opacity-45"
                    >
                      {isScanning ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{isLiveAiMode ? 'Asking Live AI...' : 'Sorting...'}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {isLiveAiMode
                              ? judgePasscode.trim()
                                ? 'Run Live AI Audit'
                                : 'Enter Passcode for Live AI'
                              : 'Sort with AI Bouncer'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Bounded Scrollable Task List */}
              <div className="max-h-[340px] overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
                {intakeTasks.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <p className="text-sm font-medium text-[#3E3B36]">Your morning list is empty.</p>
                    <p className="text-xs text-[#5C5851]">
                      Type a few tasks above or click <strong>Try Example Morning</strong> to see the Bouncer in action.
                    </p>
                  </div>
                ) : !hasAudited ? (
                  <div className="space-y-2">
                    {intakeTasks.map((task) => (
                      <div
                        key={task.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-white/90 border border-[#E5DFD3]"
                      >
                        <div className="min-w-0 space-y-1">
                          <span className="text-sm text-[#1A1917] break-words block">{task.title}</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isTaskOwnedByMyRole(task) && (
                              <span className="inline-flex items-center gap-1 font-tabular text-[10px] px-2 py-0.5 rounded-full bg-[#1A1917] text-white">
                                ★ For {currentMemberRole}
                              </span>
                            )}
                            {task.relatedRole && (
                              <span className="inline-flex items-center gap-1 font-tabular text-[10px] px-2 py-0.5 rounded-full bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/25">
                                ↳ Related to {task.relatedRole}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onParkToIcebox(task)}
                          title="Move to Icebox"
                          aria-label={`Park ${task.title} in Icebox`}
                          className="w-11 h-11 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-[#5C5851] hover:text-[#C2410C] hover:bg-[#C2410C]/8 shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    {/* FITS YOUR GOAL (Clickable Top-3 Picker) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-tabular text-[11px] uppercase tracking-wider text-[#0F766E]">
                          Fits Your Goal · Tap up to 3 for Today ({coreSlots.length}/3 picked)
                        </span>
                        {!isManifestSealed && alignedTasks.length > 0 && (
                          <button
                            type="button"
                            onClick={handlePickAiTop3}
                            disabled={coreSlots.length >= 3}
                            className="min-h-[32px] px-3 py-1 rounded-full text-[12px] font-semibold border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5] disabled:opacity-50 disabled:cursor-not-allowed shrink-0 transition-colors"
                          >
                            ✨ Pick AI Top 3
                          </button>
                        )}
                      </div>

                      {alignedTasks.map((task) => {
                        const pickedOrder = slotIndexById.get(task.id);
                        const isPicked = Boolean(pickedOrder);
                        const slotsFull = coreSlots.length >= 3 && !isPicked;
                        const claim = findTeammateClaim(
                          task.title,
                          teammateManifests,
                          currentMemberName
                        );

                        return (
                          <div
                            key={task.id}
                            onClick={() => !slotsFull && handleToggleAlignedPick(task)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if ((e.key === 'Enter' || e.key === ' ') && !slotsFull) {
                                e.preventDefault();
                                handleToggleAlignedPick(task);
                              }
                            }}
                            className={`px-4 py-3.5 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                              isPicked
                                ? 'bg-[#0F766E]/8 border-[#0F766E]/35 shadow-[0_4px_14px_rgba(15,118,110,0.08)]'
                                : slotsFull
                                ? 'bg-white/60 border-[#E5DFD3] opacity-65 cursor-not-allowed'
                                : 'bg-white/90 border-[#E5DFD3] hover:border-[#0F766E]/45 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <span
                                className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 font-tabular text-[11px] border ${
                                  isPicked
                                    ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                    : 'bg-white border-[#CFC7B7] text-transparent'
                                }`}
                              >
                                {isPicked ? pickedOrder : '·'}
                              </span>
                              <div className="min-w-0 space-y-1">
                                <p className="text-sm font-medium text-[#1A1917] break-words">
                                  {task.title}
                                </p>
                                {task.diagnosis && (
                                  <p className="text-xs text-[#5C5851] leading-relaxed break-words line-clamp-3">
                                    {task.diagnosis}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {task.recommendedForToday && (
                                    <span className="inline-flex items-center font-tabular text-[10.5px] px-2.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">
                                      ✨ AI Pick
                                    </span>
                                  )}
                                  {task.aiOverlapWith && (
                                    <span className="inline-flex items-center font-tabular text-[10.5px] px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
                                      AI Overlap: {task.aiOverlapWith}
                                    </span>
                                  )}
                                  {task.suggestedOwnerRole && (
                                    <span className="inline-flex items-center font-tabular text-[10.5px] px-2.5 py-0.5 rounded-full bg-[#F3EFE6] text-[#5C5851] border border-[#E5DFD3]">
                                      Role: {task.suggestedOwnerRole}
                                    </span>
                                  )}
                                  {isTaskOwnedByMyRole(task) && (
                                    <div className="inline-flex items-center gap-1 font-tabular text-[10.5px] px-2.5 py-0.5 rounded-full bg-[#1A1917] text-white">
                                      <span>★ For Your Role ({currentMemberRole})</span>
                                    </div>
                                  )}
                                  {task.relatedRole && (
                                    <div className="inline-flex items-center gap-1.5 font-tabular text-[10.5px] px-2.5 py-0.5 rounded-full border bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25">
                                      <span>
                                        ↳ Related to {task.relatedMemberName ? `${task.relatedMemberName} (${task.relatedRole})` : task.relatedRole}
                                      </span>
                                    </div>
                                  )}
                                  {claim && (
                                    <div
                                      className={`inline-flex items-center gap-1.5 font-tabular text-[10.5px] px-2.5 py-0.5 rounded-full border ${
                                        isTaskOwnedByMyRole(task)
                                          ? 'bg-[#0F766E]/8 text-[#0F766E] border-[#0F766E]/20'
                                          : claim.completed
                                          ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                                          : 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
                                      }`}
                                    >
                                      <Users className="w-3 h-3 shrink-0" />
                                      <span className="truncate max-w-[340px]">
                                        {isTaskOwnedByMyRole(task)
                                          ? `Syncs with ${claim.teammateName} (${claim.teammateRole})`
                                          : claim.completed
                                          ? `Done by ${claim.teammateName} (${claim.teammateRole})`
                                          : `Taken / Related: ${claim.teammateName} (${claim.teammateRole})`}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            <span className="font-tabular text-[11px] px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/25 shrink-0">
                              {task.score ?? 90}% fit
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* NOT TODAY — COLLAPSIBLE DISTRACTIONS ACCORDION */}
                    {driftTasks.length > 0 && (
                      <div className="rounded-2xl bg-[#EBE6DB]/60 border border-[#E5DFD3] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setShowBouncedAccordion((p) => !p)}
                          className="w-full px-4 py-3 min-h-[44px] flex items-center justify-between gap-2 text-left text-xs font-medium text-[#5C5851] hover:text-[#1A1917]"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Snowflake className="w-3.5 h-3.5 text-[#E85226] shrink-0" />
                            <span>
                              <strong>{driftTasks.length}</strong> distractions said “Not Today” (will park in Icebox)
                            </span>
                          </span>
                          {showBouncedAccordion ? (
                            <ChevronUp className="w-4 h-4 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 shrink-0" />
                          )}
                        </button>

                        {showBouncedAccordion && (
                          <div className="divide-y divide-[#E5DFD3] border-t border-[#E5DFD3] bg-white/55">
                            {driftTasks.map((task) => (
                              <div
                                key={task.id}
                                className="px-4 py-3 flex items-start justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-xs sm:text-sm font-medium text-[#3E3B36] line-through decoration-[#CFC7B7] break-words">
                                    {task.title}
                                  </p>
                                  {task.diagnosis && (
                                    <p className="text-xs text-[#5C5851] break-words line-clamp-3">{task.diagnosis}</p>
                                  )}
                                </div>
                                <span className="font-tabular text-[10.5px] px-2 py-0.5 rounded-full bg-[#C2410C]/10 text-[#C2410C] border border-[#C2410C]/20 shrink-0">
                                  {task.score ?? 15}% · {task.category === 'SCOPE_CREEP' ? 'Off-Goal' : 'Busywork'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Step 2 Footer Navigation */}
              <div className="px-4 sm:px-5 py-3.5 bg-[#F6F3EC]/80 border-t border-[#E5DFD3] flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onSelectStep(1)}
                  className="text-xs font-medium text-[#5C5851] hover:text-[#1A1917] inline-flex items-center gap-1 min-h-[44px] sm:min-h-0 px-2"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Goal</span>
                </button>

                <div className="flex items-center gap-3">
                  <span className="font-tabular text-xs text-[#5C5851]">
                    {coreSlots.length} / 3 picked
                  </span>
                  <button
                    type="button"
                    disabled={coreSlots.length === 0}
                    onClick={() => onSelectStep(3)}
                    className="paper-btn-primary text-[13px] font-semibold px-5 py-2.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <span>Continue to Today’s 3</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ============================================================ */}
        {/* STEP 3: TODAY'S 3 FOCUS CARDS + HYBRID DUAL-EXIT             */}
        {/* ============================================================ */}
        {step === 3 && (
          <section className="space-y-5">
            {/* DAY CLEARED CELEBRATION BANNER */}
            {isDayCleared && (
              <div className="px-5 py-4 rounded-[20px] bg-[#0F766E]/10 border border-[#0F766E]/28 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-full bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                    <Trophy className="w-5 h-5" />
                  </span>
                  <div>
                    <div className="font-tabular text-[11px] uppercase tracking-wider text-[#0F766E] font-medium">
                      All Done · 3/3 Completed
                    </div>
                    <p className="text-sm font-medium text-[#1A1917]">
                      You finished everything that mattered today. Queue extra tasks for tomorrow or claim 1 bonus.
                    </p>
                  </div>
                </div>
                {tomorrowSlots.length > 0 && (
                  <span className="font-tabular text-[11px] px-3 py-1 rounded-full bg-white border border-[#0F766E]/25 text-[#0F766E]">
                    TOMORROW: {tomorrowSlots.length}/3 QUEUED
                  </span>
                )}
              </div>
            )}

            {/* 3 SERENE FROSTED LINEN GLASS FOCUS CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[0, 1, 2].map((idx) => {
                const slot = coreSlots[idx];
                const slotNum = `0${idx + 1}`;

                if (!slot) {
                  return (
                    <button
                      key={slotNum}
                      type="button"
                      onClick={() => onSelectStep(2)}
                      className="rounded-2xl p-6 min-h-[228px] border border-dashed border-[var(--border-hover)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] backdrop-blur-md flex flex-col justify-between text-left transition-all duration-150 hover:-translate-y-0.5"
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] font-tabular text-xs font-semibold text-[var(--ink-body)] flex items-center justify-center">
                          {slotNum}
                        </span>
                        <span className="font-tabular text-[10.5px] text-[var(--ink-muted)]">OPEN SLOT</span>
                      </div>
                      <p className="text-sm text-[var(--ink-muted)]">
                        Pick an aligned task from Step 2 to fill Slot {slotNum}.
                      </p>
                      <span className="text-xs font-semibold text-[var(--ink-primary)]">← Back to Dump &amp; Sort</span>
                    </button>
                  );
                }

                return (
                  <div
                    key={slot.id}
                    className={`linen-card rounded-[20px] p-6 min-h-[228px] flex flex-col justify-between gap-4 ${
                      slot.completed ? 'border-[#0F766E]/35 bg-[#0F766E]/[0.04]' : ''
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`w-9 h-9 rounded-xl font-tabular text-xs flex items-center justify-center border ${
                            slot.completed
                              ? 'bg-[#0F766E] border-[#0F766E] text-white'
                              : 'bg-[#F6F3EC] border-[#E5DFD3] text-[#1A1917]'
                          }`}
                        >
                          {slotNum}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-tabular text-[11px] px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 text-[#0F766E]">
                            {slot.score}% fit
                          </span>
                          {!isManifestSealed && (
                            <button
                              type="button"
                              onClick={() => onRemoveFromSlot(slot.id)}
                              aria-label={`Remove ${slot.title}`}
                              className="w-11 h-11 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-[#5C5851] hover:text-[#C2410C] hover:bg-[#C2410C]/8"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        {isManifestSealed && (
                          <button
                            type="button"
                            onClick={() => {
                              if (slot.completed) {
                                void onToggleSlotComplete(slot.id, {
                                  completed: false,
                                  proofUrl: null,
                                  proofNote: null,
                                });
                              } else {
                                openProofForm(slot);
                              }
                            }}
                            aria-label={slot.completed ? `Reopen ${slot.title}` : `Mark done ${slot.title}`}
                            className="w-11 h-11 sm:w-7 sm:h-7 -ml-2.5 -mt-2 sm:ml-0 sm:-mt-0.5 rounded-full flex items-center justify-center text-[#5C5851] hover:text-[#0F766E] hover:bg-[#0F766E]/8 shrink-0"
                          >
                            {slot.completed ? (
                              <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />
                            ) : (
                              <Circle className="w-4 h-4" />
                            )}
                          </button>
                        )}
                        <p
                          className={`text-[15.5px] leading-snug font-medium break-words min-w-0 ${
                            slot.completed ? 'line-through text-[#5C5851]' : 'text-[#1A1917]'
                          }`}
                        >
                          {slot.title}
                        </p>
                      </div>

                      {/* Inline Ship Proof / Team Leader Revision Form */}
                      {isManifestSealed && !slot.completed && provingSlotId === slot.id && (
                        <form
                          onSubmit={(e) => void handleSubmitSlotProof(e, slot)}
                          className="p-3 rounded-2xl bg-[#F6F3EC] border border-[#E5DFD3] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 font-tabular text-[10px]">
                            <span
                              className={`inline-flex items-center gap-1 ${
                                proofFormMode === 'revision' ? 'text-[#B45309]' : 'text-[#0F766E]'
                              }`}
                            >
                              {proofFormMode === 'revision' ? (
                                <>
                                  <RotateCcw className="w-3 h-3" />
                                  REQUEST REVISION
                                </>
                              ) : (
                                <>
                                  <Link2 className="w-3 h-3" />
                                  COMPLETION NOTE
                                </>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setProvingSlotId(null);
                                setProofFormError(null);
                              }}
                              className="text-[#5C5851] hover:text-[#1A1917] min-h-[44px] sm:min-h-0 px-2 inline-flex items-center"
                            >
                              Cancel
                            </button>
                          </div>

                          {/* 2-mode toggle for any role with teammates: Done vs Request Revision / Flag Bug */}
                          {availableTeammates.length > 0 && onSendLeaderSlotRevision && (
                            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white border border-[#E5DFD3]">
                              <button
                                type="button"
                                onClick={() => {
                                  setProofFormMode('done');
                                  setProofFormError(null);
                                }}
                                className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                                  proofFormMode === 'done'
                                    ? 'bg-[#0F766E] text-white'
                                    : 'text-[#5C5851] hover:text-[#1A1917]'
                                }`}
                              >
                                {isTeamLeader ? 'Approve & Done' : 'Mark Done'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProofFormMode('revision');
                                  setProofFormError(null);
                                }}
                                className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                                  proofFormMode === 'revision'
                                    ? 'bg-[#D9481E] text-white'
                                    : 'text-[#5C5851] hover:text-[#1A1917]'
                                }`}
                              >
                                {isTeamLeader ? 'Request Revision' : 'Flag Bug / Revision'}
                              </button>
                            </div>
                          )}

                          {proofFormMode === 'revision' ? (
                            <select
                              aria-label="Send revision to teammate"
                              value={revisionTargetKey}
                              onChange={(e) => setRevisionTargetKey(e.target.value)}
                              className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#E5DFD3] text-[11.5px] text-[#1A1917]"
                            >
                              {availableTeammates.map((m) => (
                                <option
                                  key={m.id}
                                  value={`${m.member_name}::${m.member_role}`}
                                >
                                  Send to: {m.member_name} ({m.member_role})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="url"
                              aria-label="Proof URL"
                              value={proofUrlDraft}
                              onChange={(e) => {
                                setProofUrlDraft(e.target.value);
                                if (proofFormError) setProofFormError(null);
                              }}
                              placeholder="Optional link (photo, doc, receipt)"
                              className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#E5DFD3] text-[11.5px] text-[#1A1917] placeholder:text-[#9A9488]"
                            />
                          )}

                          <input
                            type="text"
                            aria-label={
                              proofFormMode === 'revision' ? 'Revision note' : 'Completion note'
                            }
                            maxLength={240}
                            value={proofNoteDraft}
                            onChange={(e) => {
                              setProofNoteDraft(e.target.value);
                              if (proofFormError) setProofFormError(null);
                            }}
                            placeholder={
                              proofFormMode === 'revision'
                                ? 'What needs revision before you approve?'
                                : '1-line note: what did you finish?'
                            }
                            className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#E5DFD3] text-xs text-[#1A1917] placeholder:text-[#9A9488]"
                          />
                          {proofFormError && (
                            <p role="alert" className="text-[11px] text-[#C2410C] break-words">
                              {proofFormError}
                            </p>
                          )}
                          <button
                            type="submit"
                            className={`w-full py-2 min-h-[44px] sm:min-h-0 rounded-lg text-white font-tabular text-[11px] font-medium hover:opacity-95 ${
                              proofFormMode === 'revision' ? 'bg-[#D9481E]' : 'bg-[#0F766E]'
                            }`}
                          >
                            {proofFormMode === 'revision'
                              ? 'Send Revision & Keep Open'
                              : 'Save & Mark Done'}
                          </button>
                        </form>
                      )}

                      {/* Waiting Revision Banner (when Team Leader requested revision & kept slot open) */}
                      {!slot.completed &&
                        slot.proofNote &&
                        slot.proofNote.startsWith('Waiting revision') &&
                        provingSlotId !== slot.id && (
                          <div className="p-2.5 rounded-xl bg-[#FEF3C7]/90 border border-[#FDE68A] space-y-1">
                            <div className="flex items-center justify-between font-tabular text-[10px] text-[#92400E] font-semibold">
                              <span className="inline-flex items-center gap-1">
                                <RotateCcw className="w-3 h-3" />
                                WAITING REVISION
                              </span>
                            </div>
                            <p className="text-xs text-[#92400E] leading-snug break-words">
                              {slot.proofNote}
                            </p>
                          </div>
                        )}

                      {/* Verified Ship Proof Receipt */}
                      {slot.completed && (slot.proofUrl || slot.proofNote) && (
                        <div className="p-2.5 rounded-xl bg-[#0F766E]/8 border border-[#0F766E]/20 space-y-1">
                          <div className="flex items-center justify-between font-tabular text-[10px] text-[#0F766E]">
                            <span className="inline-flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              COMPLETED
                            </span>
                            {slot.proofUrl && (
                              <a
                                href={slot.proofUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 underline shrink-0"
                              >
                                View <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </div>
                          {slot.proofNote && (
                            <p className="text-xs text-[#3E3B36] leading-snug break-words line-clamp-3">
                              {slot.proofNote}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E5DFD3] text-xs text-[#5C5851]">
                      <span>
                        Slot {slotNum} ·{' '}
                        {slot.completed
                          ? 'Done'
                          : isDayClosed
                          ? 'Wrapped up'
                          : isManifestSealed
                          ? 'Locked'
                          : 'Lock below to start'}
                      </span>
                      {isManifestSealed && !isDayClosed && !slot.completed && provingSlotId !== slot.id && (
                        <button
                          type="button"
                          onClick={() => openProofForm(slot)}
                          className="font-tabular text-[11px] px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-full bg-[#0F766E] text-white hover:opacity-92 transition-opacity shrink-0"
                        >
                          Mark Done
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* VICTORY LAP: +1 OVERTIME BONUS CARD */}
            {bonusSlot && (
              <div className="rounded-[20px] p-5 bg-[#FEF3C7]/65 border border-[#D97706]/35 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-tabular text-[10.5px] uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#B45309] text-white shrink-0">
                      +1 Overtime Bonus
                    </span>
                    <p
                      className={`text-sm sm:text-[15px] font-semibold break-words min-w-0 ${
                        bonusSlot.completed ? 'line-through text-[#5C5851]' : 'text-[#1A1917]'
                      }`}
                    >
                      {bonusSlot.title}
                    </p>
                  </div>

                  {!bonusSlot.completed && provingSlotId !== bonusSlot.id && (
                    <button
                      type="button"
                      onClick={() => openProofForm(bonusSlot)}
                      className="font-tabular text-[11px] px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full bg-[#B45309] text-white hover:opacity-92 shrink-0"
                    >
                      Mark Done + Proof
                    </button>
                  )}
                </div>

                {!bonusSlot.completed && provingSlotId === bonusSlot.id && (
                  <form
                    onSubmit={(e) => void handleSubmitSlotProof(e, bonusSlot)}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1"
                  >
                    <input
                      type="url"
                      value={proofUrlDraft}
                      onChange={(e) => setProofUrlDraft(e.target.value)}
                      placeholder="Optional URL (PR, photo, receipt)"
                      className="px-3 py-2 rounded-xl bg-white border border-[#D97706]/30 text-xs text-[#1A1917]"
                    />
                    <input
                      type="text"
                      value={proofNoteDraft}
                      onChange={(e) => setProofNoteDraft(e.target.value)}
                      placeholder="1-line note: what was shipped?"
                      className="px-3 py-2 rounded-xl bg-white border border-[#D97706]/30 text-xs text-[#1A1917]"
                    />
                    <button
                      type="submit"
                      className="py-2 px-4 min-h-[44px] sm:min-h-0 rounded-xl bg-[#B45309] text-white font-tabular text-xs font-medium"
                    >
                      Commit Bonus Proof
                    </button>
                  </form>
                )}

                {bonusSlot.completed && (bonusSlot.proofUrl || bonusSlot.proofNote) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#78350F]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                    <span className="font-tabular text-[10.5px] font-semibold">BONUS PROVEN</span>
                    {bonusSlot.proofNote && <span className="break-words line-clamp-3">· {bonusSlot.proofNote}</span>}
                    {bonusSlot.proofUrl && (
                      <a href={bonusSlot.proofUrl} target="_blank" rel="noreferrer" className="underline shrink-0">
                        View Proof ↗
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TOMORROW'S GATE PRE-ARMED STRIP */}
            {tomorrowSlots.length > 0 && (
              <div className="linen-card rounded-[18px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-tabular text-[10.5px] uppercase tracking-wider text-[#0F766E]">
                      Queued for Tomorrow ({tomorrowSlots.length}/3):
                    </span>
                  {tomorrowSlots.map((slot) => (
                    <span
                      key={slot.id}
                      className="inline-flex items-center gap-1.5 text-xs bg-[#F6F3EC] border border-[#E5DFD3] pl-3 pr-1 py-1 rounded-full text-[#1A1917]"
                    >
                      <span className="truncate max-w-[200px] sm:max-w-[240px]">{slot.title}</span>
                      <button
                        type="button"
                        onClick={() => void onRemoveTomorrowSlot(slot.id)}
                        aria-label={`Remove ${slot.title} from tomorrow`}
                        className="w-11 h-11 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[#5C5851] hover:text-[#C2410C]"
                      >
                        <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <span className="font-tabular text-[10.5px] text-[#5C5851]">
                  Ready automatically tomorrow morning
                </span>
              </div>
            )}

            {/* REMAINING ALIGNED OVERFLOW (Hybrid Dual-Exit when Day Cleared!) */}
            {isDayCleared && remainingAlignedOverflow.length > 0 && (
              <div className="linen-card rounded-[20px] p-5 space-y-3">
                <div className="font-tabular text-[11px] uppercase tracking-wider text-[#5C5851]">
                  Extra Aligned Tasks Waiting ({remainingAlignedOverflow.length})
                </div>
                <div className="divide-y divide-[#E5DFD3]">
                  {remainingAlignedOverflow.map((task) => {
                    const isQueuedTomorrow = tomorrowTitles.has(task.title.trim().toLowerCase());
                    const canClaimBonus = !bonusSlot && (task.score ?? 0) >= 85;
                    return (
                      <div
                        key={task.id}
                        className="py-3 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#1A1917] break-words">{task.title}</p>
                          <span className="font-tabular text-[11px] text-[#0F766E]">
                            {task.score ?? 90}% fit with Weekly Goal
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isQueuedTomorrow ? (
                            <span className="font-tabular text-[11px] px-3 py-1.5 rounded-full bg-[#0F766E]/10 text-[#0F766E]">
                              Queued for Tomorrow ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={tomorrowSlots.length >= 3}
                              onClick={() => void onQueueForTomorrow(task)}
                              className="paper-btn-primary text-xs font-medium px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5 disabled:opacity-40"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                              <span>Queue for Tomorrow</span>
                            </button>
                          )}

                          {canClaimBonus && (
                            <button
                              type="button"
                              onClick={() => void onClaimOvertimeBounty(task)}
                              className="text-xs font-medium px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full bg-[#FEF3C7] hover:bg-[#FDE68A] border border-[#D97706]/35 text-[#92400E] transition-colors"
                            >
                              +1 Overtime Bonus
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* STEP 3 ACTION BAR (Lock Today's 3 OR Midday Distraction Interceptor + Close My Day) */}
            <div className="linen-card rounded-[20px] p-4 flex flex-wrap items-center justify-between gap-3">
              {!isManifestSealed ? (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectStep(2)}
                    className="text-xs font-medium text-[#5C5851] hover:text-[#1A1917] inline-flex items-center gap-1 min-h-[44px] sm:min-h-0 px-2"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Edit Picks</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncingManifest || coreSlots.length === 0}
                    onClick={() => void onToggleSealManifest()}
                    className="paper-btn-primary text-[13.5px] font-semibold px-6 py-2.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-2 disabled:opacity-45"
                  >
                    <Lock className="w-4 h-4 text-[#E85226]" />
                    <span>{isSyncingManifest ? 'Locking...' : `Lock Today’s ${coreSlots.length} Tasks`}</span>
                  </button>
                </>
              ) : isDayClosed ? (
                <div className="w-full flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-[#0F766E]/12 border border-[#0F766E]/25 text-[#0F766E] flex items-center justify-center shrink-0">
                      <Moon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-tabular text-[10.5px] uppercase tracking-wider text-[#0F766E] font-medium">
                        End-of-Day Complete
                      </div>
                      <p className="text-sm font-medium text-[#1A1917] break-words">
                        Day wrapped up · Leader &amp; teammates notified
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 ml-auto shrink-0">
                    <button
                      type="button"
                      onClick={onOpenNotifications}
                      className="paper-btn-primary text-xs font-semibold px-4 py-2 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5"
                    >
                      <Bell className="w-3.5 h-3.5 text-[#FDBA74]" />
                      <span>View Notifications</span>
                    </button>
                    <button
                      type="button"
                      onClick={onReopenDay}
                      className="paper-btn-ghost text-xs font-medium px-3.5 py-2 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reopen Day</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={(e) => void handleMiddaySubmit(e)}
                  className="w-full flex flex-wrap lg:flex-nowrap items-center gap-2.5"
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0 w-full lg:w-auto px-3.5 py-2 rounded-full bg-white border border-[#E5DFD3]">
                    <Snowflake className="w-4 h-4 text-[#D9481E] shrink-0" />
                    <input
                      type="text"
                      aria-label="Midday stray idea"
                      value={middayText}
                      onChange={(e) => setMiddayText(e.target.value)}
                      placeholder="Stray idea mid-day? Park it in Icebox without breaking your lock..."
                      className="flex-1 min-w-0 bg-transparent border-none outline-none text-sm text-[#1A1917] placeholder:text-[#9A9488]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 ml-auto shrink-0">
                    <button
                      type="submit"
                      disabled={!middayText.trim()}
                      className="paper-btn-ghost text-xs font-semibold px-4 py-2 min-h-[44px] sm:min-h-0 rounded-full disabled:opacity-45"
                    >
                      Park in Icebox
                    </button>
                    <button
                      type="button"
                      disabled={isSyncingManifest}
                      onClick={() => void onToggleSealManifest()}
                      className="paper-btn-ghost text-xs font-medium px-3.5 py-2 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Unlock</span>
                    </button>
                    <button
                      type="button"
                      onClick={onOpenCloseDayModal}
                      className="paper-btn-primary text-xs font-semibold px-4 py-2 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5"
                    >
                      <Moon className="w-3.5 h-3.5 text-[#FDBA74]" />
                      <span>Close My Day</span>
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Actionable AI URGENT_SWAP Banner when midday triage detects a true blocker */}
            {urgentMiddayAlert && (
              <div
                role="alert"
                className="px-5 py-3.5 rounded-[20px] bg-[#FEF3C7]/90 border border-[#FDE68A] flex flex-wrap items-center justify-between gap-3 text-xs text-[#92400E]"
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="font-tabular text-[10.5px] uppercase tracking-wider font-semibold inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#D9481E] shrink-0" />
                    <span>AI Urgent Blocker Detected · {urgentMiddayAlert.score}% fit</span>
                  </div>
                  <p className="text-sm font-medium text-[#1A1917] break-words">
                    {urgentMiddayAlert.title}
                  </p>
                  <p className="text-xs text-[#78350F] leading-snug break-words">
                    {urgentMiddayAlert.reason}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {onDismissUrgentMidday && (
                    <button
                      type="button"
                      onClick={onDismissUrgentMidday}
                      className="px-3 py-1.5 rounded-full bg-white border border-[#FDE68A] text-[#92400E] hover:bg-[#FFFBEB] text-xs font-medium"
                    >
                      Keep Parked
                    </button>
                  )}
                  {onSwapUrgentMiddayToStep2 && (
                    <button
                      type="button"
                      onClick={onSwapUrgentMiddayToStep2}
                      className="paper-btn-spark px-4 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <span>Unlock &amp; Swap in Step 2</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        )}
        </div>
      </div>

      {/* QUIET FOOTER STATUS LINE */}
      <footer className="pt-4 border-t border-[#E5DFD3] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#5C5851]">
        <span aria-live="polite" className="truncate max-w-xl">
          {telemetryMsg}
        </span>
        <div className="flex flex-wrap items-center gap-3 font-tabular text-[11px] shrink-0">
          <span
            title={
              dbStatus === 'CONNECTED'
                ? 'Connected to Netlify Database (PostgreSQL)'
                : 'Using local browser memory fallback'
            }
            className={dbStatus === 'CONNECTED' ? 'text-[#0F766E]' : 'text-[#B45309]'}
          >
            ● {dbStatus === 'CONNECTED' ? 'Cloud Sync On' : 'Saved Locally'}
          </span>
          <span>
            {isLiveAiMode
              ? `Live AI · ${remainingQuota}/${maxRuns} runs left`
              : isDemoSandbox
              ? 'Demo Mode · resets on refresh'
              : 'Team Room · synced'}
          </span>
        </div>
      </footer>
    </div>
  );
}

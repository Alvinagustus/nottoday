import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { DailyManifestRecord } from '../shared/types';
import { isLeaderRole } from '../shared/role-utils';
import type { ArmedSlot } from './SimulatorWorkspace';

interface TeamFeedPanelProps {
  workspaceName: string;
  workspaceSlug: string;
  currentMemberName: string;
  currentMemberRole: string;
  isManifestSealed: boolean;
  manifestSlots: ArmedSlot[];
  tomorrowCount: number;
  iceboxCount: number;
  flaggedDriftCount: number;
  manifests: DailyManifestRecord[];
  isRefreshing?: boolean;
  onRefreshTeam?: () => Promise<void> | void;
  onSimulateTeamActivity?: () => void;
  onRequestSlotRevision?: (payload: {
    manifestId: string;
    slotId: string;
    slotOrder: 1 | 2 | 3 | 4;
    memberName: string;
    memberRole: string;
    taskTitle: string;
    revisionNote: string;
  }) => Promise<void> | void;
  onOpenWorkspaceModal?: () => void;
  onNotify?: (msg: string) => void;
  onClose?: () => void;
}

function formatTime(isoString: string | null | undefined, fallback = ''): string {
  if (!isoString) return fallback;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function TeamFeedPanel({
  workspaceName,
  workspaceSlug,
  currentMemberName,
  currentMemberRole,
  isManifestSealed,
  manifestSlots,
  tomorrowCount,
  iceboxCount,
  flaggedDriftCount,
  manifests,
  isRefreshing = false,
  onRefreshTeam,
  onSimulateTeamActivity,
  onRequestSlotRevision,
  onOpenWorkspaceModal,
  onNotify,
  onClose,
}: TeamFeedPanelProps) {
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [revisingSlotId, setRevisingSlotId] = useState<string | null>(null);
  const [revisionNoteDraft, setRevisionNoteDraft] = useState('');

  const isTeamLeader = useMemo(
    () => isLeaderRole(currentMemberRole),
    [currentMemberRole]
  );

  const handleSubmitRevision = async (
    e: FormEvent,
    m: DailyManifestRecord,
    slotId: string,
    slotOrder: 1 | 2 | 3 | 4,
    taskTitle: string
  ) => {
    e.preventDefault();
    const trimmed = revisionNoteDraft.trim();
    if (!trimmed || !onRequestSlotRevision) return;
    await onRequestSlotRevision({
      manifestId: m.id,
      slotId,
      slotOrder,
      memberName: m.member_name,
      memberRole: m.member_role,
      taskTitle,
      revisionNote: trimmed,
    });
    setRevisingSlotId(null);
    setRevisionNoteDraft('');
  };

  const teammates = useMemo(() => {
    const normalizedSelf = currentMemberName.trim().toLowerCase();
    return manifests.filter(
      (m) => m.member_name.trim().toLowerCase() !== normalizedSelf
    );
  }, [manifests, currentMemberName]);

  const totalTeamDriftBlocked = useMemo(() => {
    const teammateBlocked = teammates.reduce((sum, m) => sum + m.bounced_count, 0);
    return teammateBlocked + Math.max(flaggedDriftCount, iceboxCount);
  }, [teammates, flaggedDriftCount, iceboxCount]);

  const ownCoreSlots = manifestSlots.slice(0, 3);
  const ownBonusSlot = manifestSlots[3] ?? null;
  const ownShippedCount = ownCoreSlots.filter((s) => s.completed).length;
  const ownPct =
    ownCoreSlots.length > 0
      ? Math.round((ownShippedCount / ownCoreSlots.length) * 100)
      : 0;
  const ownDayCleared =
    isManifestSealed && ownCoreSlots.length === 3 && ownShippedCount === 3;

  const handleCopyInviteSlug = async () => {
    try {
      await navigator.clipboard.writeText(workspaceSlug);
      setCopiedInvite(true);
      onNotify?.(`Room code "${workspaceSlug}" copied`);
      setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      setCopiedInvite(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#F6F3EC] text-[#1A1917]">
      <div className="px-5 py-4 border-b border-[#E5DFD3] bg-white/75 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-tabular text-[10.5px] uppercase tracking-wider text-[#0F766E]">
            <Users className="w-3.5 h-3.5" />
            <span>Team Check-In · {totalTeamDriftBlocked} Distractions Skipped</span>
          </div>
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1A1917] truncate">
            {workspaceName}
          </h2>
          <p className="text-xs text-[#5C5851] mt-0.5">
            See today’s top 3 focus tasks for everyone—no meetings needed.
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Team drawer"
            className="w-11 h-11 sm:w-8 sm:h-8 rounded-full bg-white border border-[#E5DFD3] hover:border-[#CFC7B7] text-[#5C5851] hover:text-[#1A1917] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="px-5 py-3 border-b border-[#E5DFD3] flex flex-wrap items-center gap-2">
        {workspaceSlug ? (
          <>
            {onSimulateTeamActivity && (
              <button
                type="button"
                onClick={onSimulateTeamActivity}
                title="Simulate a teammate finishing a task and notifying the Team Leader"
                className="paper-btn-primary font-tabular text-[11px] px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E85226]" />
                <span>Simulate Team Update</span>
              </button>
            )}

            {onRefreshTeam && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void onRefreshTeam()}
                className="paper-btn-ghost font-tabular text-[11px] px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#E85226] ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>{isRefreshing ? 'Syncing...' : 'Refresh'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyInviteSlug}
              className="paper-btn-ghost font-tabular text-[11px] px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5 max-w-full"
            >
              {copiedInvite ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                  <span className="truncate">Code copied! Share to join</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#E85226] shrink-0" />
                  <span className="truncate">Copy Room Code: {workspaceSlug}</span>
                </>
              )}
            </button>
          </>
        ) : (
          onOpenWorkspaceModal && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onOpenWorkspaceModal();
              }}
              className="paper-btn-primary text-xs font-semibold min-h-[44px] sm:min-h-0 px-4 py-2 rounded-full inline-flex items-center gap-1.5"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Create or Join a Team Room</span>
            </button>
          )
        )}
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
        {/* Current User Card */}
        <article className="linen-card rounded-2xl p-5 space-y-3.5 border-[#1A1917]/15">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[#1A1917]">
                  {currentMemberName.trim().toLowerCase() === 'you'
                    ? 'You'
                    : `${currentMemberName} (You)`}
                </h3>
                <span className="font-tabular text-[10px] px-2 py-0.5 rounded-full bg-[#1A1917] text-white whitespace-nowrap">
                  {currentMemberRole}
                </span>
              </div>
              <p className="font-tabular text-[10.5px] text-[#5C5851] mt-1">
                {isManifestSealed ? 'PLAN LOCKED' : 'PLANNING'} · {iceboxCount} PARKED
                {tomorrowCount > 0 ? ` · TOMORROW: ${tomorrowCount}` : ''}
              </p>
            </div>
            <span className="font-tabular text-[11px] px-2.5 py-0.5 rounded-full bg-[#0F766E]/10 text-[#0F766E] whitespace-nowrap">
              {ownDayCleared ? 'ALL DONE · 3/3' : `${ownShippedCount}/${ownCoreSlots.length} DONE`}
            </span>
          </div>

          <div className="w-full block h-1.5 rounded-full bg-[#EBE6DB] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
              style={{ width: `${ownPct}%` }}
            />
          </div>

          {ownCoreSlots.length === 0 ? (
            <p className="text-xs text-[#5C5851] italic">
              No focus tasks picked yet. Complete Steps 1–3 to lock today’s 3 slots.
            </p>
          ) : (
            <ul className="space-y-2">
              {ownCoreSlots.map((slot) => (
                <li
                  key={slot.id}
                  className="p-2.5 rounded-xl bg-[#F6F3EC]/80 border border-[#E5DFD3] space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {slot.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-[#5C5851] mt-0.5 shrink-0" />
                      )}
                      <span
                        className={`text-xs sm:text-[13px] break-words ${
                          slot.completed ? 'line-through text-[#5C5851]' : 'text-[#1A1917]'
                        }`}
                      >
                        {slot.title}
                      </span>
                    </div>
                    <span className="font-tabular text-[10.5px] text-[#0F766E] shrink-0">
                      {slot.score}%
                    </span>
                  </div>

                  {slot.completed && (slot.proofUrl || slot.proofNote) && (
                    <div className="pl-6 flex flex-wrap items-center gap-1.5 text-[11px] text-[#3E3B36] min-w-0">
                      <ShieldCheck className="w-3 h-3 text-[#0F766E] shrink-0" />
                      {slot.proofNote && <span className="break-words line-clamp-3">{slot.proofNote}</span>}
                      {slot.proofUrl && (
                        <a
                          href={slot.proofUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-tabular text-[#0F766E] underline inline-flex items-center gap-0.5 shrink-0"
                        >
                          Proof <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>
                  )}
                </li>
              ))}

              {ownBonusSlot && (
                <li className="p-2.5 rounded-xl bg-[#FEF3C7]/70 border border-[#D97706]/30 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#78350F] truncate">
                    +1 Bonus: {ownBonusSlot.title}
                  </span>
                  <span className="font-tabular text-[10px] text-[#B45309] shrink-0">
                    {ownBonusSlot.completed ? 'DONE' : 'IN PROGRESS'}
                  </span>
                </li>
              )}
            </ul>
          )}
        </article>

        {/* Teammate Cards */}
        {teammates.length === 0 ? (
          <div className="linen-card rounded-2xl p-5 text-center space-y-1.5">
            <p className="text-sm font-medium text-[#1A1917]">No teammates here yet</p>
            <p className="text-xs text-[#5C5851] leading-relaxed">
              Copy your room code above and share it so teammates can join and check in alongside you.
            </p>
          </div>
        ) : (
          teammates.map((m) => {
          const core = m.slots.slice(0, 3);
          const shipped = core.filter((s) => s.completed).length;
          const pct = core.length > 0 ? Math.round((shipped / core.length) * 100) : 0;
          return (
            <article key={m.id} className="linen-card rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[#1A1917] break-words">{m.member_name}</h3>
                    <span className="font-tabular text-[10px] px-2 py-0.5 rounded-full bg-[#EBE6DB] text-[#3E3B36] whitespace-nowrap">
                      {m.member_role}
                    </span>
                  </div>
                  <p className="font-tabular text-[10.5px] text-[#5C5851] mt-1">
                    {m.is_sealed ? `LOCKED ${formatTime(m.sealed_at)}` : 'PLANNING'} ·{' '}
                    {m.bounced_count} SKIPPED
                  </p>
                </div>
                <span className="font-tabular text-[11px] text-[#0F766E] whitespace-nowrap">
                  {shipped}/{core.length} DONE
                </span>
              </div>

              <div className="w-full block h-1.5 rounded-full bg-[#EBE6DB] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0F766E] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>

              <ul className="space-y-2">
                {core.map((slot) => (
                  <li
                    key={slot.id}
                    className="p-2.5 rounded-xl bg-[#F6F3EC]/80 border border-[#E5DFD3] space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        {slot.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[#0F766E] mt-0.5 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-[#5C5851] mt-0.5 shrink-0" />
                        )}
                        <span
                          className={`text-xs sm:text-[13px] break-words ${
                            slot.completed ? 'line-through text-[#5C5851]' : 'text-[#1A1917]'
                          }`}
                        >
                          {slot.task_title}
                        </span>
                      </div>
                      <span className="font-tabular text-[10.5px] text-[#0F766E] shrink-0">
                        {slot.alignment_score}%
                      </span>
                    </div>

                    {slot.completed && (slot.proof_url || slot.proof_note) && (
                      <div className="pl-6 flex flex-wrap items-center gap-1.5 text-[11px] text-[#3E3B36] min-w-0">
                        <ShieldCheck className="w-3 h-3 text-[#0F766E] shrink-0" />
                        {slot.proof_note && <span className="break-words line-clamp-3">{slot.proof_note}</span>}
                        {slot.proof_url && (
                          <a
                            href={slot.proof_url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-tabular text-[#0F766E] underline inline-flex items-center gap-0.5 shrink-0"
                          >
                            Proof <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    )}

                    {/* Show Needs Revision banner if Team Leader reopened this slot */}
                    {!slot.completed && slot.proof_note && slot.proof_note.startsWith('Revision requested') && (
                      <div className="pl-6 pt-1">
                        <div className="rounded-lg bg-[#FEF3C7]/90 border border-[#FDE68A] px-2.5 py-1.5 text-[11px] text-[#92400E] space-y-0.5">
                          <span className="font-tabular text-[10px] uppercase tracking-wider font-semibold inline-flex items-center gap-1">
                            <RotateCcw className="w-3 h-3 shrink-0" />
                            <span>Needs Revision</span>
                          </span>
                          <p className="leading-snug break-words">{slot.proof_note}</p>
                        </div>
                      </div>
                    )}

                    {/* Revision / Bug Flag Action on completed teammate slots (Team Leader or any peer role) */}
                    {slot.completed && onRequestSlotRevision && (
                      <div className="pl-6 pt-1">
                        {revisingSlotId === slot.id ? (
                          <form
                            onSubmit={(e) =>
                              void handleSubmitRevision(
                                e,
                                m,
                                slot.id,
                                slot.slot_order,
                                slot.task_title
                              )
                            }
                            className="space-y-2 pt-1"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={revisionNoteDraft}
                              onChange={(e) => setRevisionNoteDraft(e.target.value)}
                              maxLength={220}
                              placeholder={
                                isTeamLeader
                                  ? 'What needs revision? (e.g. Recheck declined card flow)'
                                  : 'Describe the bug or revision needed on this handoff...'
                              }
                              className="w-full px-3 py-1.5 rounded-xl bg-white border border-[#D9481E]/40 focus:border-[#D9481E] outline-none text-xs text-[#1A1917] placeholder:text-[#9A9488]"
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setRevisingSlotId(null);
                                  setRevisionNoteDraft('');
                                }}
                                className="px-2.5 py-1 rounded-full text-[11px] font-medium text-[#5C5851] hover:text-[#1A1917] bg-white border border-[#E5DFD3]"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={!revisionNoteDraft.trim()}
                                className="px-3 py-1 rounded-full text-[11px] font-semibold bg-[#D9481E] text-white hover:bg-[#B83B16] disabled:opacity-45 inline-flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Send Revision &amp; Reopen</span>
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setRevisingSlotId(slot.id);
                              setRevisionNoteDraft('');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B45309] hover:text-[#92400E] bg-[#FEF3C7]/70 hover:bg-[#FEF3C7] border border-[#FDE68A] px-2.5 py-1 rounded-full transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{isTeamLeader ? 'Request Revision' : 'Flag Bug / Revision'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </article>
          );
        })
        )}
      </div>
    </div>
  );
}

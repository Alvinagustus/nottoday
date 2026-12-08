import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarPlus,
  Check,
  CheckCircle2,
  Moon,
  Send,
  Snowflake,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { detectTaskOverlaps } from '../shared/overlap-detector';
import type { DailyManifestRecord } from '../shared/types';
import type { ArmedSlot } from './SimulatorWorkspace';

export interface CloseDaySubmission {
  carrySlotIds: string[];
  parkSlotIds: string[];
  handoffNote: string;
  taggedTeammates: Array<{
    name: string;
    taskTitle?: string;
    kind: 'HANDOFF_TAG' | 'OVERLAP_ALERT';
  }>;
  notifyLeader: boolean;
}

interface CloseDayModalProps {
  isOpen: boolean;
  onClose: () => void;
  manifestSlots: ArmedSlot[];
  teammateManifests: DailyManifestRecord[];
  currentMemberName: string;
  isSubmitting: boolean;
  onSubmitCloseDay: (submission: CloseDaySubmission) => Promise<void> | void;
  onDraftAiHandoff?: () => Promise<{
    handoffNote: string;
    suggestedTags: Array<{ name: string; reason: string }>;
  } | null>;
}

type UnfinishedDisposition = 'carry' | 'park';

export function CloseDayModal({
  isOpen,
  onClose,
  manifestSlots,
  teammateManifests,
  currentMemberName,
  isSubmitting,
  onSubmitCloseDay,
  onDraftAiHandoff,
}: CloseDayModalProps) {
  const [isDrafting, setIsDrafting] = useState(false);
  const [aiDraftError, setAiDraftError] = useState<string | null>(null);
  const [dispositions, setDispositions] = useState<Record<string, UnfinishedDisposition>>({});
  const [selectedTeammates, setSelectedTeammates] = useState<
    Record<string, { kind: 'HANDOFF_TAG' | 'OVERLAP_ALERT'; taskTitle?: string }>
  >({});
  const [handoffNote, setHandoffNote] = useState('');
  const [notifyLeader, setNotifyLeader] = useState(true);

  const completedSlots = useMemo(
    () => manifestSlots.filter((s) => s.completed),
    [manifestSlots]
  );
  const unfinishedSlots = useMemo(
    () => manifestSlots.filter((s) => !s.completed),
    [manifestSlots]
  );

  const overlapSuggestions = useMemo(
    () =>
      detectTaskOverlaps(
        manifestSlots.map((s) => ({ title: s.title, completed: s.completed })),
        teammateManifests,
        currentMemberName
      ),
    [manifestSlots, teammateManifests, currentMemberName]
  );

  // Deduplicate overlaps by teammateName so each overlapping teammate gets one crisp suggestion card
  const uniqueOverlaps = useMemo(() => {
    const seen = new Set<string>();
    return overlapSuggestions.filter((item) => {
      const key = item.teammateName.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [overlapSuggestions]);

  const otherTeammates = useMemo(() => {
    const self = currentMemberName.trim().toLowerCase();
    const overlapNames = new Set(
      uniqueOverlaps.map((o) => o.teammateName.trim().toLowerCase())
    );
    const seen = new Set<string>();
    const list: Array<{ name: string; role: string }> = [];

    for (const m of teammateManifests) {
      const key = m.member_name.trim().toLowerCase();
      if (!key || key === self || key === 'you' || overlapNames.has(key) || seen.has(key)) continue;
      seen.add(key);
      list.push({ name: m.member_name.trim(), role: m.member_role || 'MEMBER' });
    }
    return list;
  }, [teammateManifests, currentMemberName, uniqueOverlaps]);

  useEffect(() => {
    if (!isOpen) return;
    const initialDispositions: Record<string, UnfinishedDisposition> = {};
    for (const slot of unfinishedSlots) {
      initialDispositions[slot.id] = 'carry';
    }
    setDispositions(initialDispositions);
    setSelectedTeammates({});
    setHandoffNote('');
    setNotifyLeader(true);
  }, [isOpen, unfinishedSlots]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleDraftWithAi = async () => {
    if (!onDraftAiHandoff || isDrafting) return;
    setIsDrafting(true);
    setAiDraftError(null);
    try {
      const result = await onDraftAiHandoff();
      if (!result) {
        setAiDraftError('AI draft unavailable — write a note manually.');
        return;
      }
      setHandoffNote(result.handoffNote.slice(0, 240));
      const known = new Map(
        teammateManifests.map((m) => [m.member_name.trim().toLowerCase(), m.member_name.trim()])
      );
      const self = currentMemberName.trim().toLowerCase();
      setSelectedTeammates((prev) => {
        const next = { ...prev };
        for (const tag of result.suggestedTags) {
          const key = tag.name.trim().toLowerCase();
          const canonical = known.get(key);
          if (canonical && key !== self && !next[canonical]) {
            next[canonical] = { kind: 'HANDOFF_TAG' };
          }
        }
        return next;
      });
    } catch {
      setAiDraftError('AI draft failed — write a note manually.');
    } finally {
      setIsDrafting(false);
    }
  };
  const toggleTeammate = (
    name: string,
    kind: 'HANDOFF_TAG' | 'OVERLAP_ALERT',
    taskTitle?: string
  ) => {
    setSelectedTeammates((prev) => {
      if (prev[name]) {
        const next = { ...prev };
        delete next[name];
        return next;
      }
      return { ...prev, [name]: { kind, taskTitle } };
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const carrySlotIds: string[] = [];
    const parkSlotIds: string[] = [];
    for (const slot of unfinishedSlots) {
      if ((dispositions[slot.id] ?? 'carry') === 'park') {
        parkSlotIds.push(slot.id);
      } else {
        carrySlotIds.push(slot.id);
      }
    }

    const taggedTeammates = Object.entries(selectedTeammates).map(([name, meta]) => ({
      name,
      taskTitle: meta.taskTitle,
      kind: meta.kind,
    }));

    await onSubmitCloseDay({
      carrySlotIds,
      parkSlotIds,
      handoffNote: handoffNote.trim(),
      taggedTeammates,
      notifyLeader,
    });
  };

  const totalCount = manifestSlots.length;
  const doneCount = completedSlots.length;
  const allDone = totalCount > 0 && doneCount === totalCount;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#1A1917]/35 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-day-modal-title"
        className="w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden paper-shell rounded-[24px] text-[#1A1917]"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-white/80 border-b border-[#E5DFD3] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 font-tabular text-[10.5px] uppercase tracking-wider text-[#0F766E]">
              <Moon className="w-3.5 h-3.5" />
              <span>End-of-Day Ritual</span>
            </div>
            <h2
              id="close-day-modal-title"
              className="text-lg font-semibold tracking-[-0.02em] text-[#1A1917]"
            >
              Wrap Up Your Day
            </h2>
            <p className="text-xs text-[#5C5851] mt-0.5">
              Save progress, carry unfinished tasks to tomorrow, and notify your team
            </p>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close wrap-up modal"
            className="w-11 h-11 sm:w-8 sm:h-8 rounded-full bg-white border border-[#E5DFD3] hover:border-[#CFC7B7] text-[#5C5851] hover:text-[#1A1917] flex items-center justify-center shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto overscroll-contain p-6 space-y-6"
        >
          {/* Section 1: Completed Today */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-tabular text-[11px] uppercase tracking-wider text-[#5C5851]">
                Completed Today
              </span>
              <span
                className={`font-tabular text-xs font-semibold px-3 py-1 rounded-full border ${
                  allDone
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : doneCount > 0
                    ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                    : 'bg-[#EBE6DB] text-[#3A3732] border-[#E5DFD3]'
                }`}
              >
                {doneCount} / {totalCount} Done
              </span>
            </div>

            {completedSlots.length > 0 ? (
              <div className="rounded-2xl bg-[#0F766E]/[0.05] border border-[#0F766E]/20 p-3.5 space-y-2">
                {completedSlots.map((slot) => (
                  <div key={slot.id} className="flex items-start gap-2.5 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                    <span className="text-[#1A1917] break-words min-w-0">
                      {slot.title}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl bg-[#EBE6DB]/60 border border-[#E5DFD3] px-4 py-3 text-xs text-[#5C5851]">
                No slots checked off yet — choose below which unfinished tasks carry cleanly into tomorrow morning.
              </div>
            )}
          </section>

          {/* Section 2: Unfinished Tasks */}
          {unfinishedSlots.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-tabular text-[11px] uppercase tracking-wider text-[#5C5851]">
                  Unfinished Tasks ({unfinishedSlots.length})
                </span>
                <span className="text-[11px] text-[#5C5851]">
                  1-click disposition
                </span>
              </div>

              <div className="space-y-2.5">
                {unfinishedSlots.map((slot) => {
                  const choice = dispositions[slot.id] ?? 'carry';
                  return (
                    <div
                      key={slot.id}
                      className="linen-card rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <p className="text-sm font-medium text-[#1A1917] break-words min-w-0">
                        {slot.title}
                      </p>

                      <div className="inline-flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setDispositions((prev) => ({ ...prev, [slot.id]: 'carry' }))
                          }
                          aria-pressed={choice === 'carry'}
                          className={`font-tabular text-[11px] font-medium px-3 py-2 min-h-[44px] sm:min-h-0 rounded-full border inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                            choice === 'carry'
                              ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-[0_2px_8px_rgba(15,118,110,0.2)]'
                              : 'bg-white text-[#5C5851] border-[#E5DFD3] hover:text-[#1A1917]'
                          }`}
                        >
                          <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                          <span>Carry to Tomorrow</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setDispositions((prev) => ({ ...prev, [slot.id]: 'park' }))
                          }
                          aria-pressed={choice === 'park'}
                          className={`font-tabular text-[11px] font-medium px-3 py-2 min-h-[44px] sm:min-h-0 rounded-full border inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                            choice === 'park'
                              ? 'bg-[#3A3732] text-white border-[#3A3732]'
                              : 'bg-white text-[#5C5851] border-[#E5DFD3] hover:text-[#1A1917]'
                          }`}
                        >
                          <Snowflake className="w-3.5 h-3.5 shrink-0" />
                          <span>Park in Icebox</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 3: Smart Teammate Overlap & Handoff */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-tabular text-[11px] uppercase tracking-wider text-[#5C5851]">
                Smart Teammate Overlap &amp; Handoff
              </span>
              {Object.keys(selectedTeammates).length > 0 && (
                <span className="font-tabular text-[11px] text-[#0F766E]">
                  {Object.keys(selectedTeammates).length} selected
                </span>
              )}
            </div>

            {/* Overlap suggestions */}
            {uniqueOverlaps.length > 0 && (
              <div className="space-y-2">
                {uniqueOverlaps.map((overlap) => {
                  const isTagged = Boolean(selectedTeammates[overlap.teammateName]);
                  return (
                    <button
                      key={`${overlap.teammateName}-${overlap.myTask}`}
                      type="button"
                      onClick={() =>
                        toggleTeammate(
                          overlap.teammateName,
                          'OVERLAP_ALERT',
                          overlap.myTask
                        )
                      }
                      aria-pressed={isTagged}
                      className={`w-full text-left p-3.5 min-h-[44px] rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                        isTagged
                          ? 'bg-[#FEF3C7] border-[#D97706]/60 shadow-[0_4px_12px_rgba(146,64,14,0.1)]'
                          : 'bg-[#FEF3C7]/45 hover:bg-[#FEF3C7]/75 border-[#D97706]/30'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#92400E]">
                          <Sparkles className="w-3.5 h-3.5 text-[#D9481E] shrink-0" />
                          <span className="break-words">
                            Overlaps with {overlap.teammateName}’s task —{' '}
                            {isTagged
                              ? `will notify ${overlap.teammateName}`
                              : `tap to notify ${overlap.teammateName}`}
                          </span>
                        </div>
                        <p className="text-xs text-[#3A3732] leading-relaxed break-words">
                          {overlap.reason}
                        </p>
                      </div>

                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                          isTagged
                            ? 'bg-[#92400E] border-[#92400E] text-white'
                            : 'bg-white border-[#D97706]/40 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Other teammates clickable chips */}
            {otherTeammates.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs text-[#5C5851] inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  <span>Tag teammates for handoff or heads-up:</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {otherTeammates.map((mate) => {
                    const isTagged = Boolean(selectedTeammates[mate.name]);
                    return (
                      <button
                        key={mate.name}
                        type="button"
                        onClick={() => toggleTeammate(mate.name, 'HANDOFF_TAG')}
                        aria-pressed={isTagged}
                        className={`text-xs font-medium px-3.5 py-2 min-h-[44px] sm:min-h-0 rounded-full border inline-flex items-center gap-1.5 transition-all ${
                          isTagged
                            ? 'bg-[#1A1917] text-white border-[#1A1917]'
                            : 'bg-white text-[#3A3732] border-[#E5DFD3] hover:border-[#CFC7B7]'
                        }`}
                      >
                        {isTagged && <Check className="w-3.5 h-3.5 text-[#2DD4BF]" />}
                        <span>{mate.name}</span>
                        <span
                          className={`font-tabular text-[10px] ${
                            isTagged ? 'text-white/75' : 'text-[#5C5851]'
                          }`}
                        >
                          · {mate.role}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional 1-line Handoff / Blocker Note */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="eod-handoff-note"
                className="block font-tabular text-[10.5px] uppercase tracking-wider text-[#5C5851]"
              >
                Handoff / Blocker Note (Optional)
              </label>
              {onDraftAiHandoff && (
                <button
                  type="button"
                  onClick={handleDraftWithAi}
                  disabled={isDrafting || isSubmitting}
                  className="min-h-[32px] px-3 py-1 rounded-full text-[12px] font-semibold border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5] disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {isDrafting ? 'Drafting…' : '✨ Draft with AI'}
                </button>
              )}
              </div>
              {aiDraftError && (
                <p role="status" className="text-[12px] text-[#9A3412]">{aiDraftError}</p>
              )}
              <input
                id="eod-handoff-note"
                type="text"
                maxLength={240}
                value={handoffNote}
                onChange={(e) => setHandoffNote(e.target.value)}
                placeholder="e.g. Stripe webhook ready on staging, needs UI check tomorrow"
                className="w-full px-3.5 py-2.5 bg-white border border-[#E5DFD3] focus:border-[#1A1917] rounded-xl text-sm text-[#1A1917] placeholder:text-[#9A9488]"
              />
            </div>

            {/* Subtle Team Leader summary checkbox */}
            <label className="flex items-center gap-3 px-3.5 py-2.5 min-h-[44px] rounded-2xl bg-[#EBE6DB]/65 border border-[#E5DFD3] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={notifyLeader}
                onChange={(e) => setNotifyLeader(e.target.checked)}
                className="w-4 h-4 accent-[#0F766E] rounded shrink-0"
              />
              <span className="text-xs font-medium text-[#3A3732]">
                Send End-of-Day summary to Team Leader
              </span>
            </label>
          </section>

          {/* Footer */}
          <div className="pt-4 border-t border-[#E5DFD3] flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="paper-btn-ghost font-tabular text-xs px-4 py-2 min-h-[44px] sm:min-h-0 rounded-full disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="paper-btn-primary text-xs font-semibold px-6 py-2.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Saving...' : 'Save & Close My Day'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

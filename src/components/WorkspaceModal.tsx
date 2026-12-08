import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Check, Copy, Lock, Plus, Users, X } from 'lucide-react';
import { DEFAULT_NORTH_STAR, DEFAULT_WORKSPACE_SLUG } from '../shared/simulator-engine';

export interface WorkspaceSession {
  workspaceSlug: string;
  memberName: string;
  memberRole: string;
  roomPasscode?: string;
  memberToken?: string;
}

interface WorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSession: WorkspaceSession;
  currentWorkspaceName: string;
  availableRoles?: string[];
  onSubmitWorkspace: (payload: {
    mode: 'create' | 'join';
    slug: string;
    name?: string;
    weeklyNorthStar?: string;
    memberName: string;
    memberRole: string;
    roomPasscode?: string;
  }) => Promise<void>;
  onNotify?: (msg: string) => void;
}

const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;

export function WorkspaceModal({
  isOpen,
  onClose,
  currentSession,
  currentWorkspaceName,
  availableRoles = [],
  onSubmitWorkspace,
  onNotify,
}: WorkspaceModalProps) {
  const [mode, setMode] = useState<'join' | 'create'>('join');
  const [slug, setSlug] = useState(currentSession.workspaceSlug);
  const [workspaceName, setWorkspaceName] = useState('');
  const [weeklyNorthStar, setWeeklyNorthStar] = useState(DEFAULT_NORTH_STAR);
  const [memberName, setMemberName] = useState(
    currentSession.memberName === 'You' ? '' : currentSession.memberName
  );
  const [memberRole, setMemberRole] = useState(
    currentSession.memberRole && currentSession.memberRole !== 'LEAD BUILDER'
      ? currentSession.memberRole
      : 'Member'
  );
  const [roomPasscode, setRoomPasscode] = useState(currentSession.roomPasscode ?? '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const initialMode = currentSession.workspaceSlug ? 'join' : 'create';
    setMode(initialMode);
    setSlug(currentSession.workspaceSlug);
    setRoomPasscode(currentSession.roomPasscode ?? '');
    setMemberName(currentSession.memberName === 'You' ? '' : currentSession.memberName);
    setMemberRole(
      initialMode === 'create'
        ? 'Team Leader'
        : currentSession.memberRole && currentSession.memberRole !== 'LEAD BUILDER'
        ? currentSession.memberRole
        : 'Member'
    );
  }, [isOpen, currentSession]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const normalizedSlug = slug.trim().toLowerCase();

  const handleCopyCurrentSlug = async () => {
    try {
      await navigator.clipboard.writeText(currentSession.workspaceSlug);
      setCopiedSlug(true);
      onNotify?.(`Room code "${currentSession.workspaceSlug}" copied`);
      setTimeout(() => setCopiedSlug(false), 1800);
    } catch {
      setCopiedSlug(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!SLUG_REGEX.test(normalizedSlug)) {
      setErrorMsg(
        'Room code must be 3–32 lowercase letters, numbers, or hyphens (e.g. kopi-senja).'
      );
      return;
    }

    const trimmedMember = memberName.trim();
    if (!trimmedMember) {
      setErrorMsg('Enter your name so teammates can see your daily list.');
      return;
    }

    if (mode === 'create' && workspaceName.trim().length > 120) {
      setErrorMsg('Team room name must be 120 characters or fewer.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmitWorkspace({
        mode,
        slug: normalizedSlug,
        name: mode === 'create' ? workspaceName.trim() || undefined : undefined,
        weeklyNorthStar:
          mode === 'create' ? weeklyNorthStar.trim() || undefined : undefined,
        memberName: trimmedMember,
        memberRole: memberRole.trim().toUpperCase() || 'MEMBER',
        roomPasscode: roomPasscode.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to switch workspace right now.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#1A1917]/35 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-modal-title"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto paper-shell rounded-[24px] text-[#1A1917]"
      >
        <div className="px-6 py-4 bg-white/80 border-b border-[#E5DFD3] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="workspace-modal-title"
              className="text-base font-semibold tracking-[-0.02em] text-[#1A1917]"
            >
              Team Room (Save &amp; Sync with Your Team)
            </h2>
            <p className="text-xs text-[#5C5851] mt-0.5">
              Create your own saved room or enter a teammate’s room code to sync daily progress.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace modal"
            className="w-11 h-11 sm:w-8 sm:h-8 rounded-full bg-white border border-[#E5DFD3] hover:border-[#CFC7B7] text-[#5C5851] hover:text-[#1A1917] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-default)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-tabular text-[10px] text-[#5C5851] truncate">
                CURRENT ROOM: {currentWorkspaceName}
              </div>
              <div className="font-tabular text-xs font-medium text-[#1A1917] truncate mt-0.5">
                {currentSession.workspaceSlug
                  ? `Room code: ${currentSession.workspaceSlug} • You: ${currentSession.memberName}`
                  : `Personal session (not synced to a team yet) • You: ${currentSession.memberName}`}
              </div>
            </div>

            {currentSession.workspaceSlug && (
              <button
                type="button"
                onClick={handleCopyCurrentSlug}
                className="paper-btn-ghost font-tabular text-[10.5px] px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedSlug ? (
                  <>
                    <Check className="w-3 h-3 text-[#0F766E]" />
                    <span>Copied Code</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-[#E85226]" />
                    <span>Copy Room Code</span>
                  </>
                )}
              </button>
            )}
          </div>
          <p className="text-[11.5px] text-[#3E3B36] leading-relaxed">
            <strong>What is a Room Code?</strong> Like a private group code (e.g.{' '}
            <code className="font-tabular text-[#1A1917]">kopi-senja</code> or{' '}
            <code className="font-tabular text-[#1A1917]">design-team</code>). The default{' '}
            <code className="font-tabular">Demo Room</code> resets on refresh — create or join your
            own room to save tasks permanently and see teammates’ 3-slot boards.
          </p>
        </div>

        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 linen-well p-1 rounded-full gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('join');
                setErrorMsg(null);
                if (/^team[\s_-]*leader$/i.test(memberRole.trim())) {
                  setMemberRole('Member');
                }
              }}
              className={`font-tabular text-[11px] font-medium py-2 min-h-[44px] sm:min-h-0 rounded-full flex items-center justify-center gap-1.5 transition-all ${
                mode === 'join'
                  ? 'bg-white text-[#1A1917] shadow-xs'
                  : 'text-[#5C5851] hover:text-[#1A1917]'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-[#E85226]" />
              <span>Join Team Room</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('create');
                setErrorMsg(null);
                setMemberRole('Team Leader');
                if (slug === DEFAULT_WORKSPACE_SLUG) setSlug('');
              }}
              className={`font-tabular text-[11px] font-medium py-2 min-h-[44px] sm:min-h-0 rounded-full flex items-center justify-center gap-1.5 transition-all ${
                mode === 'create'
                  ? 'bg-white text-[#1A1917] shadow-xs'
                  : 'text-[#5C5851] hover:text-[#1A1917]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 text-[#E85226]" />
              <span>Create New Room</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 bg-[#C2410C]/10 border border-[#C2410C]/25 rounded-xl flex items-start gap-2 text-xs text-[#9A3412]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C2410C]" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="ws-slug"
              className="block font-tabular text-[10.5px] tracking-wider text-[#5C5851] uppercase mb-1.5"
            >
              TEAM ROOM CODE (INVITE ID) *
            </label>
            <input
              id="ws-slug"
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder={mode === 'create' ? 'e.g. kopi-senja or sprint-alpha' : 'core-product-w50'}
              className="w-full px-3.5 py-2.5 bg-white border border-[#E5DFD3] focus:border-[#1A1917] rounded-xl font-tabular text-xs text-[#1A1917] placeholder:text-[#9A9488]"
            />
            <p className="text-[11px] text-[#5C5851] mt-1">
              Lowercase letters, numbers, or hyphens — share this code so teammates join the same board.
            </p>
          </div>

          <div>
            <label
              htmlFor="ws-passcode"
              className="flex items-center gap-1.5 font-tabular text-[10.5px] tracking-wider text-[#5C5851] uppercase mb-1.5"
            >
              <Lock className="w-3 h-3 text-[#D9481E]" />
              <span>
                {mode === 'create'
                  ? 'ROOM PASSCODE (OPTIONAL — RECOMMENDED FOR LIVE TEAMS)'
                  : 'ROOM PASSCODE (IF PROTECTED)'}
              </span>
            </label>
            <input
              id="ws-passcode"
              type="password"
              autoComplete="off"
              maxLength={64}
              value={roomPasscode}
              onChange={(e) => setRoomPasscode(e.target.value)}
              placeholder={
                mode === 'create'
                  ? 'e.g. medisync-2026 or 4829 (leave blank for open room)'
                  : 'Enter room passcode if this room is locked'
              }
              className="w-full px-3.5 py-2.5 bg-white border border-[#E5DFD3] focus:border-[#1A1917] rounded-xl font-tabular text-xs text-[#1A1917] placeholder:text-[#9A9488]"
            />
            <p className="text-[11px] text-[#5C5851] mt-1">
              {mode === 'create'
                ? 'Prevents strangers from joining with just your Room Code. Share the passcode only with your team.'
                : 'Required only if the room creator set a passcode.'}
            </p>
          </div>

          {mode === 'create' && (
            <>
              <div>
                <label
                  htmlFor="ws-name"
                  className="block font-tabular text-[10.5px] tracking-wider text-[#5C5851] uppercase mb-1.5"
                >
                  TEAM ROOM NAME
                </label>
                <input
                  id="ws-name"
                  type="text"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="e.g. Kopi Senja Crew or Design Team"
                  className="w-full px-3.5 py-2.5 bg-white border border-[#E5DFD3] focus:border-[#1A1917] rounded-xl text-sm text-[#1A1917] placeholder:text-[#9A9488]"
                />
              </div>

              <div>
                <label
                  htmlFor="ws-north-star"
                  className="block font-tabular text-[10.5px] tracking-wider text-[#5C5851] uppercase mb-1.5"
                >
                  WEEKLY GOAL
                </label>
                <input
                  id="ws-north-star"
                  type="text"
                  value={weeklyNorthStar}
                  onChange={(e) => setWeeklyNorthStar(e.target.value)}
                  placeholder="Primary weekly milestone to guard..."
                  className="w-full px-3.5 py-2.5 bg-white border border-[#E5DFD3] focus:border-[#1A1917] rounded-xl text-sm text-[#1A1917] placeholder:text-[#9A9488]"
                />
              </div>
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="ws-member-name"
                className="block font-tabular text-[10.5px] tracking-wider text-[#5C5851] uppercase mb-1.5"
              >
                YOUR NAME *
              </label>
              <input
                id="ws-member-name"
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="e.g. Alex Rivera"
                className="w-full px-3.5 py-2.5 bg-white border border-[#E5DFD3] focus:border-[#1A1917] rounded-xl text-sm text-[#1A1917] placeholder:text-[#9A9488]"
              />
            </div>

            <div>
              <label
                htmlFor="ws-member-role"
                className="block font-tabular text-[10.5px] tracking-wider text-[#5C5851] uppercase mb-1.5"
              >
                YOUR ROLE
              </label>
              {mode === 'create' ? (
                <div
                  id="ws-member-role"
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-xl text-sm font-medium text-[var(--ink-primary)] flex items-center justify-between gap-2"
                >
                  <span>Team Leader</span>
                  <span className="font-tabular text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-md bg-[var(--brand-tint)] text-[var(--brand-primary)]">
                    Room Creator
                  </span>
                </div>
              ) : (
                <input
                  id="ws-member-role"
                  type="text"
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value)}
                  placeholder="e.g. Member, Operations, Marketing, QA"
                  className="w-full px-3.5 py-2.5 bg-white border border-[#E5DFD3] focus:border-[#1A1917] rounded-xl text-sm text-[#1A1917] placeholder:text-[#9A9488]"
                />
              )}
            </div>
          </div>

          {mode === 'join' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-tabular text-[10px] text-[#5C5851] uppercase">Quick Role:</span>
              {Array.from(
                new Set(
                  availableRoles.length > 0
                    ? availableRoles.filter((r) => !/^team[\s_-]*leader$/i.test(r))
                    : ['Member', 'Operations', 'Marketing', 'QA']
                )
              )
                .slice(0, 5)
                .map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMemberRole(preset)}
                    className={`font-tabular text-[10.5px] px-2.5 py-1 rounded-full border transition-colors ${
                      memberRole.trim().toLowerCase() === preset.toLowerCase()
                        ? 'bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-transparent'
                        : 'bg-[var(--bg-surface)] text-[var(--ink-body)] border-[var(--border-default)] hover:border-[var(--border-hover)]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
            </div>
          )}

          <div className="pt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DFD3]">
            {currentSession.workspaceSlug !== DEFAULT_WORKSPACE_SLUG ? (
              <button
                type="button"
                onClick={() => {
                  setMode('join');
                  setSlug(DEFAULT_WORKSPACE_SLUG);
                }}
                className="font-tabular text-[11px] text-[#5C5851] hover:text-[#1A1917] underline min-h-[44px] sm:min-h-0 inline-flex items-center"
              >
                Reset to Demo ({DEFAULT_WORKSPACE_SLUG})
              </button>
            ) : (
              <span className="text-[11px] text-[#5C5851]">
                Custom rooms save automatically in the cloud
              </span>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="paper-btn-ghost font-tabular text-xs px-4 py-2 min-h-[44px] sm:min-h-0 rounded-full"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="paper-btn-primary font-tabular text-xs font-semibold px-5 py-2 min-h-[44px] sm:min-h-0 rounded-full disabled:opacity-50"
              >
                {isSubmitting
                  ? 'Connecting...'
                  : mode === 'create'
                  ? 'Create & Enter'
                  : 'Join Team Room'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

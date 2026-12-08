import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  ClipboardCheck,
  Megaphone,
  Plus,
  Reply,
  Send,
  Settings2,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import type { NotificationKind, TeamNotificationRecord } from '../shared/types';
import { isLeaderRole } from '../shared/role-utils';

export interface NotificationPrefs {
  handoffs: boolean;
  availableTasks: boolean;
  fromLeader: boolean;
  allTeamSummaries: boolean;
}

const PREFS_STORAGE_KEY = 'nottoday_notification_prefs';

function getDefaultPrefs(role: string): NotificationPrefs {
  const leader = isLeaderRole(role);
  return {
    handoffs: true,
    availableTasks: true,
    fromLeader: true,
    allTeamSummaries: leader,
  };
}

function loadPrefs(role: string): NotificationPrefs {
  try {
    const raw = window.localStorage.getItem(`${PREFS_STORAGE_KEY}_${role.trim().toLowerCase()}`);
    if (!raw) return getDefaultPrefs(role);
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    const defaults = getDefaultPrefs(role);
    return {
      handoffs: typeof parsed.handoffs === 'boolean' ? parsed.handoffs : defaults.handoffs,
      availableTasks:
        typeof parsed.availableTasks === 'boolean'
          ? parsed.availableTasks
          : defaults.availableTasks,
      fromLeader:
        typeof parsed.fromLeader === 'boolean' ? parsed.fromLeader : defaults.fromLeader,
      allTeamSummaries:
        typeof parsed.allTeamSummaries === 'boolean'
          ? parsed.allTeamSummaries
          : defaults.allTeamSummaries,
    };
  } catch {
    return getDefaultPrefs(role);
  }
}

interface NotificationsDrawerProps {
  notifications: TeamNotificationRecord[];
  currentMemberName: string;
  currentMemberRole: string;
  teammateNames: string[];
  isBusy?: boolean;
  onMarkAllRead: () => Promise<void> | void;
  onMarkOneRead?: (id: string) => Promise<void> | void;
  onSendLeaderNudge?: (payload: { recipient: string; message: string }) => void;
  onAddTaskToDump?: (notif: TeamNotificationRecord) => void;
  existingDumpTitles?: string[];
  onClose?: () => void;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getKindMeta(kind: NotificationKind): {
  label: string;
  badgeClass: string;
  Icon: typeof ClipboardCheck;
} {
  switch (kind) {
    case 'EOD_SUMMARY':
      return {
        label: 'Leader Digest',
        badgeClass: 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25',
        Icon: ClipboardCheck,
      };
    case 'OVERLAP_ALERT':
      return {
        label: 'Overlap Alert',
        badgeClass: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
        Icon: Sparkles,
      };
    case 'LEADER_NUDGE':
      return {
        label: 'From Leader',
        badgeClass: 'bg-[#1A1917] text-white border-[#1A1917]',
        Icon: Megaphone,
      };
    case 'TASK_AVAILABLE':
      return {
        label: 'Open Task',
        badgeClass: 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25',
        Icon: Sparkles,
      };
    case 'HANDOFF_TAG':
    default:
      return {
        label: 'Role Handoff',
        badgeClass: 'bg-[#D9481E]/10 text-[#D9481E] border-[#D9481E]/25',
        Icon: Tag,
      };
  }
}

function formatRecipientLabel(recipient: string): string {
  const upper = recipient.trim().toUpperCase();
  if (upper === 'TEAM_LEAD') return 'Team Leader';
  if (upper === 'ALL' || upper === 'ALL_TEAM') return 'Whole Team';
  return recipient;
}

export function NotificationsDrawer({
  notifications,
  currentMemberName,
  currentMemberRole,
  teammateNames,
  isBusy = false,
  onMarkAllRead,
  onMarkOneRead,
  onSendLeaderNudge,
  onAddTaskToDump,
  existingDumpTitles = [],
  onClose,
}: NotificationsDrawerProps) {
  const isLeader = isLeaderRole(currentMemberRole);
  const [scope, setScope] = useState<'role' | 'all'>(() => (isLeader ? 'all' : 'role'));
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadPrefs(currentMemberRole));

  const [nudgeRecipient, setNudgeRecipient] = useState(isLeader ? 'ALL' : 'TEAM_LEAD');
  const [nudgeText, setNudgeText] = useState('');
  const nudgeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNudgeRecipient(isLeader ? 'ALL' : 'TEAM_LEAD');
  }, [isLeader]);

  const handleQuickReply = (senderName: string) => {
    const cleanSender = senderName.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const matchedTeammate = teammateNames.find(
      (n) => n.trim().toLowerCase() === cleanSender.toLowerCase()
    );
    if (matchedTeammate) {
      setNudgeRecipient(matchedTeammate);
    } else if (/lead|leader|manager|founder/i.test(senderName)) {
      setNudgeRecipient('TEAM_LEAD');
    } else {
      setNudgeRecipient(cleanSender || 'ALL');
    }
    nudgeInputRef.current?.focus();
  };

  useEffect(() => {
    setPrefs(loadPrefs(currentMemberRole));
    setScope(isLeaderRole(currentMemberRole) ? 'all' : 'role');
  }, [currentMemberRole]);

  const updatePref = (key: keyof NotificationPrefs) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem(
          `${PREFS_STORAGE_KEY}_${currentMemberRole.trim().toLowerCase()}`,
          JSON.stringify(next)
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const visibleNotifications = useMemo(() => {
    const roleLower = currentMemberRole.trim().toLowerCase();
    const nameLower = currentMemberName.trim().toLowerCase();

    return notifications.filter((item) => {
      // First apply user preference toggles
      if (item.kind === 'EOD_SUMMARY' && !prefs.allTeamSummaries && scope === 'role') {
        return false;
      }
      if (
        (item.kind === 'HANDOFF_TAG' || item.kind === 'OVERLAP_ALERT') &&
        !prefs.handoffs
      ) {
        return false;
      }
      if (item.kind === 'TASK_AVAILABLE' && !prefs.availableTasks) {
        return false;
      }
      if (item.kind === 'LEADER_NUDGE' && !prefs.fromLeader) {
        return false;
      }

      if (scope === 'all') return true;

      // Smart Role-Scoped Matching
      const rec = item.recipient_name.trim().toLowerCase();
      if (isLeader) {
        // Team Leader's "For My Role" inbox focuses strictly on completed task reviews (TEAM_LEAD),
        // blocker escalations, or items addressed directly to Team Leader — peer-to-peer handoffs stay in "All Team".
        return (
          rec === 'team_lead' ||
          rec === 'all' ||
          rec === 'all_team' ||
          rec.includes('team leader') ||
          rec.includes(nameLower)
        );
      }
      if (rec === 'all') return true;
      if (item.kind === 'LEADER_NUDGE') return rec === 'all' || rec.includes(nameLower) || rec.includes(roleLower);
      if (rec.includes(nameLower) || (roleLower && roleLower !== 'member' && rec.includes(roleLower))) {
        return true;
      }
      if (item.kind === 'TASK_AVAILABLE') return true;
      return false;
    });
  }, [notifications, prefs, scope, isLeader, currentMemberName, currentMemberRole]);

  const unreadCount = visibleNotifications.filter((n) => !n.is_read).length;

  const handleNudgeSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nudgeText.trim();
    if (!trimmed || !onSendLeaderNudge) return;
    onSendLeaderNudge({ recipient: nudgeRecipient, message: trimmed });
    setNudgeText('');
  };

  return (
    <div className="h-full flex flex-col bg-[#F6F3EC] text-[#1A1917]">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#E5DFD3] bg-white/75 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 font-tabular text-[10.5px] uppercase tracking-wider text-[#D9481E]">
            <Bell className="w-3.5 h-3.5" />
            <span>
              {isLeader ? 'Team Leader Inbox · All Alerts' : `Role Inbox · ${currentMemberRole}`}
            </span>
          </div>
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1A1917] truncate">
            Notifications ({unreadCount > 0 ? `${unreadCount} unread` : visibleNotifications.length})
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowPrefs((p) => !p)}
            aria-label="Notification preferences"
            title="Customize which alerts your role receives"
            className={`w-10 h-10 sm:w-8 sm:h-8 rounded-full border flex items-center justify-center transition-colors ${
              showPrefs
                ? 'bg-[#1A1917] text-white border-[#1A1917]'
                : 'bg-white border-[#E5DFD3] text-[#5C5851] hover:text-[#1A1917]'
            }`}
          >
            <Settings2 className="w-4 h-4" />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Notifications drawer"
              className="w-10 h-10 sm:w-8 sm:h-8 rounded-full bg-white border border-[#E5DFD3] hover:border-[#CFC7B7] text-[#5C5851] hover:text-[#1A1917] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Role Filter Bar + Mark All Read */}
      <div className="px-5 py-2.5 border-b border-[#E5DFD3] flex flex-wrap items-center justify-between gap-2 bg-[#F6F3EC]">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-full linen-well">
          <button
            type="button"
            onClick={() => setScope('role')}
            className={`font-tabular text-[11px] px-3 py-1 rounded-full transition-colors ${
              scope === 'role'
                ? 'bg-white text-[#1A1917] shadow-2xs font-medium'
                : 'text-[#5C5851] hover:text-[#1A1917]'
            }`}
          >
            For My Role
          </button>
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`font-tabular text-[11px] px-3 py-1 rounded-full transition-colors ${
              scope === 'all'
                ? 'bg-white text-[#1A1917] shadow-2xs font-medium'
                : 'text-[#5C5851] hover:text-[#1A1917]'
            }`}
          >
            All Team ({notifications.length})
          </button>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onMarkAllRead()}
            className="paper-btn-ghost font-tabular text-[10.5px] font-medium px-2.5 py-1 rounded-full inline-flex items-center gap-1 disabled:opacity-50"
          >
            <CheckCheck className="w-3 h-3 text-[#0F766E]" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      {/* Collapsible 4-Toggle Role Alert Preferences */}
      {showPrefs && (
        <div className="px-5 py-3.5 border-b border-[#E5DFD3] bg-white/80 space-y-2.5">
          <div className="font-tabular text-[10.5px] uppercase tracking-wider text-[#5C5851]">
            Alert Rules for {currentMemberRole}
          </div>
          {(
            [
              { key: 'handoffs' as const, label: 'Handoffs & tasks tagged to my role' },
              { key: 'availableTasks' as const, label: 'Open tasks available for my role' },
              { key: 'fromLeader' as const, label: 'Updates & nudges from Team Leader' },
              { key: 'allTeamSummaries' as const, label: 'All team end-of-day summaries' },
            ] as const
          ).map((item) => (
            <label
              key={item.key}
              className="flex items-center gap-2.5 text-xs text-[#1A1917] cursor-pointer"
            >
              <input
                type="checkbox"
                checked={prefs[item.key]}
                onChange={() => updatePref(item.key)}
                className="w-4 h-4 accent-[#0F766E] rounded"
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      )}

      {/* Team / Coworker Nudge Composer (Available for ALL roles — Leader or Peer!) */}
      {onSendLeaderNudge && (
        <form
          onSubmit={handleNudgeSubmit}
          className="px-5 py-3.5 border-b border-[#E5DFD3] bg-[#EBE6DB]/55 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-tabular text-[10.5px] uppercase tracking-wider text-[#1A1917] inline-flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5 text-[#D9481E]" />
              <span>{isLeader ? 'Send Leader Nudge' : 'Nudge Coworker / Leader'}</span>
            </span>
            <select
              aria-label="Nudge recipient"
              value={nudgeRecipient}
              onChange={(e) => setNudgeRecipient(e.target.value)}
              className="text-[11px] font-tabular bg-white border border-[#E5DFD3] rounded-full px-2.5 py-1 text-[#1A1917]"
            >
              {!isLeader && <option value="TEAM_LEAD">Team Leader</option>}
              <option value="ALL">Whole Team</option>
              {teammateNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {nudgeRecipient !== 'ALL' &&
                nudgeRecipient !== 'TEAM_LEAD' &&
                !teammateNames.includes(nudgeRecipient) && (
                  <option value={nudgeRecipient}>{nudgeRecipient}</option>
                )}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={nudgeInputRef}
              type="text"
              value={nudgeText}
              onChange={(e) => setNudgeText(e.target.value)}
              maxLength={180}
              placeholder={
                isLeader
                  ? "Nudge team or clarify today's priority..."
                  : 'Ping a teammate or Team Leader with a quick update...'
              }
              className="flex-1 min-w-0 px-3 py-2 rounded-full bg-white border border-[#E5DFD3] text-xs text-[#1A1917] placeholder:text-[#78716C]"
            />
            <button
              type="submit"
              disabled={!nudgeText.trim()}
              aria-label="Send nudge"
              className="paper-btn-primary px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-45 shrink-0"
            >
              <Send className="w-3 h-3" />
              <span>Send</span>
            </button>
          </div>
        </form>
      )}

      {/* Notification List */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-3">
        {visibleNotifications.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <Bell className="w-6 h-6 text-[#5C5851] mx-auto" />
            <p className="text-sm font-medium text-[#3A3732]">
              {notifications.length === 0
                ? 'No team notifications yet.'
                : `No alerts matching your role (${currentMemberRole}) right now.`}
            </p>
            <p className="text-xs text-[#5C5851] max-w-xs mx-auto leading-relaxed">
              {notifications.length === 0
                ? 'Wrap up your day or click Simulate Team Update in the Team drawer to see live role handoffs.'
                : 'Switch to "All Team" above or adjust your role alert rules via the gear icon.'}
            </p>
          </div>
        ) : (
          visibleNotifications.map((item) => {
            const { label, badgeClass, Icon } = getKindMeta(item.kind);
            return (
              <article
                key={item.id}
                className={`linen-card rounded-2xl p-4 space-y-2 transition-colors ${
                  item.is_read ? 'opacity-75' : 'border-[#D9481E]/30 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 font-tabular text-[10px] font-medium px-2.5 py-0.5 rounded-full border ${badgeClass}`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span>{label}</span>
                    </span>
                    <span className="font-tabular text-[10.5px] text-[#5C5851]">
                      {formatTimestamp(item.created_at)}
                    </span>
                  </div>

                  {!item.is_read && (
                    <span className="inline-flex items-center gap-1 font-tabular text-[10px] text-[#D9481E] shrink-0">
                      <span className="w-2 h-2 rounded-full bg-[#D9481E]" />
                      <span>New</span>
                    </span>
                  )}
                </div>

                <div className="font-tabular text-[11px] text-[#5C5851] truncate">
                  <strong className="text-[#1A1917]">{item.sender_name}</strong> →{' '}
                  <span className="text-[#3A3732]">{formatRecipientLabel(item.recipient_name)}</span>
                </div>

                <p className="text-sm text-[#1A1917] leading-relaxed break-words">
                  {item.message}
                </p>

                {item.related_task && (
                  <div className="px-3 py-1.5 rounded-xl bg-[#F6F3EC] border border-[#E5DFD3] text-xs text-[#3A3732] break-words line-clamp-2">
                    <span className="font-tabular text-[10px] uppercase tracking-wider text-[#5C5851] mr-1.5">
                      Task:
                    </span>
                    {item.related_task}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  {(() => {
                    const recLower = item.recipient_name.trim().toLowerCase();
                    const selfLower = currentMemberName.trim().toLowerCase();
                    const isAddressedToMe =
                      recLower === selfLower ||
                      recLower.startsWith(`${selfLower} (`) ||
                      recLower === 'all_team' ||
                      recLower === 'all';
                    const isLeaderReviewItem =
                      isLeader &&
                      item.kind === 'EOD_SUMMARY' &&
                      recLower === 'team_lead' &&
                      Boolean(item.related_task);
                    const canAddToMyDump =
                      Boolean(item.related_task) &&
                      Boolean(onAddTaskToDump) &&
                      ((!isLeader && isAddressedToMe) || isLeaderReviewItem);

                    if (!canAddToMyDump || !item.related_task || !onAddTaskToDump) {
                      return <span />;
                    }

                    const expectedTitle = isLeaderReviewItem
                      ? `Review ${item.sender_name}'s work: ${item.related_task}`
                      : item.related_task;
                    const alreadyInDump = existingDumpTitles.some(
                      (t) =>
                        t.trim().toLowerCase() === expectedTitle.trim().toLowerCase() ||
                        t.trim().toLowerCase() === item.related_task!.trim().toLowerCase()
                    );
                    return alreadyInDump ? (
                      <span className="inline-flex items-center gap-1 font-tabular text-[10.5px] px-2.5 py-1 rounded-full bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/25">
                        <Check className="w-3 h-3" />
                        <span>In Morning Dump</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAddTaskToDump(item)}
                        className="inline-flex items-center gap-1 font-tabular text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-[#1A1917] text-white hover:opacity-90 transition-opacity"
                      >
                        <Plus className="w-3 h-3" />
                        <span>{isLeaderReviewItem ? 'Add Review to Dump' : 'Add to My Dump'}</span>
                      </button>
                    );
                  })()}

                  <div className="flex items-center gap-3 shrink-0">
                    {onSendLeaderNudge &&
                      !item.sender_name
                        .trim()
                        .toLowerCase()
                        .startsWith(currentMemberName.trim().toLowerCase()) && (
                        <button
                          type="button"
                          onClick={() => handleQuickReply(item.sender_name)}
                          className="inline-flex items-center gap-1 font-tabular text-[11px] text-[#3A3732] hover:text-[#D9481E]"
                        >
                          <Reply className="w-3 h-3" />
                          <span>Reply</span>
                        </button>
                      )}

                    {!item.is_read &&
                      onMarkOneRead &&
                      (() => {
                        const recLower = item.recipient_name.trim().toLowerCase();
                        const selfLower = currentMemberName.trim().toLowerCase();
                        const canMarkRead =
                          isLeader ||
                          recLower === selfLower ||
                          recLower.startsWith(`${selfLower} (`) ||
                          recLower === 'all_team' ||
                          recLower === 'all';
                        if (!canMarkRead) return null;
                        return (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onMarkOneRead(item.id)}
                            className="font-tabular text-[11px] text-[#0F766E] hover:underline disabled:opacity-50"
                          >
                            Mark read
                          </button>
                        );
                      })()}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}

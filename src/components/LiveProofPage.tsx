import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { HydratedAuditRun } from '../shared/types';

export type LiveAuditBanner =
  | {
      kind: 'success';
      title: string;
      detail: string;
    }
  | {
      kind: 'error' | 'warning';
      statusCode: number;
      title: string;
      detail: string;
    };

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface LiveAuditBannerToastProps {
  banner: LiveAuditBanner | null;
  onDismissBanner: () => void;
}

export function LiveAuditBannerToast({
  banner,
  onDismissBanner,
}: LiveAuditBannerToastProps) {
  if (!banner) return null;

  return (
    <div
      role="alert"
      className={`mx-4 sm:mx-8 mt-4 px-4 py-3 rounded-2xl border flex items-start justify-between gap-3 text-xs ${
        banner.kind === 'success'
          ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#115E59]'
          : banner.kind === 'warning'
          ? 'bg-[#FEF3C7] border-[#FDE68A] text-[#92400E]'
          : 'bg-[#C2410C]/10 border-[#C2410C]/28 text-[#9A3412]'
      }`}
    >
      <div className="space-y-0.5 min-w-0">
        <div className="flex items-center gap-1.5 font-tabular text-[11px] font-semibold">
          {banner.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F766E]" />
          ) : banner.kind === 'warning' ? (
            <ShieldAlert className="w-4 h-4 shrink-0 text-[#B45309]" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-[#C2410C]" />
          )}
          <span className="break-all">{banner.title}</span>
        </div>
        <p className="leading-relaxed break-words">{banner.detail}</p>
      </div>

      <button
        type="button"
        onClick={onDismissBanner}
        className="font-tabular text-[11px] font-semibold underline shrink-0 min-h-[44px] sm:min-h-0 px-2 inline-flex items-center"
      >
        Dismiss
      </button>
    </div>
  );
}

interface ProofLedgerSectionProps {
  runs: HydratedAuditRun[];
  isLoadingLedger: boolean;
  ledgerError: string | null;
  onRetry?: () => Promise<void> | void;
}

export function ProofLedgerSection({
  runs,
  isLoadingLedger,
  ledgerError,
  onRetry,
}: ProofLedgerSectionProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [visibleCount, setVisibleCount] = useState(5);
  const visibleRuns = runs.slice(0, visibleCount);
  const hasMoreRuns = runs.length > visibleCount;

  useEffect(() => {
    if (runs.length > 0) {
      setExpandedIds((prev) => {
        if (prev.size > 0) return prev;
        return new Set([runs[0].id]);
      });
    }
  }, [runs]);

  const toggleRun = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section className="linen-card rounded-[22px] overflow-hidden min-w-0">
      <div className="px-5 py-4 border-b border-[#E5DFD3] bg-white/75 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-[-0.02em] text-[#1A1917]">
            Live AI Audit History ({runs.length})
          </h2>
          <p className="text-xs text-[#5C5851] mt-0.5">
            Latest run expanded below — click any past run to inspect verdicts.
          </p>
        </div>

        <span className="font-tabular text-[10.5px] px-3 py-1 bg-[#F6F3EC] border border-[#E5DFD3] rounded-full text-[#3E3B36] shrink-0">
          READ-ONLY POSTGRES LEDGER
        </span>
      </div>

      {ledgerError && (
        <div
          role="alert"
          className="m-4 p-3.5 bg-[#C2410C]/10 border border-[#C2410C]/25 rounded-xl text-xs text-[#9A3412] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C2410C]" />
            <span className="break-words">{ledgerError}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              disabled={isLoadingLedger}
              onClick={() => void onRetry()}
              className="min-h-[44px] sm:min-h-0 px-3.5 py-1.5 rounded-full bg-white border border-[#C2410C]/30 text-[#9A3412] hover:bg-[#FEF2F2] font-tabular text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLedger ? 'animate-spin' : ''}`} />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {isLoadingLedger && runs.length === 0 ? (
        <div className="p-6 space-y-3 animate-pulse" aria-busy="true" aria-label="Loading persisted live AI runs">
          <div className="h-4 w-48 rounded-full bg-[#EBE6DB]" />
          <div className="h-14 w-full rounded-xl bg-[#EBE6DB]/75" />
          <div className="h-14 w-full rounded-xl bg-[#EBE6DB]/60" />
        </div>
      ) : runs.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <Cpu className="w-6 h-6 text-[#5C5851] mx-auto" />
          <p className="font-tabular text-xs text-[#3E3B36]">
            NO LIVE AI CHECKS SAVED YET.
          </p>
          <p className="text-xs text-[#5C5851]">
            Run an audit on <strong className="text-[#1A1917]">Live AI</strong> to see it persisted here, or explore the free{' '}
            <strong className="text-[#1A1917]">Interactive Demo</strong>.
          </p>
        </div>
      ) : (
        <>
          <div className="divide-y divide-[#E5DFD3]">
            {visibleRuns.map((run, idx) => {
            const isExpanded = expandedIds.has(run.id);
            const latencySec = `${(run.latency_ms / 1000).toFixed(1)}s`;
            return (
              <article key={run.id} className="bg-[var(--bg-surface)]">
                <button
                  type="button"
                  onClick={() => toggleRun(run.id)}
                  aria-expanded={isExpanded}
                  className="w-full text-left px-5 py-3.5 hover:bg-[var(--bg-subtle)] transition-colors flex flex-wrap items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {idx === 0 && (
                        <span className="font-tabular text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#0F766E] text-white shrink-0">
                          Latest
                        </span>
                      )}
                      <span className="text-sm font-semibold text-[#1A1917] truncate">
                        {run.session_label}
                      </span>
                      <span className="font-tabular text-[10.5px] px-2.5 py-0.5 bg-[var(--ink-primary)] text-[var(--bg-canvas)] rounded-full whitespace-nowrap shrink-0">
                        {run.model_used}
                      </span>
                      <span className="font-tabular text-[10.5px] text-[#5C5851] whitespace-nowrap shrink-0">
                        {latencySec} · {formatTimestamp(run.created_at)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 font-tabular text-[10.5px] shrink-0">
                    <span className="px-2.5 py-0.5 bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/25 rounded-full whitespace-nowrap">
                      {run.aligned_count} On Goal
                    </span>
                    <span className="px-2.5 py-0.5 bg-[#C2410C]/10 text-[#C2410C] border border-[#C2410C]/20 rounded-full whitespace-nowrap">
                      {run.bounced_count} Bounced
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-[#5C5851]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#5C5851]" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-5 pb-5 pt-1 space-y-3">
                    <div className="px-3.5 py-2.5 linen-well rounded-xl text-xs text-[#1A1917] flex flex-wrap items-baseline justify-between gap-2">
                      <div className="min-w-0 flex-1 break-words">
                        <span className="font-tabular text-[10px] uppercase tracking-wider text-[#5C5851] mr-2">
                          WEEKLY GOAL:
                        </span>
                        <span className="font-medium">{run.weekly_north_star}</span>
                      </div>
                      <span
                        title={run.id}
                        className="font-tabular text-[10px] text-[#5C5851] whitespace-nowrap shrink-0"
                      >
                        id: {run.id.slice(0, 8)}…
                      </span>
                    </div>

                    <div className="divide-y divide-[#E5DFD3] border border-[#E5DFD3] rounded-xl overflow-hidden bg-white/90">
                      {run.items.map((item) => {
                        const isAligned = item.verdict === 'ALIGNED';
                        const isBusywork = item.verdict === 'BUSYWORK';
                        return (
                          <div
                            key={item.id}
                            className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="space-y-1 min-w-0 flex-1">
                              <p className="text-sm sm:text-[15px] font-medium text-[#1A1917] break-words">
                                {item.task_title}
                              </p>
                              <p className="text-xs sm:text-[13.5px] text-[#5C5851] break-words italic leading-relaxed">
                                “{item.diagnosis}”
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 font-tabular text-[10.5px]">
                              <span className={isAligned ? 'text-[#0F766E] font-semibold' : 'text-[#C2410C] font-semibold'}>
                                {item.alignment_score}%
                              </span>
                              <span
                                className={`px-2.5 py-0.5 border rounded-full whitespace-nowrap ${
                                  isAligned
                                    ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                                    : isBusywork
                                    ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
                                    : 'bg-[#C2410C]/10 text-[#C2410C] border-[#C2410C]/20'
                                }`}
                              >
                                {isAligned ? 'On Goal' : isBusywork ? 'Busywork' : 'Off-Goal'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
          </div>
          {hasMoreRuns && (
            <div className="px-5 py-4 border-t border-[var(--border-default)] flex items-center justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + 5)}
                className="paper-btn-ghost text-xs font-semibold px-4 py-2 min-h-[44px] sm:min-h-[36px] rounded-lg"
              >
                Load More Runs ({runs.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

import { useMemo, useState } from 'react';
import { ArrowUpRight, Snowflake, Trash2, X } from 'lucide-react';
import type { IceboxItemRecord } from '../shared/types';

type IceboxFilter = 'ALL' | 'SCOPE_CREEP' | 'BUSYWORK';

interface IceboxPanelProps {
  items: IceboxItemRecord[];
  busyIds: Set<string>;
  onRestoreToGate: (item: IceboxItemRecord) => Promise<void> | void;
  onDeletePermanently: (id: string) => Promise<void> | void;
  onClose?: () => void;
}

export function IceboxPanel({
  items,
  busyIds,
  onRestoreToGate,
  onDeletePermanently,
  onClose,
}: IceboxPanelProps) {
  const [filter, setFilter] = useState<IceboxFilter>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filter === 'ALL') return items;
    return items.filter((i) => i.bounce_category === filter);
  }, [items, filter]);

  return (
    <div className="h-full flex flex-col bg-[#F6F3EC] text-[#1A1917]">
      <div className="px-5 py-4 border-b border-[#E5DFD3] bg-white/75 flex items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 font-tabular text-[10.5px] uppercase tracking-wider text-[#E85226]">
            <Snowflake className="w-3.5 h-3.5" />
            <span>Zero-Guilt Parking</span>
          </div>
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#1A1917]">
            Parked for Later ({items.length})
          </h2>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Icebox drawer"
            className="w-11 h-11 sm:w-8 sm:h-8 rounded-full bg-white border border-[#E5DFD3] hover:border-[#CFC7B7] text-[#5C5851] hover:text-[#1A1917] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="px-5 py-3 border-b border-[#E5DFD3] flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'ALL', label: `All (${items.length})` },
            { id: 'SCOPE_CREEP', label: 'Off-Goal' },
            { id: 'BUSYWORK', label: 'Busywork' },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setFilter(pill.id)}
            className={`font-tabular text-[11px] px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-full border transition-colors ${
              filter === pill.id
                ? 'bg-[#1A1917] text-white border-[#1A1917]'
                : 'bg-white/80 text-[#5C5851] border-[#E5DFD3] hover:text-[#1A1917]'
            }`}
          >
            {pill.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-3">
        {filtered.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <Snowflake className="w-6 h-6 text-[#5C5851] mx-auto" />
            <p className="text-sm font-medium text-[#3E3B36]">
              {items.length === 0
                ? 'Nothing parked yet.'
                : filter === 'SCOPE_CREEP'
                ? 'No Off-Goal tasks parked.'
                : 'No Busywork tasks parked.'}
            </p>
            <p className="text-xs text-[#5C5851]">
              Distractions caught by the Bouncer appear here safely.
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const isBusy = busyIds.has(item.id);
            return (
              <div
                key={item.id}
                className="linen-card rounded-2xl p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center gap-2 font-tabular text-[10.5px]">
                  <span
                    className={`px-2 py-0.5 rounded-full border ${
                      item.bounce_category === 'BUSYWORK'
                        ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
                        : 'bg-[#C2410C]/10 text-[#C2410C] border-[#C2410C]/20'
                    }`}
                  >
                    {item.bounce_category === 'SCOPE_CREEP' ? 'Off-Goal' : 'Busywork'}
                  </span>
                  <span className="text-[#5C5851]">{item.alignment_score}% fit</span>
                  <span className="text-[#CFC7B7]">·</span>
                  <span className="text-[#5C5851]">{item.parked_label}</span>
                </div>

                <p className="text-sm font-medium text-[#1A1917] break-words">{item.title}</p>
                {item.diagnosis && (
                  <p className="text-xs text-[#5C5851] leading-relaxed break-words line-clamp-3">
                    {item.diagnosis}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onRestoreToGate(item)}
                    className="paper-btn-ghost font-tabular text-[11px] px-3.5 py-1.5 min-h-[44px] sm:min-h-0 rounded-full inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>{isBusy ? 'Moving...' : 'Move to Today'}</span>
                  </button>
                  {confirmDeleteId === item.id ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeletePermanently(item.id);
                        }}
                        className="font-tabular text-[11px] px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-full bg-[#C2410C] text-white disabled:opacity-50"
                      >
                        Delete?
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="font-tabular text-[11px] px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-full bg-white border border-[#E5DFD3] text-[#5C5851]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(item.id)}
                      aria-label={`Remove ${item.title}`}
                      title="Remove permanently"
                      className="w-11 h-11 sm:w-8 sm:h-8 rounded-full bg-white border border-[#E5DFD3] text-[#5C5851] hover:text-[#C2410C] hover:border-[#C2410C]/35 flex items-center justify-center disabled:opacity-50 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

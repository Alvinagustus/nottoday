import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  Lock,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Users,
} from 'lucide-react';
import type { AppRoute } from './HeaderBar';
import { KineticPhraseRotator } from './KineticPhraseRotator';
import { SilkShaderBackground } from './SilkShaderBackground';

const HERO_PHRASES = ['busywork.', 'Slack pings.', 'random requests.', 'side quests.'];

interface LandingPageProps {
  onNavigate: (route: AppRoute) => void;
  totalRunsStored: number;
}

const PREVIEW_ALIGNED = [
  {
    title: 'Fix Stripe webhook retry race on live checkout',
    score: 96,
    role: 'BACKEND',
  },
  {
    title: 'Verify mobile checkout flow on staging build',
    score: 91,
    role: 'QA',
  },
  {
    title: 'Publish launch pricing page before 4 PM cutoff',
    score: 88,
    role: 'FRONTEND',
  },
];

const PREVIEW_BOUNCED = [
  {
    title: 'Explore dark-mode confetti micro-animation',
    score: 18,
    verdict: 'BUSYWORK',
  },
  {
    title: 'Draft Q4 native Apple Watch companion spec',
    score: 12,
    verdict: 'SCOPE CREEP',
  },
];

export function LandingPage({ onNavigate, totalRunsStored }: LandingPageProps) {
  const [previewTab, setPreviewTab] = useState<'aligned' | 'bounced'>('aligned');

  return (
    <div className="w-full flex flex-col">
      {/* ================================================================ */}
      {/* HERO: COMMITTED TERRACOTTA FIELD + INTERACTIVE MORNING GATE      */}
      {/* ================================================================ */}
      <section className="relative w-full overflow-hidden border-b border-[var(--border-default)]">
        <SilkShaderBackground className="opacity-95" />
        <div className="relative z-10 max-w-[1680px] mx-auto px-4 sm:px-8 py-6 sm:py-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden border border-[var(--border-default)] shadow-sm">
            {/* Left: Saturated Terracotta Field (Committed Color Strategy, WCAG AA in Light & Dark) */}
            <div className="lg:col-span-6 bg-[var(--brand-surface)] text-[#faf7f2] p-8 sm:p-12 flex flex-col justify-between gap-8 transition-colors">
              <div className="space-y-5">
                <h1 className="text-4xl sm:text-5xl font-extrabold leading-[1.03] tracking-[-0.03em] text-[#faf7f2] text-balance">
                  <span className="block">Protect your focus from</span>
                  <span className="block h-[1.24em] overflow-hidden whitespace-nowrap text-[1.12em] text-[var(--brand-hero-accent)]">
                    <KineticPhraseRotator phrases={HERO_PHRASES} />
                  </span>
                </h1>

                <p className="text-base sm:text-lg text-[#faf7f2]/90 leading-relaxed max-w-[46ch]">
                  Teams do not miss goals from lack of effort—they burn out saying yes to Slack
                  pings, polish work, and side quests. NotToday filters your morning dump against one
                  Weekly Goal so you lock 3 real outcomes.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('simulator')}
                    className="group min-h-[46px] px-6 py-3 rounded-full bg-[#faf7f2] text-[#1d1512] text-sm font-bold inline-flex items-center gap-2 hover:bg-white transition-colors"
                  >
                    <span>Try Interactive Demo</span>
                    <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate('live')}
                    className="group min-h-[46px] px-6 py-3 rounded-full border border-[#faf7f2]/40 text-[#faf7f2] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#faf7f2]/10 transition-colors"
                  >
                    <Sparkles className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:scale-110" />
                    <span>Launch Live AI</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-4 border-t border-[#faf7f2]/20 text-xs text-[#faf7f2]/85">
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>No login required</span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('ai-proof')}
                  className="inline-flex items-center gap-2 font-semibold text-[#faf7f2] hover:underline py-1"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    Inspect live Postgres AI proof ({totalRunsStored}{' '}
                    {totalRunsStored === 1 ? 'run' : 'runs'} logged) →
                  </span>
                </button>
              </div>
            </div>

            {/* Right: Bone-Paper Interactive Morning Gate Preview */}
            <div className="lg:col-span-6 bg-[var(--bg-surface-solid)] p-6 sm:p-8 flex flex-col justify-center">
              <div className="rounded-xl border border-[var(--border-default)] overflow-hidden bg-[var(--bg-canvas)]">
              <div className="px-6 py-4 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-tabular text-[11px] uppercase tracking-wider text-[var(--ink-muted)]">
                    Weekly Goal
                  </div>
                  <div className="text-sm font-semibold text-[var(--ink-primary)] truncate">
                    Ship checkout v2 with 100 paid orders
                  </div>
                </div>
                <span
                  className="font-tabular text-[11px] font-medium px-2 py-1 rounded-md shrink-0"
                  style={{
                    backgroundColor: 'var(--success-tint)',
                    color: 'var(--success)',
                  }}
                >
                  3 / 3 LOCKED
                </span>
              </div>

              <div className="px-6 pt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTab('aligned')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    previewTab === 'aligned'
                      ? 'bg-[var(--ink-primary)] text-[var(--bg-canvas)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  Today’s 3 (Aligned)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('bounced')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    previewTab === 'bounced'
                      ? 'bg-[var(--brand-primary)] text-white'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <Snowflake className="w-3.5 h-3.5 shrink-0" />
                  <span>Bounced to Icebox (2)</span>
                </button>
              </div>

              <div key={previewTab} className="p-6 space-y-3 animate-tab-in">
                {previewTab === 'aligned'
                  ? PREVIEW_ALIGNED.map((item, idx) => (
                      <div
                        key={item.title}
                        className="flex items-start justify-between gap-3 p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 hover:border-[var(--border-hover)] transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="font-tabular text-xs font-semibold w-6 h-6 rounded-md bg-[var(--bg-subtle)] text-[var(--ink-primary)] flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--ink-primary)] leading-snug break-words">
                              {item.title}
                            </p>
                            <span className="font-tabular text-[11px] text-[var(--ink-muted)]">
                              {item.role}
                            </span>
                          </div>
                        </div>
                        <span
                          className="font-tabular text-xs font-semibold px-2 py-0.5 rounded-md shrink-0"
                          style={{
                            backgroundColor: 'var(--success-tint)',
                            color: 'var(--success)',
                          }}
                        >
                          {item.score}
                        </span>
                      </div>
                    ))
                  : PREVIEW_BOUNCED.map((item) => (
                      <div
                        key={item.title}
                        className="flex items-start justify-between gap-3 p-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]"
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-medium text-[var(--ink-body)] line-through decoration-[var(--border-strong)] break-words">
                            {item.title}
                          </p>
                          <span
                            className="inline-flex items-center gap-1 font-tabular text-[11px] font-medium px-2 py-0.5 rounded-md"
                            style={{
                              backgroundColor: 'var(--brand-tint)',
                              color: 'var(--brand-primary)',
                            }}
                          >
                            {item.verdict} · PARKED
                          </span>
                        </div>
                        <span className="font-tabular text-xs font-semibold text-[var(--ink-muted)] shrink-0">
                          {item.score}
                        </span>
                      </div>
                    ))}
              </div>
            </div>
          </div>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* SECTION 2: THE 3-STEP MORNING RITUAL (SYMMETRICAL BAND)          */}
      {/* ================================================================ */}
      <section className="w-full border-y border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--border-default)] pb-6">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] leading-[1.15] text-[var(--ink-primary)]">
              A 60-second morning ritual that holds all day
            </h2>
            <p className="text-sm sm:text-base text-[var(--ink-muted)] max-w-md">
              Three focused steps replace endless backlogs with calm, visible execution.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-6 sm:p-8 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <span className="font-tabular text-xs font-semibold text-[var(--brand-primary)]">
                  Step 1 · Anchor
                </span>
                <h3 className="text-lg font-bold text-[var(--ink-primary)]">
                  Set one Weekly Goal
                </h3>
                <p className="text-sm text-[var(--ink-body)] leading-relaxed">
                  Start from one concrete outcome. Use AI Goal Sharpening in Live AI mode to turn a
                  vague intention into a clear weekly finish line.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-6 sm:p-8 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <span className="font-tabular text-xs font-semibold text-[var(--success)]">
                  Step 2 · Bounce
                </span>
                <h3 className="text-lg font-bold text-[var(--ink-primary)]">
                  Audit &amp; catch overlap
                </h3>
                <p className="text-sm text-[var(--ink-body)] leading-relaxed">
                  Dump everything on your mind. The role-aware AI Bouncer scores alignment, flags
                  duplicate work across teammates, and parks noise in the Icebox.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-6 sm:p-8 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <span className="font-tabular text-xs font-semibold text-[var(--ink-primary)]">
                  Step 3 · Lock &amp; Sync
                </span>
                <h3 className="text-lg font-bold text-[var(--ink-primary)]">
                  Commit 3 &amp; close clean
                </h3>
                <p className="text-sm text-[var(--ink-body)] leading-relaxed">
                  Check off tasks with proof links, triage midday interruptions with TypeSafe Jev,
                  and trigger automatic downstream handoffs when slots finish.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================ */}
      {/* SECTION 3: TEAM SYNC + HYBRID NETLIFY PRIMITIVES                 */}
      {/* ================================================================ */}
      <section className="w-full max-w-[1680px] mx-auto px-4 sm:px-8 py-14 sm:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="linen-card linen-card-hover rounded-2xl p-6 sm:p-8 space-y-4">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
              <Users className="w-5 h-5 shrink-0" style={{ color: 'var(--success)' }} />
              <span>Async Multi-Role Team Rooms</span>
            </div>
            <p className="text-sm text-[var(--ink-body)] leading-relaxed">
              Create a custom Team Room with an optional salted{' '}
              <code className="font-tabular text-xs">scrypt</code> Room Passcode. Team Leaders
              assign tasks and request revisions; specialists share role-linked ideas, flag bugs
              that auto-reopen slots, and receive real-time handoff notifications.
            </p>
            <div className="flex flex-wrap gap-2 pt-2 font-tabular text-xs text-[var(--ink-muted)]">
              <span className="px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-default)]">
                Leader Assign
              </span>
              <span className="px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-default)]">
                Bug Flag → Re-Fix
              </span>
              <span className="px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-default)]">
                +1 Overtime Bonus
              </span>
              <span className="px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-default)]">
                Room PIN Guard
              </span>
            </div>
          </div>

          <div className="linen-card linen-card-hover rounded-2xl p-6 sm:p-8 space-y-4">
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink-primary)]">
              <Cpu className="w-5 h-5 shrink-0" style={{ color: 'var(--brand-primary)' }} />
              <span>Hybrid Netlify AI Gateway + Postgres</span>
            </div>
            <p className="text-sm text-[var(--ink-body)] leading-relaxed">
              Two specialized providers through one zero-config gateway: <strong>TypeSafe Jev</strong>{' '}
              (System One) handles sub-500ms calibrated midday triage, while{' '}
              <strong>OpenAI gpt-4.1-mini</strong> (System Two) powers role-aware audits, goal
              sharpening, and EOD briefs—all logged to <strong>Netlify Database (PostgreSQL)</strong>.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-medium text-[var(--ink-body)]">
              <span className="inline-flex items-center gap-1.5">
                <Database className="w-4 h-4 shrink-0" style={{ color: 'var(--success)' }} />
                <span>PostgreSQL Ledger</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-4 h-4 shrink-0" style={{ color: 'var(--brand-primary)' }} />
                <span>401 / 403 / 429 Server Guards</span>
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

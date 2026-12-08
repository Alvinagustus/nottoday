import { BrandLogo } from './BrandLogo';
import type { AppRoute } from './HeaderBar';

interface SiteFooterProps {
  onNavigate: (route: AppRoute) => void;
}

export function SiteFooter({ onNavigate }: SiteFooterProps) {
  return (
    <footer className="w-full border-t border-[var(--border-default)] bg-[var(--bg-surface)] mt-auto">
      <div className="max-w-[1680px] mx-auto px-4 sm:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center hover:opacity-90 transition-opacity"
            aria-label="NotToday Home"
          >
            <BrandLogo size="sm" />
          </button>
          <p className="text-xs text-[var(--ink-muted)]">
            Three priorities. Everything else can wait.
          </p>
        </div>

        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-6 text-xs font-medium text-[var(--ink-body)]">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="hover:text-[var(--ink-primary)] transition-colors py-1"
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => onNavigate('simulator')}
            className="hover:text-[var(--ink-primary)] transition-colors py-1"
          >
            Demo
          </button>
          <button
            type="button"
            onClick={() => onNavigate('live')}
            className="hover:text-[var(--ink-primary)] transition-colors py-1"
          >
            Live AI
          </button>
          <button
            type="button"
            onClick={() => onNavigate('ai-proof')}
            className="hover:text-[var(--ink-primary)] transition-colors py-1"
          >
            AI Proof
          </button>
        </nav>

        <div className="text-xs text-[var(--ink-muted)] font-tabular">
          Netlify AI Gateway · TypeSafe Jev + OpenAI · Postgres
        </div>
      </div>
    </footer>
  );
}

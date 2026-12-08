import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bell, ChevronDown, Moon, Snowflake, Sun, Users } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { spotlightHandlers } from '../lib/spotlight';

export type AppRoute = 'home' | 'simulator' | 'live' | 'ai-proof';
export type SimulatorTab = 'gate' | 'icebox' | 'team';
export type DrawerPanel = 'none' | 'icebox' | 'team' | 'notifications';

interface HeaderBarProps {
  route: AppRoute;
  theme: 'light' | 'dark';
  activeDrawer: DrawerPanel;
  workspaceName: string;
  workspaceSlug: string;
  memberName: string;
  iceboxCount: number;
  teamCount: number;
  unreadNotificationsCount: number;
  onNavigate: (route: AppRoute) => void;
  onToggleTheme: () => void;
  onToggleDrawer: (drawer: Exclude<DrawerPanel, 'none'>) => void;
  onOpenWorkspaceModal: () => void;
}

const NAV_ITEMS: Array<{ id: AppRoute; label: string; title: string; dot?: boolean }> = [
  { id: 'home', label: 'Home', title: 'NotToday overview' },
  { id: 'simulator', label: 'Demo', title: 'Interactive morning planner demo (free)' },
  { id: 'live', label: 'Live AI', title: 'Live Netlify AI Gateway workspace' },
  { id: 'ai-proof', label: 'AI Proof', title: 'Public Postgres AI verification ledger', dot: true },
];

export function HeaderBar({
  route,
  theme,
  activeDrawer,
  workspaceName,
  workspaceSlug,
  memberName,
  iceboxCount,
  teamCount,
  unreadNotificationsCount,
  onNavigate,
  onToggleTheme,
  onToggleDrawer,
  onOpenWorkspaceModal,
}: HeaderBarProps) {
  const isWorkspaceRoute = route === 'simulator' || route === 'live';
  const [isScrolled, setIsScrolled] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Partial<Record<AppRoute, HTMLButtonElement | null>>>({});
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useEffect(() => {
    let rafId: number | null = null;

    const updateScroll = () => {
      rafId = null;
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      setIsScrolled((prev) => (prev ? y > 8 : y > 24));
      if (progressBarRef.current) {
        const maxScroll = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        const progress = Math.min(1, Math.max(0, y / maxScroll));
        progressBarRef.current.style.transform = `scaleX(${progress})`;
      }
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateScroll);
    };

    updateScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [route]);

  const syncPill = useCallback(() => {
    const navEl = navRef.current;
    const activeBtn = tabRefs.current[route];
    if (!navEl || !activeBtn) return;
    const navRect = navEl.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    setPillStyle({
      left: btnRect.left - navRect.left,
      width: btnRect.width,
      ready: true,
    });
  }, [route]);

  useLayoutEffect(() => {
    syncPill();
  }, [syncPill]);

  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncPill);
    ro.observe(navEl);
    return () => ro.disconnect();
  }, [syncPill]);

  return (
    <header
      className={`sticky top-0 z-30 w-full pointer-events-none transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isScrolled ? 'px-3 sm:px-6 pt-2.5' : 'px-0 pt-0'
      }`}
    >
      <div
        {...(isScrolled ? spotlightHandlers : {})}
        style={{
          maxWidth: isScrolled ? '1440px' : '2200px',
          ...(isScrolled ? { '--spot-size': '260px' } : {}),
        } as React.CSSProperties}
        className={`pointer-events-auto relative overflow-hidden w-full mx-auto border backdrop-blur-xl transition-[max-width,border-radius,background-color,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isScrolled
            ? 'border-spotlight rounded-2xl border-[var(--border-hover)] bg-[var(--bg-elevated)]/82 shadow-[0_14px_38px_-12px_rgba(15,15,20,0.22)]'
            : 'rounded-none border-transparent border-b-[var(--border-default)] bg-[var(--bg-topbar)] shadow-none'
        }`}
      >
        <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-8 min-h-[62px] py-2 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        {/* Left: Brand Wordmark + Optional Room Switcher */}
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="tactile-btn inline-flex items-center min-h-[44px] sm:min-h-[36px] hover:opacity-90 shrink-0"
            aria-label="NotToday Home"
          >
            <BrandLogo size="md" />
          </button>

          {isWorkspaceRoute && (
            <>
              <span className="h-5 w-px bg-[var(--border-default)] hidden sm:inline-block shrink-0" />
              <button
                type="button"
                onClick={onOpenWorkspaceModal}
                title={
                  !workspaceSlug || workspaceSlug === 'core-product-w50'
                    ? route === 'live'
                      ? 'Personal Live AI session. Click to create or join a saved Team Room.'
                      : 'Demo Room (resets on refresh). Click to create or join a saved Team Room.'
                    : `Saved Team Room: ${workspaceName} (${workspaceSlug}) · ${memberName}`
                }
                className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] text-xs font-medium text-[var(--ink-body)] hover:text-[var(--ink-primary)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] hover:border-[var(--border-hover)] px-3 py-1.5 rounded-lg transition-colors max-w-[200px] min-w-0"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      !workspaceSlug || workspaceSlug === 'core-product-w50'
                        ? 'var(--brand-primary)'
                        : 'var(--success)',
                  }}
                />
                <span className="truncate">
                  {!workspaceSlug || workspaceSlug === 'core-product-w50'
                    ? route === 'live'
                      ? 'Live AI Room'
                      : 'Demo Room'
                    : workspaceName}
                </span>
                <ChevronDown className="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
              </button>
            </>
          )}
        </div>

        {/* Center: Immersive Sliding-Pill Navigation */}
        <nav
          ref={navRef}
          aria-label="Primary navigation"
          className="relative flex items-center gap-0.5 sm:gap-1 p-1 rounded-xl bg-[var(--bg-surface)]/55 border border-[var(--border-default)]/70"
        >
          {pillStyle.ready && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-default)] shadow-xs transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                width: `${pillStyle.width}px`,
                transform: `translate3d(${pillStyle.left}px, 0, 0)`,
              }}
            />
          )}
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  tabRefs.current[item.id] = el;
                }}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                title={item.title}
                className={`tactile-btn relative z-10 min-h-[40px] sm:min-h-[34px] px-3 sm:px-4 py-1.5 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap ${
                  active
                    ? 'text-[var(--ink-primary)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {item.dot && (
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span
                      className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-55"
                      style={{ backgroundColor: 'var(--success)' }}
                    />
                    <span
                      className="relative inline-flex rounded-full h-2 w-2"
                      style={{ backgroundColor: 'var(--success)' }}
                    />
                  </span>
                )}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Workspace Drawers or Primary CTA + Theme Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {isWorkspaceRoute ? (
            <>
              <button
                type="button"
                onClick={() => onToggleDrawer('icebox')}
                aria-expanded={activeDrawer === 'icebox'}
                className={`tactile-btn inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] text-xs font-medium px-3 py-1.5 rounded-lg border whitespace-nowrap ${
                  activeDrawer === 'icebox'
                    ? 'bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-transparent'
                    : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--ink-body)] border-[var(--border-default)]'
                }`}
              >
                <Snowflake
                  className="w-4 h-4 shrink-0"
                  style={{ color: activeDrawer === 'icebox' ? 'currentColor' : 'var(--brand-primary)' }}
                />
                <span className="hidden md:inline">Icebox</span>
                <span className="font-tabular text-[11px]">{iceboxCount}</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleDrawer('team')}
                aria-expanded={activeDrawer === 'team'}
                className={`tactile-btn inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] text-xs font-medium px-3 py-1.5 rounded-lg border whitespace-nowrap ${
                  activeDrawer === 'team'
                    ? 'bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-transparent'
                    : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--ink-body)] border-[var(--border-default)]'
                }`}
              >
                <Users
                  className="w-4 h-4 shrink-0"
                  style={{ color: activeDrawer === 'team' ? 'currentColor' : 'var(--success)' }}
                />
                <span className="hidden md:inline">Team</span>
                <span className="font-tabular text-[11px]">{teamCount}</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleDrawer('notifications')}
                aria-expanded={activeDrawer === 'notifications'}
                aria-label={`Notifications${unreadNotificationsCount > 0 ? `, ${unreadNotificationsCount} unread` : ''}`}
                className={`tactile-btn inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] text-xs font-medium px-3 py-1.5 rounded-lg border whitespace-nowrap ${
                  activeDrawer === 'notifications'
                    ? 'bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-transparent'
                    : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--ink-body)] border-[var(--border-default)]'
                }`}
              >
                <Bell
                  className="w-4 h-4 shrink-0"
                  style={{
                    color:
                      activeDrawer === 'notifications'
                        ? 'currentColor'
                        : unreadNotificationsCount > 0
                        ? 'var(--brand-primary)'
                        : 'var(--ink-muted)',
                  }}
                />
                <span className="font-tabular text-[11px]">{unreadNotificationsCount}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              {...spotlightHandlers}
              style={{ '--spot-color': 'rgba(255, 214, 198, 0.92)' } as React.CSSProperties}
              className="border-spotlight tactile-btn paper-btn-primary min-h-[44px] sm:min-h-[36px] text-xs font-semibold px-4 py-2 rounded-lg whitespace-nowrap hover:-translate-y-0.5"
            >
              Try Demo →
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="tactile-btn group w-11 h-11 sm:w-9 sm:h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--ink-body)] hover:text-[var(--ink-primary)] inline-flex items-center justify-center shrink-0"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 transition-transform duration-300 group-hover:rotate-45" />
            ) : (
              <Moon className="w-4 h-4 transition-transform duration-300 group-hover:-rotate-12" />
            )}
          </button>
        </div>
      </div>
        {/* Scroll Depth Hairline */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-transparent overflow-hidden"
        >
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left bg-[var(--brand-primary)]/80"
            style={{ transform: 'scaleX(0)' }}
          />
        </div>
      </div>
    </header>
  );
}

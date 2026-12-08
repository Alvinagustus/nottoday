import { Bell, ChevronDown, Moon, Snowflake, Sun, Users } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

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

  return (
    <header className="paper-topbar sticky top-0 z-20 w-full">
      <div className="w-full max-w-[1680px] mx-auto px-4 sm:px-8 min-h-[64px] py-2 flex flex-wrap items-center justify-between gap-4">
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

        {/* Center: Standard Top Website Navigation */}
        <nav aria-label="Primary navigation" className="flex items-center gap-1 sm:gap-2">
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                title={item.title}
                className={`tactile-btn relative min-h-[44px] sm:min-h-[36px] px-3 sm:px-4 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap ${
                  active
                    ? 'text-[var(--ink-primary)] bg-[var(--bg-subtle)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]/60'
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
                className={`inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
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
                className={`inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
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
                className={`inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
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
              className="paper-btn-primary min-h-[44px] sm:min-h-[36px] text-xs font-semibold px-4 py-2 rounded-lg whitespace-nowrap"
            >
              Try Demo →
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--ink-body)] hover:text-[var(--ink-primary)] inline-flex items-center justify-center transition-colors shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}

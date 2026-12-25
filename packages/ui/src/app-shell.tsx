import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { cn } from './cn.js';
import { Button } from './button.js';
import { Modal } from './modal.js';
import { arrangeSubnav, countFittingEntries, type SubnavFitEntry } from './subnav-fit.js';
import logoUrl from './assets/clubviyo-horizontal-color.png';
import logoMarkUrl from './assets/clubviyo-symbol-color.png';

const SIDEBAR_PREF_KEY = 'cluberp.sidebar';

const SUPPORT_PHONE_DISPLAY = '+94 77 123 4567';
const SUPPORT_PHONE_TEL = '+94771234567';
const SUPPORT_MESSAGE =
  'Need help with ClubERP? Our support team is ready to assist with setup, billing, and day-to-day questions.';

export type NavItem = {
  to: string;
  label: string;
  permission?: string;
  /** Show the item when the user has any of these permissions. */
  permissions?: string[];
  icon?: ReactNode;
  matchPrefixes?: string[];
};

export type NavGroup = {
  label: string;
  items: NavItem[];
  showLabel?: boolean;
};

export type NavModule = {
  id: string;
  label: string;
  icon: ReactNode;
  permission?: string;
  groups: NavGroup[];
  showSubnavGroups?: boolean;
  /** When true, hide the horizontal subnav even if the module has items (e.g. Dashboard). */
  hideSubnav?: boolean;
  /** When true, always show the horizontal subnav even for a single item. */
  forceSubnav?: boolean;
  /** 'vertical' renders the subnav as a side panel next to the page instead of a tab bar. */
  subnavLayout?: 'horizontal' | 'vertical';
};

/** @deprecated Prefer NavModule. Kept for existing imports. */
export type NavSection = NavModule & { collapsible?: boolean; items?: NavItem[] };

function initials(name?: string, email?: string) {
  const source = name?.trim() || email?.trim() || 'U';
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = (parts[0]?.[0] ?? 'U') + (parts[1]?.[0] ?? '');
  return letters.toUpperCase();
}

function pathMatches(currentPath: string, to: string) {
  return currentPath === to || (to !== '/' && currentPath.startsWith(`${to}/`));
}

function navItemMatchLength(currentPath: string, item: NavItem) {
  const candidates = item.matchPrefixes?.length ? item.matchPrefixes : [item.to];
  const matching = candidates.filter((path) => pathMatches(currentPath, path));
  if (matching.length === 0) {
    return 0;
  }
  return Math.max(...matching.map((path) => path.length));
}

function isNavItemActive(currentPath: string, item: NavItem, moduleItems: NavItem[]) {
  const activeItems = moduleItems.filter((entry) => navItemMatchLength(currentPath, entry) > 0);
  if (!activeItems.some((entry) => entry.to === item.to)) {
    return false;
  }
  const bestLength = Math.max(...activeItems.map((entry) => navItemMatchLength(currentPath, entry)));
  return navItemMatchLength(currentPath, item) === bestLength;
}

function moduleContainsPath(module: NavModule, currentPath: string) {
  return module.groups.some((group) =>
    group.items.some((item) => navItemMatchLength(currentPath, item) > 0),
  );
}

function matchingModules(modules: NavModule[], currentPath: string) {
  return modules.filter((module) => moduleContainsPath(module, currentPath));
}

function defaultModuleIdForPath(modules: NavModule[], currentPath: string) {
  const matching = matchingModules(modules, currentPath);
  if (matching.length === 0) {
    return modules[0]?.id ?? null;
  }
  if (matching.length === 1) {
    return matching[0]?.id ?? null;
  }
  if (currentPath.startsWith('/finance/')) {
    return matching.find((module) => module.id === 'finance')?.id ?? matching.at(-1)?.id ?? null;
  }
  return matching.find((module) => module.id === 'reports')?.id ?? matching.at(-1)?.id ?? null;
}

function moduleDefaultRoute(module: NavModule) {
  return module.groups[0]?.items[0]?.to;
}

function isPlainLeftClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function shouldShowSubnavGroupLabel(module: NavModule, group: NavGroup) {
  if (!module.showSubnavGroups || group.showLabel === false) {
    return false;
  }
  return group.showLabel === true;
}

function useSidebarCollapsed() {
  const [preference, setPreference] = useState<'expanded' | 'collapsed' | null>(() => {
    if (typeof window === 'undefined') return null;
    const stored = window.localStorage.getItem(SIDEBAR_PREF_KEY);
    return stored === 'expanded' || stored === 'collapsed' ? stored : null;
  });
  const [narrow, setNarrow] = useState(() =>
    typeof window === 'undefined' ? false : window.matchMedia('(max-width: 1366px)').matches,
  );

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1366px)');
    const onChange = () => setNarrow(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const collapsed = preference ? preference === 'collapsed' : narrow;
  const toggle = () => {
    const next = collapsed ? 'expanded' : 'collapsed';
    window.localStorage.setItem(SIDEBAR_PREF_KEY, next);
    setPreference(next);
  };
  return { collapsed, toggle };
}

type SubnavModelEntry = SubnavFitEntry & {
  label: string;
  item?: NavItem;
};

function ModuleSideNav({
  label,
  entries,
  onNavigate,
}: {
  label: string;
  entries: SubnavModelEntry[];
  onNavigate: (to: string) => void;
}) {
  return (
    <nav className="ibilz-sidenav" aria-label={`${label} pages`}>
      <p className="ibilz-sidenav-title">{label}</p>
      {entries.map((entry) => {
        if (entry.kind === 'label' || !entry.item) {
          return (
            <p key={entry.key} className="ibilz-sidenav-group">
              {entry.label}
            </p>
          );
        }
        const item = entry.item;
        return (
          <a
            key={entry.key}
            href={item.to}
            className={cn('ibilz-sidenav-item', entry.active && 'is-active')}
            aria-current={entry.active ? 'page' : undefined}
            onClick={(event) => {
              if (!isPlainLeftClick(event)) return;
              event.preventDefault();
              onNavigate(item.to);
            }}
          >
            {item.icon ? <span className="ibilz-subnav-icon">{item.icon}</span> : null}
            <span className="truncate">{item.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

function ModuleSubnav({
  label,
  entries,
  onNavigate,
}: {
  label: string;
  entries: SubnavModelEntry[];
  onNavigate: (to: string) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ mode: 'all' | 'items'; count: number }>({
    mode: 'all',
    count: entries.length,
  });
  const [moreOpen, setMoreOpen] = useState(false);
  const source = layout.mode === 'all' ? entries : entries.filter((entry) => entry.kind === 'item');
  const arranged = arrangeSubnav(source, layout.count);

  useLayoutEffect(() => {
    const bar = barRef.current;
    const measure = measureRef.current;
    if (!bar || !measure) return;
    const fit = () => {
      const nodes = [...measure.querySelectorAll<HTMLElement>('[data-subnav-entry]')];
      const more = measure.querySelector<HTMLElement>('[data-subnav-more]');
      const widths = nodes.map((node) => node.offsetWidth + 2);
      const available = bar.clientWidth;
      const full = widths.reduce((sum, width) => sum + width, 0);
      const next = (() => {
        if (full <= available) return { mode: 'all' as const, count: entries.length };
        const itemNodes = nodes.filter((node) => node.dataset.kind === 'item');
        const itemWidths = itemNodes.map((node) => node.offsetWidth + 2);
        return {
          mode: 'items' as const,
          count: countFittingEntries(itemWidths, available, (more?.offsetWidth ?? 88) + 8),
        };
      })();
      setLayout((current) =>
        current.mode === next.mode && current.count === next.count ? current : next,
      );
    };
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    fit();
    return () => observer.disconnect();
  }, [entries]);

  useEffect(() => {
    if (!moreOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    setMoreOpen(false);
  }, [entries]);

  const renderItem = (entry: SubnavModelEntry) => {
    if (entry.kind === 'label' || !entry.item) {
      return (
        <span key={entry.key} className="ibilz-subnav-group" data-subnav-entry data-kind="label">
          {entry.label}
        </span>
      );
    }
    const item = entry.item;
    return (
      <a
        key={entry.key}
        href={item.to}
        data-subnav-entry
        data-kind="item"
        className={cn('ibilz-subnav-item', entry.active && 'is-active')}
        aria-current={entry.active ? 'page' : undefined}
        onClick={(event) => {
          if (!isPlainLeftClick(event)) return;
          event.preventDefault();
          setMoreOpen(false);
          onNavigate(item.to);
        }}
      >
        {item.icon ? <span className="ibilz-subnav-icon">{item.icon}</span> : null}
        <span>{item.label}</span>
      </a>
    );
  };

  return (
    <nav className="ibilz-subnav" aria-label={`${label} pages`}>
      <div className="ibilz-subnav-scroll" ref={barRef}>
        {arranged.visible.map((entry) => renderItem(entry))}
        {arranged.overflow.length > 0 ? (
          <div className="ibilz-subnav-more" ref={moreRef}>
            <button
              type="button"
              className={cn(
                'ibilz-subnav-item ibilz-subnav-more__button',
                arranged.overflow.some((entry) => entry.active) && 'is-active',
              )}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              onClick={() => setMoreOpen((open) => !open)}
            >
              More
            </button>
            {moreOpen ? (
              <div className="ibilz-subnav-more__menu" role="menu">
                {arranged.overflow.map((entry) =>
                  entry.kind === 'label' || !entry.item ? (
                    <p key={entry.key} className="ibilz-subnav-more__label">
                      {entry.label}
                    </p>
                  ) : (
                    <a
                      key={entry.key}
                      href={entry.item.to}
                      role="menuitem"
                      className={cn('ibilz-subnav-more__item', entry.active && 'is-active')}
                      aria-current={entry.active ? 'page' : undefined}
                      onClick={(event) => {
                        if (!isPlainLeftClick(event)) return;
                        event.preventDefault();
                        setMoreOpen(false);
                        onNavigate(entry.item!.to);
                      }}
                    >
                      {entry.item.icon ? <span className="ibilz-subnav-icon">{entry.item.icon}</span> : null}
                      <span>{entry.item.label}</span>
                    </a>
                  ),
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="ibilz-subnav-measure" ref={measureRef} aria-hidden>
        {entries.map((entry) => renderItem(entry))}
        <span className="ibilz-subnav-item" data-subnav-more>
          More
        </span>
      </div>
    </nav>
  );
}

function ChevronRight() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="h-4 w-4">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function SupportHeadsetIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="ibilz-support-modal__hero-svg"
      aria-hidden
    >
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <path d="M4 14a2 2 0 0 0 2 2h1v-4H6a2 2 0 0 0-2 2Z" />
      <path d="M20 14a2 2 0 0 1-2 2h-1v-4h1a2 2 0 0 1 2 2Z" />
      <path d="M15 18a3 3 0 0 1-6 0" />
    </svg>
  );
}

function SupportPhoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-8 w-8"
      aria-hidden
    >
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.77.62 2.6a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.48-1.19a2 2 0 0 1 2.11-.45c.83.29 1.7.5 2.6.62A2 2 0 0 1 22 16.92Z" />
    </svg>
  );
}

function SupportChatIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-8 w-8"
      aria-hidden
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function AppShell({
  title,
  tenantName,
  userName,
  userEmail,
  userRole,
  modules,
  can,
  children,
  onNavigate,
  currentPath,
  onLogout,
  sidebarActions,
}: {
  title: string;
  tenantName?: string;
  userName?: string;
  userEmail?: string;
  userRole?: string;
  modules: NavModule[];
  can: (permission: string) => boolean;
  children: ReactNode;
  onNavigate: (to: string) => void;
  currentPath: string;
  onLogout: () => void;
  sidebarActions?: ReactNode;
}) {
  const visibleModules = useMemo(
    () =>
      modules
        .map((module) => ({
          ...module,
          groups: module.groups
            .map((group) => ({
              ...group,
              items: group.items.filter((item) => {
                if (item.permissions?.length) return item.permissions.some((permission) => can(permission));
                return !item.permission || can(item.permission);
              }),
            }))
            .filter((group) => group.items.length > 0),
        }))
        .filter((module) => module.groups.length > 0),
    [modules, can],
  );

  const [mobileOpen, setMobileOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { collapsed, toggle: toggleSidebar } = useSidebarCollapsed();

  useEffect(() => {
    document.body.classList.toggle('is-nav-open', mobileOpen);
    return () => document.body.classList.remove('is-nav-open');
  }, [mobileOpen]);

  useEffect(() => {
    setSelectedId((current) => {
      const matching = matchingModules(visibleModules, currentPath);
      if (matching.length === 0) {
        return visibleModules[0]?.id ?? null;
      }
      if (current && matching.some((module) => module.id === current)) {
        return current;
      }
      return defaultModuleIdForPath(visibleModules, currentPath);
    });
  }, [visibleModules, currentPath]);

  const selectedModule =
    visibleModules.find((module) => module.id === selectedId) ?? visibleModules[0] ?? null;

  const selectedModuleItems = useMemo(
    () => selectedModule?.groups.flatMap((group) => group.items) ?? [],
    [selectedModule],
  );

  const subnavItemCount =
    selectedModule?.groups.reduce((count, group) => count + group.items.length, 0) ?? 0;
  const showSubnav =
    Boolean(selectedModule) &&
    !selectedModule?.hideSubnav &&
    (subnavItemCount > 1 || Boolean(selectedModule?.forceSubnav));
  const subnavEntries = useMemo<SubnavModelEntry[]>(() => {
    if (!selectedModule) return [];
    const entries: SubnavModelEntry[] = [];
    selectedModule.groups.forEach((group, groupIndex) => {
      if (shouldShowSubnavGroupLabel(selectedModule, group)) {
        entries.push({
          key: `label-${groupIndex}-${group.label}`,
          kind: 'label',
          label: group.label,
        });
      }
      for (const item of group.items) {
        entries.push({
          key: item.to,
          kind: 'item',
          label: item.label,
          item,
          active: isNavItemActive(currentPath, item, selectedModuleItems),
        });
      }
    });
    return entries;
  }, [currentPath, selectedModule, selectedModuleItems]);

  const go = (to: string) => {
    onNavigate(to);
    setMobileOpen(false);
  };

  const selectModule = (module: NavModule) => {
    setSelectedId(module.id);
    if (!moduleContainsPath(module, currentPath)) {
      const next = moduleDefaultRoute(module);
      if (next) go(next);
    }
  };

  return (
    <div className={cn('ibilz-app min-h-screen bg-[var(--color-bg)] text-[var(--color-ink)]', collapsed && 'is-sidebar-collapsed')}>
      {mobileOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="ibilz-nav-backdrop fixed inset-0 z-30 bg-black/30"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside className={cn('ibilz-sidebar', mobileOpen && 'is-open')} aria-label="Main navigation">
        <div className="ibilz-sidebar-brand">
          <span className="ibilz-sidebar-logo">
            <img className="ibilz-sidebar-logo-full" src={logoUrl} alt={title} />
            <img className="ibilz-sidebar-logo-mark" src={logoMarkUrl} alt="" />
          </span>
          <button
            type="button"
            className="ibilz-sidebar-collapse"
            aria-pressed={collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleSidebar}
          >
            <ChevronRight />
          </button>
        </div>

        <nav className="ibilz-sidebar-nav">
          {visibleModules.map((module) => {
            const active = selectedModule?.id === module.id;
            const itemCount = module.groups.reduce((n, group) => n + group.items.length, 0);
            const hasSubmenu = itemCount > 1 || Boolean(module.forceSubnav);
            const href = moduleDefaultRoute(module) ?? '/';
            return (
              <a
                key={module.id}
                href={href}
                className={cn('ibilz-sidebar-item', active && 'is-active')}
                aria-current={active ? 'page' : undefined}
                title={module.label}
                data-tooltip={module.label}
                onClick={(event) => {
                  if (!isPlainLeftClick(event)) return;
                  event.preventDefault();
                  selectModule(module);
                }}
              >
                <span className="ibilz-sidebar-icon">{module.icon}</span>
                <span className="ibilz-sidebar-label">{module.label}</span>
                {hasSubmenu ? <span className="ibilz-sidebar-chevron"><ChevronRight /></span> : null}
              </a>
            );
          })}
        </nav>

        <div className="ibilz-sidebar-footer">
          {sidebarActions ? (
            <div onClick={() => setMobileOpen(false)}>{sidebarActions}</div>
          ) : null}
          <button
            type="button"
            className="ibilz-sidebar-support"
            title="Support"
            data-tooltip="Support"
            onClick={() => {
              setSupportOpen(true);
              setMobileOpen(false);
            }}
          >
            <span className="ibilz-sidebar-mini-icon" aria-hidden>
              <SupportHeadsetIcon />
            </span>
            <span className="ibilz-sidebar-footer-label">Support</span>
          </button>
        </div>
      </aside>

      <Modal
        open={supportOpen}
        title="Support"
        onOpenChange={setSupportOpen}
        className="ibilz-support-modal"
      >
        <div className="ibilz-support-modal__body">
          <div className="ibilz-support-modal__hero" aria-hidden>
            <SupportHeadsetIcon />
          </div>
          <p className="ibilz-support-modal__message">{SUPPORT_MESSAGE}</p>
          <a className="ibilz-support-modal__phone" href={`tel:${SUPPORT_PHONE_TEL}`}>
            {SUPPORT_PHONE_DISPLAY}
          </a>
          <div className="ibilz-support-modal__actions">
            <a
              className="ibilz-support-modal__action"
              href={`tel:${SUPPORT_PHONE_TEL}`}
              aria-label={`Call ${SUPPORT_PHONE_DISPLAY}`}
            >
              <span className="ibilz-support-modal__action-icon">
                <SupportPhoneIcon />
              </span>
              <span className="ibilz-support-modal__action-label">Call</span>
            </a>
            <a
              className="ibilz-support-modal__action"
              href={`https://wa.me/${SUPPORT_PHONE_TEL.replace('+', '')}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`WhatsApp ${SUPPORT_PHONE_DISPLAY}`}
            >
              <span className="ibilz-support-modal__action-icon">
                <SupportChatIcon />
              </span>
              <span className="ibilz-support-modal__action-label">WhatsApp</span>
            </a>
          </div>
        </div>
      </Modal>

      <div className="ibilz-shell-main">
        <header className="ibilz-app-header">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              className="ibilz-menu-toggle"
              onClick={() => setMobileOpen((open) => !open)}
              aria-label="Open navigation"
            >
              Menu
            </Button>
            <div className="min-w-0 md:hidden">
              <p className="truncate text-sm font-semibold">{selectedModule?.label ?? title}</p>
            </div>
            {tenantName ? (
              <p className="ibilz-app-header__club-name truncate text-2xl font-extrabold tracking-tight text-[var(--color-ink)]">{tenantName}</p>
            ) : null}
          </div>
          <div className="flex items-center gap-3">
            <div className="ibilz-user-meta">
              <p className="text-sm font-medium">{userEmail ?? userName}</p>
              {userRole ? <p className="text-xs text-[var(--color-muted)]">{userRole}</p> : null}
            </div>
            <div
              aria-hidden
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-bg)] text-xs font-semibold text-[var(--color-muted)]"
            >
              {initials(userName, userEmail)}
            </div>
            <Button variant="ghost" onClick={onLogout} aria-label="Sign out" title="Sign out">
              <span className="ibilz-app-header__logout-label">Sign out</span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                className="ibilz-app-header__logout-icon h-4 w-4"
                aria-hidden
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5" />
                <path d="M21 12H9" />
              </svg>
            </Button>
          </div>
        </header>

        {showSubnav && selectedModule && selectedModule.subnavLayout === 'vertical' ? (
          <div className="ibilz-shell-body">
            <ModuleSideNav label={selectedModule.label} entries={subnavEntries} onNavigate={go} />
            <main className="ibilz-main">{children}</main>
          </div>
        ) : (
          <>
            {showSubnav && selectedModule ? (
              <ModuleSubnav label={selectedModule.label} entries={subnavEntries} onNavigate={go} />
            ) : null}
            <main className="ibilz-main">{children}</main>
          </>
        )}
      </div>
    </div>
  );
}

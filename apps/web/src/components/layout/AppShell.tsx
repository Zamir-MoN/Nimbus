'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Wrench,
  Server,
  Activity,
  Settings,
  Search,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Menu,
  X,
  ChevronRight,
  CheckCheck,
  Mail,
} from 'lucide-react';
import { DEFAULT_TOOL_DEFINITIONS, type NotificationDTO } from '@nimbus/shared';
import { apiFetch } from '@/lib/api';
import { useNimbus } from '@/components/providers/Providers';
import {
  FacebookLogo,
  InstagramLogo,
  NimbusLogo,
  TelegramLogo,
  WhatsAppLogo,
} from '@/components/brand/NimbusLogo';
import { SelectionCopyPopover } from '@/components/layout/SelectionCopyPopover';

const NAV_ITEMS = [
  { href: '/', label: 'Overview', icon: LayoutDashboard },
  { href: '/whatsapp', label: 'WhatsApp', icon: WhatsAppLogo },
  { href: '/telegram', label: 'Telegram', icon: TelegramLogo },
  { href: '/mail', label: 'Mail', icon: Mail },
  { href: '/instagram', label: 'Instagram', icon: InstagramLogo },
  { href: '/facebook', label: 'Facebook', icon: FacebookLogo },
  { href: '/tools', label: 'Tools', icon: Wrench },
  { href: '/server', label: 'Server Manager', icon: Server },
  { href: '/activity', label: 'Activity', icon: Activity },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, settings, wsConnected, refetchAuth } = useNimbus();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => {
    if (settings?.sidebarCollapsedDefault) {
      setCollapsed(true);
    }
  }, [settings?.sidebarCollapsedDefault]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{ notifications: NotificationDTO[]; unreadCount: number }>('/api/activity/notifications'),
    enabled: Boolean(user),
  });

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const notifications = notificationsQuery.data?.notifications ?? [];

  const pageTitle = useMemo(() => {
    if (pathname === '/') return 'Overview';
    if (pathname.startsWith('/whatsapp')) return 'WhatsApp';
    if (pathname.startsWith('/telegram')) return 'Telegram';
    if (pathname.startsWith('/mail')) return 'Mail';
    if (pathname.startsWith('/instagram')) return 'Instagram';
    if (pathname.startsWith('/facebook')) return 'Facebook';
    if (pathname.startsWith('/social')) return 'Instagram & Facebook';
    if (pathname.startsWith('/tools/')) {
      const id = pathname.split('/')[2];
      const tool = DEFAULT_TOOL_DEFINITIONS.find((t) => t.id === id);
      return tool ? tool.name : 'Tool';
    }
    if (pathname.startsWith('/tools')) return 'Tools';
    if (pathname.startsWith('/server')) return 'Server Manager';
    if (pathname.startsWith('/activity')) return 'Activity';
    if (pathname.startsWith('/settings')) return 'Settings';
    return 'NIMBUS';
  }, [pathname]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sections = NAV_ITEMS.filter(
      (n) => !q || n.label.toLowerCase().includes(q),
    ).map((n) => ({ type: 'Section' as const, label: n.label, href: n.href, desc: 'Navigate' }));

    const tools = DEFAULT_TOOL_DEFINITIONS.filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q),
    )
      .slice(0, 8)
      .map((t) => ({
        type: 'Tool' as const,
        label: t.name,
        href: `/tools/${t.id}`,
        desc: t.description,
      }));

    return [...sections, ...tools];
  }, [searchQuery]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await refetchAuth();
    router.replace('/login');
  }

  async function markAllRead() {
    await apiFetch('/api/activity/notifications/read-all', { method: 'POST' });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }

  return (
    <div className="min-h-screen flex bg-bg-primary text-text-primary">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col border-r border-border-subtle bg-bg-secondary transition-[width] duration-200 shrink-0 ${
          collapsed ? 'w-[68px]' : 'w-[236px]'
        }`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-border-subtle">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            <NimbusLogo className="w-8 h-8 text-accent-primary shrink-0" />
            {!collapsed && (
              <span className="font-display font-semibold text-sm tracking-wide text-text-primary">
                NIMBUS
              </span>
            )}
          </Link>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-md text-text-muted hover:text-text-primary hover:bg-bg-elevated transition-colors"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 p-2.5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-accent-primary/12 text-accent-primary border border-accent-primary/20'
                    : 'text-text-secondary hover:text-text-primary hover:bg-bg-elevated/70 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-border-subtle">
          <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5 px-2'}`}>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                wsConnected ? 'bg-status-success' : 'bg-status-warning'
              }`}
              title={wsConnected ? 'Real-time connected' : 'Reconnecting...'}
            />
            {!collapsed && (
              <span className="text-xs text-text-muted truncate">
                {wsConnected ? 'Live sync active' : 'Connecting...'}
              </span>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-bg-secondary border-r border-border-subtle flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-border-subtle">
              <div className="flex items-center gap-2.5">
                <NimbusLogo className="w-8 h-8 text-accent-primary shrink-0" />
                <span className="font-display font-semibold text-sm">NIMBUS</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-text-secondary hover:text-text-primary"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium min-h-[44px] ${
                      active
                        ? 'bg-accent-primary/15 text-accent-primary'
                        : 'text-text-secondary hover:text-text-primary hover:bg-bg-elevated'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-14 border-b border-border-subtle bg-bg-secondary/80 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-2 text-text-secondary hover:text-text-primary min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              {pathname.startsWith('/tools/') && (
                <>
                  <Link href="/tools" className="text-text-muted hover:text-text-primary hidden sm:inline">
                    Tools
                  </Link>
                  <ChevronRight className="w-3.5 h-3.5 text-text-muted hidden sm:inline" />
                </>
              )}
              <h1 className="font-display font-semibold text-base text-text-primary truncate">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Search Button */}
            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-bg-card border border-border-subtle text-text-secondary hover:text-text-primary hover:border-white/15 text-xs transition-colors min-h-[36px]"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search...</span>
              <kbd className="hidden md:inline text-[10px] font-mono px-1.5 py-0.5 rounded bg-bg-elevated text-text-muted">
                ⌘K
              </kbd>
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="relative p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-elevated transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-accent-primary" />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] nimbus-card bg-bg-elevated shadow-2xl z-50 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-border-subtle flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-primary">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        onClick={markAllRead}
                        className="text-[11px] text-accent-primary hover:underline flex items-center gap-1"
                      >
                        <CheckCheck className="w-3 h-3" /> Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-border-subtle">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-text-muted text-center">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <div key={n.id} className={`p-3 text-xs ${n.read ? 'opacity-65' : ''}`}>
                          <div className="font-medium text-text-primary">{n.title}</div>
                          <div className="text-text-secondary mt-0.5">{n.message}</div>
                          <div className="text-[10px] text-text-muted mt-1">
                            {new Date(n.createdAt).toLocaleString()}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div className="relative">
              <button
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg hover:bg-bg-elevated transition-colors min-h-[36px]"
              >
                <div className="w-6 h-6 rounded-full bg-accent-primary/20 text-accent-primary flex items-center justify-center text-xs font-semibold">
                  {user?.name?.[0]?.toUpperCase() || 'N'}
                </div>
                <span className="hidden sm:inline text-xs font-medium text-text-primary">
                  {user?.name || 'Owner'}
                </span>
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-52 nimbus-card bg-bg-elevated shadow-2xl z-50 p-1.5">
                  <div className="px-2.5 py-2 border-b border-border-subtle mb-1">
                    <div className="text-xs font-medium text-text-primary truncate">{user?.name}</div>
                    <div className="text-[11px] text-text-muted truncate">{user?.email}</div>
                  </div>
                  <Link
                    href="/settings"
                    className="flex items-center gap-2 px-2.5 py-2 text-xs text-text-secondary hover:text-text-primary hover:bg-bg-card rounded-md"
                  >
                    <Settings className="w-3.5 h-3.5" /> Settings
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-status-danger hover:bg-status-danger/10 rounded-md"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 sm:p-6 pb-20 md:pb-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-bg-secondary/95 backdrop-blur-md border-t border-border-subtle flex items-center justify-around z-30 h-14 px-1">
        {NAV_ITEMS.slice(0, 5).map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-md min-w-[52px] min-h-[44px] ${
                active ? 'text-accent-primary' : 'text-text-muted'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-medium truncate">{item.label.split(' ')[0]}</span>
            </Link>
          );
        })}
      </nav>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setSearchOpen(false)}
          />
          <div className="relative w-full max-w-lg nimbus-card bg-bg-elevated shadow-2xl overflow-hidden z-10">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-border-subtle">
              <Search className="w-4 h-4 text-text-muted" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tools, pages, or actions..."
                className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
              <button
                onClick={() => setSearchOpen(false)}
                className="text-xs text-text-muted hover:text-text-primary"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-border-subtle">
              {searchResults.length === 0 ? (
                <p className="p-4 text-xs text-text-muted text-center">No matching tools or sections.</p>
              ) : (
                searchResults.map((item) => (
                  <button
                    key={`${item.type}-${item.href}`}
                    onClick={() => {
                      setSearchOpen(false);
                      setSearchQuery('');
                      router.push(item.href);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-bg-card flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-text-primary truncate">{item.label}</div>
                      <div className="text-xs text-text-muted truncate">{item.desc}</div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-bg-secondary text-text-secondary shrink-0">
                      {item.type}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      <SelectionCopyPopover />
    </div>
  );
}

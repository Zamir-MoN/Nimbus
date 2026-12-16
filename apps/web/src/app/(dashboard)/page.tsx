'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Mail,
  Server,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { apiFetch, formatUptime } from '@/lib/api';
import { useNimbus } from '@/components/providers/Providers';
import { usePageEntrance, useStaggerReveal } from '@/lib/gsap';
import {
  FacebookLogo,
  InstagramLogo,
  TelegramLogo,
  WhatsAppLogo,
} from '@/components/brand/NimbusLogo';

interface OverviewResponse {
  overview: {
    whatsapp: {
      total: number;
      connected: number;
      accounts: Array<{
        id: string;
        name: string;
        label: string;
        phoneNumber: string | null;
        status: string;
        lastConnectedAt: string | null;
      }>;
    };
    telegram?: { total: number; connected: number };
    mail?: { total: number };
    social?: { instagram: number; facebook: number; total: number };
    tools: { activeCount: number };
    server: {
      status: string;
      cpuPercent: number;
      memoryPercent: number;
      diskPercent: number;
      uptimeSeconds: number;
      services: Array<{ name: string; status: string; latencyMs: number | null; detail: string }>;
    };
    recentActivity: Array<{
      id: string;
      category: string;
      severity: string;
      action: string;
      message: string;
      createdAt: string;
    }>;
    unreadNotifications: number;
  };
}

export default function OverviewPage() {
  const { user, wsConnected } = useNimbus();
  const pageRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const overviewQuery = useQuery({
    queryKey: ['dashboard', 'overview'],
    queryFn: () => apiFetch<OverviewResponse>('/api/dashboard/overview'),
  });

  usePageEntrance(pageRef, []);
  useStaggerReveal(pageRef, '.gsap-card', [overviewQuery.isSuccess]);

  const data = overviewQuery.data?.overview;
  const waConnected = data?.whatsapp.connected ?? 0;
  const waTotal = data?.whatsapp.total ?? 0;
  const tgConnected = data?.telegram?.connected ?? 0;
  const tgTotal = data?.telegram?.total ?? 0;
  const mailTotal = data?.mail?.total ?? 0;
  const igCount = data?.social?.instagram ?? 0;
  const fbCount = data?.social?.facebook ?? 0;
  const totalSocial = data?.social?.total ?? 0;

  const cpu = data?.server.cpuPercent ?? 0;
  const ram = data?.server.memoryPercent ?? 0;

  const hubLinks = [
    {
      href: '/whatsapp',
      label: 'WhatsApp',
      sub: `${waConnected}/${waTotal} active`,
      active: waConnected > 0,
      icon: WhatsAppLogo,
      color: 'text-[#25D366] bg-[#25D366]/12 border-[#25D366]/25',
    },
    {
      href: '/telegram',
      label: 'Telegram',
      sub: `${tgConnected}/${tgTotal} active`,
      active: tgConnected > 0,
      icon: TelegramLogo,
      color: 'text-[#2AABEE] bg-[#2AABEE]/12 border-[#2AABEE]/25',
    },
    {
      href: '/mail',
      label: 'Mail',
      sub: `${mailTotal} inbox${mailTotal === 1 ? '' : 'es'}`,
      active: mailTotal > 0,
      icon: Mail,
      color: 'text-accent-secondary bg-accent-secondary/12 border-accent-secondary/25',
    },
    {
      href: '/instagram',
      label: 'Instagram',
      sub: `${igCount} saved`,
      active: igCount > 0,
      icon: InstagramLogo,
      color: 'text-[#E1306C] bg-[#E1306C]/12 border-[#E1306C]/25',
    },
    {
      href: '/facebook',
      label: 'Facebook',
      sub: `${fbCount} saved`,
      active: fbCount > 0,
      icon: FacebookLogo,
      color: 'text-[#1877F2] bg-[#1877F2]/12 border-[#1877F2]/25',
    },
    {
      href: '/tools',
      label: 'OSINT & Tools',
      sub: `${data?.tools.activeCount ?? 0} modules`,
      active: true,
      icon: Wrench,
      color: 'text-accent-primary bg-accent-primary/12 border-accent-primary/25',
    },
  ];

  return (
    <div ref={pageRef} className="space-y-5">
      {/* Clean Header Bar */}
      <div className="nimbus-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-semibold text-text-primary tracking-tight">
              Welcome back, {user?.name || 'Owner'}
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                wsConnected
                  ? 'bg-status-success/10 border-status-success/30 text-status-success'
                  : 'bg-status-warning/10 border-status-warning/30 text-status-warning'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  wsConnected ? 'bg-status-success' : 'bg-status-warning animate-pulse'
                }`}
              />
              {wsConnected ? 'Live' : 'Syncing'}
            </span>
          </div>
          <p className="text-xs text-text-secondary mt-0.5">
            Central control hub for messaging, social vaults, diagnostics, and server health.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-text-secondary bg-bg-secondary border border-border-subtle rounded-lg px-3 py-2 self-start sm:self-auto shrink-0">
          <Clock className="w-3.5 h-3.5 text-accent-primary" />
          <span>
            {now
              ? now.toLocaleString(undefined, {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })
              : '—'}
          </span>
        </div>
      </div>

      {/* Top 4 Summary Metrics */}
      {overviewQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="nimbus-card p-4 h-24 animate-pulse bg-bg-card" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Link href="/whatsapp" className="nimbus-card gsap-card p-4 block hover:translate-y-[-1px]">
            <div className="flex items-center justify-between text-[11px] text-text-secondary">
              <span>Messaging Active</span>
              <WhatsAppLogo className="w-4 h-4 text-[#25D366]" />
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-text-primary">
                  {waConnected + tgConnected}
                </span>
                <span className="text-[11px] text-text-muted">
                  / {waTotal + tgTotal} connected
                </span>
              </div>
              <span className="text-[10px] text-text-muted">WA · TG · Mail</span>
            </div>
          </Link>

          <Link href="/instagram" className="nimbus-card gsap-card p-4 block hover:translate-y-[-1px]">
            <div className="flex items-center justify-between text-[11px] text-text-secondary">
              <span>Social 2FA Vault</span>
              <ShieldCheck className="w-4 h-4 text-[#E1306C]" />
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-text-primary">{totalSocial}</span>
                <span className="text-[11px] text-text-muted">accounts</span>
              </div>
              <span className="text-[10px] text-text-muted">
                {igCount} IG · {fbCount} FB
              </span>
            </div>
          </Link>

          <Link href="/tools" className="nimbus-card gsap-card p-4 block hover:translate-y-[-1px]">
            <div className="flex items-center justify-between text-[11px] text-text-secondary">
              <span>Toolbox Modules</span>
              <Wrench className="w-4 h-4 text-accent-secondary" />
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold text-text-primary">
                  {data?.tools.activeCount ?? 0}
                </span>
                <span className="text-[11px] text-text-muted">ready</span>
              </div>
              <span className="text-[10px] text-text-muted">OSINT &amp; Files</span>
            </div>
          </Link>

          <Link href="/server" className="nimbus-card gsap-card p-4 block hover:translate-y-[-1px]">
            <div className="flex items-center justify-between text-[11px] text-text-secondary">
              <span>System Health</span>
              <Server className="w-4 h-4 text-status-success" />
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-lg font-semibold text-text-primary capitalize">
                {data?.server.status ?? 'online'}
              </span>
              <span className="text-[10px] text-text-muted">
                Up {formatUptime(data?.server.uptimeSeconds ?? 0)}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] text-text-muted">
              <div>
                <div className="flex justify-between mb-0.5">
                  <span>CPU</span>
                  <span>{cpu}%</span>
                </div>
                <div className="h-1 rounded-full bg-bg-secondary overflow-hidden">
                  <div
                    className="h-full bg-accent-primary rounded-full"
                    style={{ width: `${Math.min(100, cpu)}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between mb-0.5">
                  <span>RAM</span>
                  <span>{ram}%</span>
                </div>
                <div className="h-1 rounded-full bg-bg-secondary overflow-hidden">
                  <div
                    className="h-full bg-accent-secondary rounded-full"
                    style={{ width: `${Math.min(100, ram)}%` }}
                  />
                </div>
              </div>
            </div>
          </Link>
        </div>
      )}

      {/* Quick Module Launchpad */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {hubLinks.map((hub) => {
          const Icon = hub.icon;
          return (
            <Link
              key={hub.href}
              href={hub.href}
              className="nimbus-card gsap-card p-3.5 flex flex-col justify-between gap-3 hover:bg-bg-elevated/60"
            >
              <div className="flex items-center justify-between">
                <div className={`w-8 h-8 rounded-lg border flex items-center justify-center ${hub.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-text-muted" />
              </div>
              <div>
                <div className="text-xs font-medium text-text-primary truncate">{hub.label}</div>
                <div className="text-[11px] text-text-muted mt-0.5 truncate">{hub.sub}</div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Main 2-Column Workspace Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Sessions & Services */}
        <div className="lg:col-span-5 space-y-4">
          <div className="nimbus-card gsap-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
                WhatsApp Sessions
              </h3>
              <Link href="/whatsapp" className="text-[11px] text-accent-primary hover:underline">
                Manage
              </Link>
            </div>

            {!data?.whatsapp.accounts.length ? (
              <div className="p-4 rounded-lg bg-bg-secondary border border-border-subtle text-center">
                <p className="text-xs text-text-muted">No WhatsApp accounts configured.</p>
                <Link
                  href="/whatsapp"
                  className="inline-block mt-1.5 text-xs font-medium text-accent-primary hover:underline"
                >
                  Pair an account
                </Link>
              </div>
            ) : (
              <div className="space-y-2">
                {data.whatsapp.accounts.map((acc) => (
                  <Link
                    key={acc.id}
                    href="/whatsapp"
                    className="flex items-center justify-between p-2.5 rounded-lg bg-bg-secondary hover:bg-bg-elevated border border-border-subtle transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-text-primary truncate">{acc.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-elevated text-text-secondary truncate max-w-[140px]">
                          {acc.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-text-muted mt-0.5">
                        {acc.phoneNumber || 'Not paired'}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                        acc.status === 'connected'
                          ? 'bg-status-success/15 text-status-success'
                          : acc.status === 'error' || acc.status === 'expired'
                            ? 'bg-status-danger/15 text-status-danger'
                            : 'bg-status-warning/15 text-status-warning'
                      }`}
                    >
                      {acc.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="nimbus-card gsap-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
                Services
              </h3>
              <Link href="/server" className="text-[11px] text-accent-primary hover:underline">
                Details
              </Link>
            </div>
            <div className="space-y-2">
              {(data?.server.services ?? []).map((svc) => (
                <div
                  key={svc.name}
                  className="flex items-center justify-between p-2.5 rounded-lg bg-bg-secondary border border-border-subtle"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {svc.status === 'healthy' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-status-success shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-status-warning shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-text-primary truncate">{svc.name}</div>
                      <div className="text-[10px] text-text-muted truncate">{svc.detail}</div>
                    </div>
                  </div>
                  {svc.latencyMs !== null && (
                    <span className="text-[11px] text-text-secondary shrink-0">{svc.latencyMs}ms</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Recent Activity */}
        <div className="lg:col-span-7 nimbus-card gsap-card p-4 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-accent-primary" />
              <h3 className="text-xs font-semibold text-text-primary uppercase tracking-wider">
                Recent Activity
              </h3>
            </div>
            <Link href="/activity" className="text-[11px] text-accent-primary hover:underline">
              View all
            </Link>
          </div>

          {!data?.recentActivity.length ? (
            <div className="flex-1 flex items-center justify-center py-10 text-xs text-text-muted">
              No recent activity recorded.
            </div>
          ) : (
            <div className="divide-y divide-border-subtle flex-1">
              {data.recentActivity.map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        item.severity === 'error'
                          ? 'bg-status-danger'
                          : item.severity === 'warning'
                            ? 'bg-status-warning'
                            : item.severity === 'success'
                              ? 'bg-status-success'
                              : 'bg-accent-primary'
                      }`}
                    />
                    <span className="px-1.5 py-0.5 rounded bg-bg-secondary border border-border-subtle text-text-secondary text-[10px] uppercase shrink-0">
                      {item.category}
                    </span>
                    <span className="text-text-primary truncate">{item.message}</span>
                  </div>
                  <span className="text-[10px] text-text-muted shrink-0">
                    {new Date(item.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  MessageSquare,
  Wrench,
  Server,
  Activity,
  ArrowUpRight,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  Clock,
} from 'lucide-react';
import { apiFetch, formatUptime } from '@/lib/api';
import { useNimbus } from '@/components/providers/Providers';
import { usePageEntrance, useStaggerReveal } from '@/lib/gsap';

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

  return (
    <div ref={pageRef} className="space-y-6">
      {/* Header / Welcome */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-text-primary">
            Welcome back, {user?.name || 'Owner'}
          </h2>
          <p className="text-sm text-text-secondary mt-0.5">
            Personal control centre status and quick operations.
          </p>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-text-secondary bg-bg-card border border-border-subtle rounded-lg px-3.5 py-2 self-start sm:self-auto">
          <Clock className="w-3.5 h-3.5 text-accent-primary" />
          <span className="font-mono">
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

      {/* Stat Cards */}
      {overviewQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="nimbus-card p-5 h-28 animate-pulse bg-bg-card" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link href="/whatsapp" className="nimbus-card gsap-card p-5 block">
            <div className="flex items-center justify-between text-text-secondary text-xs font-medium">
              <span>WhatsApp Accounts</span>
              <MessageSquare className="w-4 h-4 text-accent-primary" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-2xl font-display font-semibold text-text-primary">
                {data?.whatsapp.connected ?? 0}
              </span>
              <span className="text-xs text-text-muted">
                / {data?.whatsapp.total ?? 0} connected
              </span>
            </div>
          </Link>

          <Link href="/tools" className="nimbus-card gsap-card p-5 block">
            <div className="flex items-center justify-between text-text-secondary text-xs font-medium">
              <span>Active Tools</span>
              <Wrench className="w-4 h-4 text-accent-secondary" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-2xl font-display font-semibold text-text-primary">
                {data?.tools.activeCount ?? 0}
              </span>
              <span className="text-xs text-text-muted">modules ready</span>
            </div>
          </Link>

          <Link href="/server" className="nimbus-card gsap-card p-5 block">
            <div className="flex items-center justify-between text-text-secondary text-xs font-medium">
              <span>Server Health</span>
              <Server className="w-4 h-4 text-status-success" />
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-display font-semibold text-text-primary capitalize">
                {data?.server.status ?? 'online'}
              </span>
              <span className="text-xs font-mono text-text-muted">
                CPU {data?.server.cpuPercent ?? 0}% · RAM {data?.server.memoryPercent ?? 0}%
              </span>
            </div>
          </Link>

          <div className="nimbus-card gsap-card p-5">
            <div className="flex items-center justify-between text-text-secondary text-xs font-medium">
              <span>Connection Status</span>
              <Wifi className={`w-4 h-4 ${wsConnected ? 'text-status-success' : 'text-status-warning'}`} />
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-2xl font-display font-semibold text-text-primary">
                {wsConnected ? 'Live' : 'Syncing'}
              </span>
              <span className="text-xs font-mono text-text-muted">
                Up {formatUptime(data?.server.uptimeSeconds ?? 0)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Quick Actions + WhatsApp Accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="nimbus-card gsap-card p-5 space-y-3">
          <h3 className="text-sm font-semibold text-text-primary">Quick Actions</h3>
          <div className="grid grid-cols-1 gap-2">
            {[
              { label: 'Manage WhatsApp Accounts', href: '/whatsapp', sub: 'QR pairing & chats' },
              { label: 'Subdomain Finder (CT Logs)', href: '/tools/ct-subdomains', sub: 'Inspect public subdomains' },
              { label: 'Public OSINT Lookup', href: '/tools/rdap-domain', sub: 'RDAP, subdomains & IP intel' },
              { label: 'View Server Logs', href: '/server', sub: 'Metrics & services' },
            ].map((action) => (
              <Link
                key={action.href}
                href={action.href}
                className="flex items-center justify-between p-3 rounded-lg bg-bg-secondary hover:bg-bg-elevated border border-border-subtle transition-colors min-h-[44px]"
              >
                <div>
                  <div className="text-xs font-medium text-text-primary">{action.label}</div>
                  <div className="text-[11px] text-text-muted">{action.sub}</div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-text-muted" />
              </Link>
            ))}
          </div>
        </div>

        {/* WhatsApp Accounts Status */}
        <div className="nimbus-card gsap-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-primary">WhatsApp Sessions</h3>
            <Link href="/whatsapp" className="text-xs text-accent-primary hover:underline">
              Open
            </Link>
          </div>
          {!data?.whatsapp.accounts.length ? (
            <div className="p-4 rounded-lg bg-bg-secondary border border-border-subtle text-center">
              <p className="text-xs text-text-muted">No WhatsApp accounts configured yet.</p>
              <Link
                href="/whatsapp"
                className="inline-block mt-2 text-xs font-medium text-accent-primary hover:underline"
              >
                Add an account
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              {data.whatsapp.accounts.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between p-3 rounded-lg bg-bg-secondary border border-border-subtle"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-text-primary truncate">{acc.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-elevated text-text-secondary">
                        {acc.label}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-text-muted mt-0.5">
                      {acc.phoneNumber || 'Not paired'}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                      acc.status === 'connected'
                        ? 'bg-status-success/15 text-status-success'
                        : acc.status === 'error' || acc.status === 'expired'
                          ? 'bg-status-danger/15 text-status-danger'
                          : 'bg-bg-elevated text-text-secondary'
                    }`}
                  >
                    {acc.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Service Health */}
        <div className="nimbus-card gsap-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-primary">Services</h3>
            <Link href="/server" className="text-xs text-accent-primary hover:underline">
              Details
            </Link>
          </div>
          <div className="space-y-2">
            {(data?.server.services ?? []).map((svc) => (
              <div
                key={svc.name}
                className="flex items-center justify-between p-3 rounded-lg bg-bg-secondary border border-border-subtle"
              >
                <div className="flex items-center gap-2.5">
                  {svc.status === 'healthy' ? (
                    <CheckCircle2 className="w-4 h-4 text-status-success shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-status-warning shrink-0" />
                  )}
                  <div>
                    <div className="text-xs font-medium text-text-primary">{svc.name}</div>
                    <div className="text-[11px] text-text-muted">{svc.detail}</div>
                  </div>
                </div>
                {svc.latencyMs !== null && (
                  <span className="text-[11px] font-mono text-text-secondary">{svc.latencyMs}ms</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="nimbus-card gsap-card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-accent-primary" />
            <h3 className="text-sm font-semibold text-text-primary">Recent Activity</h3>
          </div>
          <Link href="/activity" className="text-xs text-accent-primary hover:underline">
            View all
          </Link>
        </div>

        {!data?.recentActivity.length ? (
          <p className="text-xs text-text-muted py-4 text-center">No recent activity recorded.</p>
        ) : (
          <div className="divide-y divide-border-subtle">
            {data.recentActivity.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded bg-bg-secondary text-text-secondary font-mono text-[10px] uppercase shrink-0">
                    {item.category}
                  </span>
                  <span className="text-text-primary truncate">{item.message}</span>
                </div>
                <span className="text-[11px] text-text-muted font-mono shrink-0">
                  {new Date(item.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

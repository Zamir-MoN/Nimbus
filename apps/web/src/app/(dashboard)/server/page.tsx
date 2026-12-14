'use client';

import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Terminal,
  RotateCcw,
} from 'lucide-react';
import type { ServerLogEntryDTO, ServerMetricsDTO } from '@nimbus/shared';
import { apiFetch, formatBytes, formatUptime } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';

export default function ServerManagerPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const [logLevel, setLogLevel] = useState('all');
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  usePageEntrance(pageRef, []);

  const metricsQuery = useQuery({
    queryKey: ['server', 'metrics'],
    queryFn: () => apiFetch<{ metrics: ServerMetricsDTO }>('/api/server/metrics'),
    refetchInterval: 5000,
  });

  const logsQuery = useQuery({
    queryKey: ['server', 'logs', logLevel],
    queryFn: () =>
      apiFetch<{ logs: ServerLogEntryDTO[] }>(
        `/api/server/logs?limit=100${logLevel !== 'all' ? `&level=${logLevel}` : ''}`,
      ),
    refetchInterval: 5000,
  });

  const m = metricsQuery.data?.metrics;
  const logs = logsQuery.data?.logs ?? [];

  async function runAction(action: 'clear_logs' | 'ping_services' | 'reconnect_worker') {
    setActionMsg(null);
    const res = await apiFetch<{ message?: string }>('/api/server/actions', {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    setActionMsg(res.message || 'Action completed');
    queryClient.invalidateQueries({ queryKey: ['server'] });
  }

  return (
    <div ref={pageRef} className="space-y-5">
      {/* Header & Authorized Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-text-primary">
            {m?.hostname || 'NIMBUS Host'}
          </h2>
          <p className="text-xs text-text-secondary font-mono mt-0.5">
            {m?.platform || 'Loading...'} · Uptime {formatUptime(m?.uptimeSeconds ?? 0)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => runAction('ping_services')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-bg-card border border-border-subtle text-xs text-text-primary hover:bg-bg-elevated min-h-[38px]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Check Services
          </button>
          <button
            onClick={() => runAction('reconnect_worker')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-bg-card border border-border-subtle text-xs text-text-primary hover:bg-bg-elevated min-h-[38px]"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Recover Worker
          </button>
          <button
            onClick={() => runAction('clear_logs')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-bg-card border border-border-subtle text-xs text-text-secondary hover:text-text-primary min-h-[38px]"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear Logs
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="rounded-lg border border-accent-primary/30 bg-accent-primary/10 px-4 py-2 text-xs text-accent-primary">
          {actionMsg}
        </div>
      )}

      {/* Resource Gauges */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="nimbus-card p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>CPU Usage</span>
            <Cpu className="w-4 h-4 text-accent-primary" />
          </div>
          <div className="text-2xl font-display font-semibold">{m?.cpu.usagePercent ?? 0}%</div>
          <div className="w-full h-1.5 rounded-full bg-bg-secondary overflow-hidden">
            <div
              className="h-full bg-accent-primary transition-all duration-300"
              style={{ width: `${Math.min(100, m?.cpu.usagePercent ?? 0)}%` }}
            />
          </div>
          <div className="text-[11px] font-mono text-text-muted">
            {m?.cpu.cores ?? 0} cores · Load {m?.cpu.loadAvg.join(', ') ?? '0, 0, 0'}
          </div>
        </div>

        <div className="nimbus-card p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>RAM Usage</span>
            <MemoryStick className="w-4 h-4 text-accent-secondary" />
          </div>
          <div className="text-2xl font-display font-semibold">{m?.memory.usagePercent ?? 0}%</div>
          <div className="w-full h-1.5 rounded-full bg-bg-secondary overflow-hidden">
            <div
              className="h-full bg-accent-secondary transition-all duration-300"
              style={{ width: `${Math.min(100, m?.memory.usagePercent ?? 0)}%` }}
            />
          </div>
          <div className="text-[11px] font-mono text-text-muted">
            {formatBytes(m?.memory.usedBytes ?? 0)} / {formatBytes(m?.memory.totalBytes ?? 0)}
          </div>
        </div>

        <div className="nimbus-card p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Disk Usage</span>
            <HardDrive className="w-4 h-4 text-status-warning" />
          </div>
          <div className="text-2xl font-display font-semibold">{m?.disk.usagePercent ?? 0}%</div>
          <div className="w-full h-1.5 rounded-full bg-bg-secondary overflow-hidden">
            <div
              className="h-full bg-status-warning transition-all duration-300"
              style={{ width: `${Math.min(100, m?.disk.usagePercent ?? 0)}%` }}
            />
          </div>
          <div className="text-[11px] font-mono text-text-muted">
            {formatBytes(m?.disk.usedBytes ?? 0)} / {formatBytes(m?.disk.totalBytes ?? 0)} ({m?.disk.mount ?? '/'})
          </div>
        </div>

        <div className="nimbus-card p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Network Interfaces</span>
            <Network className="w-4 h-4 text-status-success" />
          </div>
          <div className="space-y-1.5">
            {(m?.network.interfaces ?? []).slice(0, 3).map((iface, idx) => (
              <div key={`${iface.name}-${idx}`} className="text-[11px] font-mono flex justify-between gap-2">
                <span className="text-text-muted truncate">{iface.name}</span>
                <span className="text-text-primary truncate">{iface.address}</span>
              </div>
            ))}
            {!(m?.network.interfaces?.length) && (
              <div className="text-xs text-text-muted">No external interfaces</div>
            )}
          </div>
        </div>
      </div>

      {/* Services + Recent Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 nimbus-card p-5 space-y-3">
          <h3 className="text-sm font-semibold text-text-primary">Service Health</h3>
          <div className="space-y-2.5">
            {(m?.services ?? []).map((svc) => (
              <div
                key={svc.name}
                className="p-3 rounded-lg bg-bg-secondary border border-border-subtle flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5">
                  {svc.status === 'healthy' ? (
                    <CheckCircle2 className="w-4 h-4 text-status-success" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-status-danger" />
                  )}
                  <div>
                    <div className="text-xs font-medium text-text-primary">{svc.name}</div>
                    <div className="text-[11px] text-text-muted">{svc.detail}</div>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-text-secondary">
                  {svc.latencyMs !== null ? `${svc.latencyMs}ms` : '—'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 nimbus-card p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-accent-primary" />
              <h3 className="text-sm font-semibold text-text-primary">Recent Logs</h3>
            </div>
            <select
              value={logLevel}
              onChange={(e) => setLogLevel(e.target.value)}
              className="nimbus-input px-2.5 py-1 text-xs"
            >
              <option value="all">All Levels</option>
              <option value="info">Info</option>
              <option value="warn">Warn</option>
              <option value="error">Error</option>
            </select>
          </div>

          <div className="bg-bg-secondary border border-border-subtle rounded-lg p-3 h-72 overflow-y-auto font-mono text-[11px] space-y-1.5">
            {logs.length === 0 ? (
              <div className="text-text-muted text-center py-8">No logs recorded yet.</div>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="flex items-start gap-2 leading-relaxed">
                  <span className="text-text-muted shrink-0">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                  <span
                    className={`uppercase shrink-0 w-10 ${
                      log.level === 'error'
                        ? 'text-status-danger'
                        : log.level === 'warn'
                          ? 'text-status-warning'
                          : 'text-accent-secondary'
                    }`}
                  >
                    {log.level}
                  </span>
                  <span className="text-accent-primary shrink-0">[{log.service}]</span>
                  <span className="text-text-primary break-all">{log.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

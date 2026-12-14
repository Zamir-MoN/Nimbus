'use client';

import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Bell, CheckCheck } from 'lucide-react';
import type { ActivityLogDTO, NotificationDTO } from '@nimbus/shared';
import { apiFetch } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';

const CATEGORIES = ['all', 'whatsapp', 'tool', 'server', 'auth', 'system'] as const;

export default function ActivityPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<string>('all');

  usePageEntrance(pageRef, []);

  const activityQuery = useQuery({
    queryKey: ['activity', category],
    queryFn: () =>
      apiFetch<{ activities: ActivityLogDTO[] }>(`/api/activity?category=${category}&limit=80`),
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{ notifications: NotificationDTO[]; unreadCount: number }>('/api/activity/notifications'),
  });

  async function markAllRead() {
    await apiFetch('/api/activity/notifications/read-all', { method: 'POST' });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }

  const activities = activityQuery.data?.activities ?? [];
  const notifications = notificationsQuery.data?.notifications ?? [];

  return (
    <div ref={pageRef} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Activity Stream */}
      <div className="lg:col-span-8 nimbus-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-accent-primary" />
            <h2 className="text-sm font-semibold text-text-primary">Activity Log</h2>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={`px-2.5 py-1.5 rounded-md text-xs capitalize shrink-0 ${
                  category === c
                    ? 'bg-accent-primary/15 text-accent-primary'
                    : 'bg-bg-secondary text-text-secondary hover:text-text-primary'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-border-subtle">
          {activities.length === 0 ? (
            <p className="text-xs text-text-muted py-8 text-center">No activity events yet.</p>
          ) : (
            activities.map((a) => (
              <div key={a.id} className="py-3 flex items-start justify-between gap-4 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        a.severity === 'success'
                          ? 'bg-status-success'
                          : a.severity === 'warning'
                            ? 'bg-status-warning'
                            : a.severity === 'error'
                              ? 'bg-status-danger'
                              : 'bg-accent-primary'
                      }`}
                    />
                    <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-bg-secondary text-text-secondary">
                      {a.category}
                    </span>
                    <span className="font-medium text-text-primary truncate">{a.message}</span>
                  </div>
                  <div className="text-[11px] font-mono text-text-muted pl-4">{a.action}</div>
                </div>
                <span className="text-[11px] font-mono text-text-muted shrink-0">
                  {new Date(a.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Notifications Panel */}
      <div className="lg:col-span-4 nimbus-card p-5 space-y-4 self-start">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-accent-secondary" />
            <h2 className="text-sm font-semibold text-text-primary">Notifications</h2>
          </div>
          <button
            onClick={markAllRead}
            className="text-xs text-accent-primary hover:underline flex items-center gap-1"
          >
            <CheckCheck className="w-3.5 h-3.5" /> Mark all read
          </button>
        </div>

        <div className="space-y-2.5">
          {notifications.length === 0 ? (
            <p className="text-xs text-text-muted py-6 text-center">No notifications.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`p-3 rounded-lg bg-bg-secondary border border-border-subtle text-xs ${
                  n.read ? 'opacity-60' : ''
                }`}
              >
                <div className="font-medium text-text-primary">{n.title}</div>
                <div className="text-text-secondary mt-0.5">{n.message}</div>
                <div className="text-[10px] font-mono text-text-muted mt-1.5">
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

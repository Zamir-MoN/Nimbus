import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { wsHub } from '../ws/hub.js';

export async function recordActivity(params: {
  category: 'whatsapp' | 'tool' | 'server' | 'auth' | 'system';
  severity?: 'info' | 'success' | 'warning' | 'error';
  action: string;
  message: string;
  metadata?: Record<string, unknown>;
  notify?: {
    title: string;
  };
}) {
  const severity = params.severity ?? 'info';

  const activity = await prisma.activityLog.create({
    data: {
      category: params.category,
      severity,
      action: params.action,
      message: params.message,
      metadata: (params.metadata as Prisma.InputJsonValue) ?? undefined,
    },
  });

  wsHub.broadcast('activity:new', {
    id: activity.id,
    category: activity.category,
    severity: activity.severity,
    action: activity.action,
    message: activity.message,
    metadata: activity.metadata,
    createdAt: activity.createdAt.toISOString(),
  });

  if (params.notify) {
    const notification = await prisma.notification.create({
      data: {
        title: params.notify.title,
        message: params.message,
        severity,
        category: params.category,
      },
    });

    wsHub.broadcast('notification:new', {
      id: notification.id,
      title: notification.title,
      message: notification.message,
      severity: notification.severity,
      category: notification.category,
      read: notification.read,
      createdAt: notification.createdAt.toISOString(),
    });
  }

  return activity;
}

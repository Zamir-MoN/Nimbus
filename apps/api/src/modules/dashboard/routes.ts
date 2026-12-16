import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { requireAuth } from '../../middleware/auth.js';
import { collectServerMetrics } from '../server/routes.js';

const router = Router();

router.get('/overview', requireAuth, async (_req, res, next) => {
  try {
    const [
      accounts,
      telegramAccounts,
      mailCount,
      socialAccounts,
      toolsCount,
      recentActivity,
      unreadNotifications,
      serverMetrics,
    ] = await Promise.all([
      prisma.whatsAppAccount.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          label: true,
          phoneNumber: true,
          status: true,
          lastConnectedAt: true,
        },
      }),
      prisma.telegramAccount.findMany({
        select: { id: true, status: true },
      }),
      prisma.mailAccount.count(),
      prisma.socialAccount.findMany({
        select: { id: true, platform: true },
      }),
      prisma.toolRegistry.count({ where: { enabled: true } }),
      prisma.activityLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.notification.count({ where: { read: false } }),
      collectServerMetrics(),
    ]);

    const igCount = socialAccounts.filter((s) => s.platform === 'instagram').length;
    const fbCount = socialAccounts.filter((s) => s.platform === 'facebook').length;

    res.json({
      overview: {
        whatsapp: {
          total: accounts.length,
          connected: accounts.filter((a) => a.status === 'connected').length,
          accounts: accounts.map((a) => ({
            ...a,
            lastConnectedAt: a.lastConnectedAt?.toISOString() ?? null,
          })),
        },
        telegram: {
          total: telegramAccounts.length,
          connected: telegramAccounts.filter((t) => t.status === 'connected').length,
        },
        mail: {
          total: mailCount,
        },
        social: {
          instagram: igCount,
          facebook: fbCount,
          total: socialAccounts.length,
        },
        tools: {
          activeCount: toolsCount,
        },
        server: {
          status: serverMetrics.status,
          cpuPercent: serverMetrics.cpu.usagePercent,
          memoryPercent: serverMetrics.memory.usagePercent,
          diskPercent: serverMetrics.disk.usagePercent,
          uptimeSeconds: serverMetrics.uptimeSeconds,
          services: serverMetrics.services,
        },
        recentActivity: recentActivity.map((a) => ({
          id: a.id,
          category: a.category,
          severity: a.severity,
          action: a.action,
          message: a.message,
          createdAt: a.createdAt.toISOString(),
        })),
        unreadNotifications,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;

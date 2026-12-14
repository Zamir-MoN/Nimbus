import { Router } from 'express';
import { updateSettingsSchema } from '@nimbus/shared';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { type AuthenticatedRequest, requireAuth, requireCsrf } from '../../middleware/auth.js';

const router = Router();

router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const settings = await prisma.appSetting.upsert({
      where: { userId: req.auth!.userId },
      update: {},
      create: { userId: req.auth!.userId },
    });

    res.json({
      settings: {
        theme: settings.theme,
        accentColor: settings.accentColor,
        animationsEnabled: settings.animationsEnabled,
        reducedMotion: settings.reducedMotion,
        notificationsEnabled: settings.notificationsEnabled,
        notifyWhatsAppEvents: settings.notifyWhatsAppEvents,
        notifyServerAlerts: settings.notifyServerAlerts,
        notifyAuthEvents: settings.notifyAuthEvents,
        sidebarCollapsedDefault: settings.sidebarCollapsedDefault,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = updateSettingsSchema.parse(req.body);
    const updated = await prisma.appSetting.upsert({
      where: { userId: req.auth!.userId },
      update: parsed,
      create: { userId: req.auth!.userId, ...parsed },
    });

    res.json({
      settings: {
        theme: updated.theme,
        accentColor: updated.accentColor,
        animationsEnabled: updated.animationsEnabled,
        reducedMotion: updated.reducedMotion,
        notificationsEnabled: updated.notificationsEnabled,
        notifyWhatsAppEvents: updated.notifyWhatsAppEvents,
        notifyServerAlerts: updated.notifyServerAlerts,
        notifyAuthEvents: updated.notifyAuthEvents,
        sidebarCollapsedDefault: updated.sidebarCollapsedDefault,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/system-health', requireAuth, async (_req, res, next) => {
  try {
    let dbOk = false;
    let dbLatencyMs: number | null = null;
    const dbStart = performance.now();
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
      dbLatencyMs = Math.round(performance.now() - dbStart);
    } catch {
      dbOk = false;
    }

    let workerOk = false;
    try {
      const r = await fetch(`${env.WORKER_URL}/health`, { signal: AbortSignal.timeout(2500) });
      workerOk = r.ok;
    } catch {
      workerOk = false;
    }

    const [accountCount, toolCount, activityCount, executionCount] = await Promise.all([
      prisma.whatsAppAccount.count(),
      prisma.toolRegistry.count({ where: { enabled: true } }),
      prisma.activityLog.count(),
      prisma.toolExecution.count(),
    ]);

    res.json({
      health: {
        database: { ok: dbOk, latencyMs: dbLatencyMs },
        worker: { ok: workerOk },
        counts: {
          whatsappAccounts: accountCount,
          enabledTools: toolCount,
          activityLogs: activityCount,
          toolExecutions: executionCount,
        },
        appInfo: {
          name: 'NIMBUS',
          version: '1.0.0',
          nodeVersion: process.version,
          environment: env.NODE_ENV,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;

import { Router } from 'express';
import os from 'node:os';
import fs from 'node:fs/promises';
import { serverActionSchema } from '@nimbus/shared';
import type { ServerMetricsDTO } from '@nimbus/shared';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { recordActivity } from '../../lib/activity.js';
import { requireAuth, requireCsrf } from '../../middleware/auth.js';

const router = Router();

let prevCpuTimes = os.cpus().map((c) => c.times);

function sampleCpuUsagePercent(): number {
  const cpus = os.cpus();
  let idleDelta = 0;
  let totalDelta = 0;

  cpus.forEach((cpu, idx) => {
    const prev = prevCpuTimes[idx] || cpu.times;
    const idle = cpu.times.idle - prev.idle;
    const total =
      cpu.times.user -
      prev.user +
      (cpu.times.nice - prev.nice) +
      (cpu.times.sys - prev.sys) +
      (cpu.times.irq - prev.irq) +
      idle;

    idleDelta += idle;
    totalDelta += total;
  });

  prevCpuTimes = cpus.map((c) => c.times);
  if (totalDelta <= 0) {
    const load = os.loadavg()[0] || 0;
    return Math.min(100, Math.round((load / Math.max(cpus.length, 1)) * 100));
  }
  return Math.max(0, Math.min(100, Math.round((1 - idleDelta / totalDelta) * 1000) / 10));
}

async function getDiskStats() {
  const mount = process.platform === 'win32' ? 'C:\\' : '/';
  try {
    const stats = await fs.statfs(mount);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const usagePercent = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : 0;
    return { totalBytes, usedBytes, freeBytes, usagePercent, mount };
  } catch {
    return { totalBytes: 0, usedBytes: 0, freeBytes: 0, usagePercent: 0, mount };
  }
}

async function checkServicesHealth() {
  const services: ServerMetricsDTO['services'] = [
    {
      name: 'NIMBUS API',
      status: 'healthy',
      latencyMs: 1,
      detail: `Node ${process.version}`,
    },
  ];

  // PostgreSQL check
  const dbStart = performance.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    services.push({
      name: 'PostgreSQL',
      status: 'healthy',
      latencyMs: Math.round(performance.now() - dbStart),
      detail: 'Connected',
    });
  } catch (err) {
    services.push({
      name: 'PostgreSQL',
      status: 'down',
      latencyMs: null,
      detail: err instanceof Error ? err.message : 'Unreachable',
    });
  }

  // WhatsApp Worker check
  const workerStart = performance.now();
  try {
    const res = await fetch(`${env.WORKER_URL}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    services.push({
      name: 'WhatsApp Worker',
      status: res.ok ? 'healthy' : 'degraded',
      latencyMs: Math.round(performance.now() - workerStart),
      detail: res.ok ? 'Connected' : `HTTP ${res.status}`,
    });
  } catch {
    services.push({
      name: 'WhatsApp Worker',
      status: 'down',
      latencyMs: null,
      detail: 'Worker unreachable',
    });
  }

  return services;
}

export async function collectServerMetrics(): Promise<ServerMetricsDTO> {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const load = os.loadavg();

  const interfaces: ServerMetricsDTO['network']['interfaces'] = [];
  const netIfs = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(netIfs)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (!addr.internal) {
        interfaces.push({
          name,
          address: addr.address,
          family: addr.family,
        });
      }
    }
  }

  const [disk, services] = await Promise.all([getDiskStats(), checkServicesHealth()]);
  const anyDown = services.some((s) => s.status === 'down');

  return {
    serverId: 'primary',
    name: 'NIMBUS Host',
    status: anyDown ? 'degraded' : 'online',
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    uptimeSeconds: Math.floor(os.uptime()),
    cpu: {
      usagePercent: sampleCpuUsagePercent(),
      cores: cpus.length,
      loadAvg: [
        Math.round(load[0] * 100) / 100,
        Math.round(load[1] * 100) / 100,
        Math.round(load[2] * 100) / 100,
      ],
      model: cpus[0]?.model || 'Unknown CPU',
    },
    memory: {
      totalBytes: totalMem,
      usedBytes: usedMem,
      freeBytes: freeMem,
      usagePercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : 0,
    },
    disk,
    network: {
      rxBytesPerSec: 0,
      txBytesPerSec: 0,
      interfaces: interfaces.slice(0, 6),
    },
    services,
    timestamp: new Date().toISOString(),
  };
}

router.get('/metrics', requireAuth, async (_req, res, next) => {
  try {
    const metrics = await collectServerMetrics();
    res.json({ metrics });
  } catch (err) {
    next(err);
  }
});

router.get('/logs', requireAuth, async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 300);
    const level = typeof req.query.level === 'string' ? req.query.level : undefined;
    let logs = logger.getRecentLogs(limit);
    if (level && ['info', 'warn', 'error'].includes(level)) {
      logs = logs.filter((l) => l.level === level);
    }
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

router.post('/actions', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const { action } = serverActionSchema.parse(req.body);

    if (action === 'clear_logs') {
      logger.clearLogs();
      logger.info('server', 'In-memory log buffer cleared by owner');
      await recordActivity({
        category: 'server',
        severity: 'info',
        action: 'logs_cleared',
        message: 'Cleared recent server log buffer',
      });
      res.json({ ok: true, message: 'Server log buffer cleared' });
      return;
    }

    if (action === 'ping_services') {
      const metrics = await collectServerMetrics();
      res.json({ ok: true, services: metrics.services });
      return;
    }

    if (action === 'reconnect_worker') {
      const workerRes = await fetch(`${env.WORKER_URL}/internal/recover-all`, {
        method: 'POST',
        headers: { 'x-worker-secret': env.WORKER_SHARED_SECRET },
        signal: AbortSignal.timeout(8000),
      });
      if (!workerRes.ok) {
        res.status(502).json({ error: `Worker returned HTTP ${workerRes.status}` });
        return;
      }
      await recordActivity({
        category: 'server',
        severity: 'info',
        action: 'worker_recover_triggered',
        message: 'Triggered WhatsApp worker session recovery',
      });
      res.json({ ok: true, message: 'WhatsApp worker recovery triggered' });
      return;
    }
  } catch (err) {
    next(err);
  }
});

export default router;

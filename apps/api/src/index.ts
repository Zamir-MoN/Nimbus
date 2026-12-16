import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { logger } from './lib/logger.js';
import { wsHub } from './ws/hub.js';
import { errorHandler } from './middleware/error.js';
import authRoutes from './modules/auth/routes.js';
import whatsappRoutes from './modules/whatsapp/routes.js';
import toolsRoutes from './modules/tools/routes.js';
import serverRoutes, { collectServerMetrics } from './modules/server/routes.js';
import activityRoutes from './modules/activity/routes.js';
import settingsRoutes from './modules/settings/routes.js';
import dashboardRoutes from './modules/dashboard/routes.js';
import mailRoutes from './modules/mail/routes.js';
import telegramRoutes from './modules/telegram/routes.js';
import socialRoutes from './modules/social/routes.js';

const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);

const allowedOrigins = env.CORS_ORIGIN.split(',').map((o) => o.trim());
if (process.env.RAILWAY_PUBLIC_DOMAIN) {
  allowedOrigins.push(`https://${process.env.RAILWAY_PUBLIC_DOMAIN}`);
}
if (!allowedOrigins.includes('https://nimbus-gamma-three.vercel.app')) {
  allowedOrigins.push('https://nimbus-gamma-three.vercel.app');
}
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('CORS origin not allowed'));
      }
    },
    credentials: true,
  }),
);

app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));

// Health check for Railway
app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', service: 'nimbus-api', timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({
      status: 'error',
      service: 'nimbus-api',
      error: err instanceof Error ? err.message : 'Database unreachable',
    });
  }
});

// Application routes
app.use('/api/auth', authRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/tools', toolsRoutes);
app.use('/api/server', serverRoutes);
app.use('/api/activity', activityRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/mail', mailRoutes);
app.use('/api/telegram', telegramRoutes);
app.use('/api/social', socialRoutes);

app.use(errorHandler);

const server = http.createServer(app);
wsHub.attach(server);

// Periodically push live server metrics to connected dashboard clients
const metricsTimer = setInterval(async () => {
  try {
    const metrics = await collectServerMetrics();
    wsHub.broadcast('server:metrics', metrics);
  } catch {
    // Non-fatal
  }
}, 5000);
metricsTimer.unref();

server.listen(env.API_PORT, () => {
  logger.info('api', `NIMBUS API listening on port ${env.API_PORT}`);
});

async function shutdown(signal: string) {
  logger.info('api', `Received ${signal}, shutting down gracefully`);
  clearInterval(metricsTimer);
  wsHub.close();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

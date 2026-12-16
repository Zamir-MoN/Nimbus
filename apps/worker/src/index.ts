import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { workerEnv } from './config/env.js';
import { AccountConnectionManager } from './manager.js';

const app = express();
app.use(express.json({ limit: '10mb' }));

const manager = new AccountConnectionManager();

function requireSecret(req: Request, res: Response, next: NextFunction) {
  const secret = req.get('x-worker-secret');
  if (!secret) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const a = Buffer.from(secret);
  const b = Buffer.from(workerEnv.WORKER_SHARED_SECRET);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}

app.get('/health', async (_req, res) => {
  await fs.mkdir(workerEnv.WHATSAPP_SESSION_DIR, { recursive: true }).catch(() => { });
  res.json({
    status: 'ok',
    service: 'nimbus-whatsapp-worker',
    activeAdapters: manager.getActiveCount(),
    timestamp: new Date().toISOString(),
  });
});

app.post('/internal/accounts/:id/connect', requireSecret, async (req, res) => {
  const { sessionDirName } = z.object({ sessionDirName: z.string().min(1) }).parse(req.body);
  manager.connectAccount(req.params.id, sessionDirName).catch((err) => {
    console.error(`[Worker] Connect error for ${req.params.id}:`, err);
  });
  res.json({ ok: true });
});

app.post('/internal/accounts/:id/disconnect', requireSecret, async (req, res) => {
  await manager.disconnectAccount(req.params.id);
  res.json({ ok: true });
});

app.post('/internal/accounts/:id/reconnect', requireSecret, async (req, res) => {
  const { sessionDirName } = z.object({ sessionDirName: z.string().min(1) }).parse(req.body);
  manager.reconnectAccount(req.params.id, sessionDirName).catch((err) => {
    console.error(`[Worker] Reconnect error for ${req.params.id}:`, err);
  });
  res.json({ ok: true });
});

app.post('/internal/accounts/:id/remove', requireSecret, async (req, res) => {
  const { sessionDirName } = z.object({ sessionDirName: z.string().min(1) }).parse(req.body);
  await manager.removeAccount(req.params.id, sessionDirName);
  res.json({ ok: true });
});

app.post('/internal/accounts/:id/send', requireSecret, async (req, res) => {
  try {
    const { chatJid, text, sessionDirName } = z
      .object({
        chatJid: z.string().min(3),
        text: z.string().min(1),
        sessionDirName: z.string().optional(),
      })
      .parse(req.body);
    const result = await manager.sendMessage(req.params.id, chatJid, text, sessionDirName);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/internal/accounts/:id/react', requireSecret, async (req, res) => {
  try {
    const parsed = z
      .object({
        chatJid: z.string().min(3),
        targetMessageId: z.string().min(1),
        targetFromMe: z.boolean().default(false),
        emoji: z.string().max(16),
        sessionDirName: z.string().optional(),
      })
      .parse(req.body);
    const result = await manager.sendReaction(req.params.id, parsed);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/internal/accounts/:id/send-media', requireSecret, async (req, res) => {
  try {
    const parsed = z
      .object({
        chatJid: z.string().min(3),
        base64: z.string().min(1),
        mimeType: z.string().min(1),
        fileName: z.string().optional(),
        caption: z.string().optional(),
        sessionDirName: z.string().optional(),
      })
      .parse(req.body);
    const result = await manager.sendMediaMessage(req.params.id, parsed);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/internal/recover-all', requireSecret, async (_req, res) => {
  await manager.recoverPersistedAccounts();
  res.json({ ok: true });
});

const server = app.listen(workerEnv.WORKER_PORT, async () => {
  await fs.mkdir(workerEnv.WHATSAPP_SESSION_DIR, { recursive: true }).catch(() => { });
  console.log(`[Worker] NIMBUS WhatsApp Worker listening on port ${workerEnv.WORKER_PORT}`);
  // Delay initial recovery slightly to let API finish booting if started together
  setTimeout(() => {
    manager.recoverPersistedAccounts();
  }, 3000);
});

async function shutdown(signal: string) {
  console.log(`[Worker] Received ${signal}, closing WhatsApp sockets gracefully...`);
  await manager.shutdownAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

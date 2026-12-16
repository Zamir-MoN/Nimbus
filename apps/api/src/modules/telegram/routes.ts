import { Router } from 'express';
import { Api, TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { decryptText, encryptText } from '../../lib/crypto.js';
import { recordActivity } from '../../lib/activity.js';
import { requireAuth, requireCsrf } from '../../middleware/auth.js';
import { AppError } from '../../middleware/error.js';

const router = Router();

interface PendingLogin {
  client: TelegramClient;
  phoneNumber: string;
  phoneCodeHash: string;
  apiId: number;
  apiHash: string;
}

const pendingLogins = new Map<string, PendingLogin>();
const activeClients = new Map<string, TelegramClient>();

function getApiCredentials(bodyApiId?: number, bodyApiHash?: string) {
  const apiId = bodyApiId || Number(process.env.TELEGRAM_API_ID);
  const apiHash = bodyApiHash || process.env.TELEGRAM_API_HASH || '';
  if (!apiId || !apiHash) {
    throw new AppError(
      400,
      'Telegram API ID & API Hash are required (get yours free from https://my.telegram.org)',
    );
  }
  return { apiId, apiHash };
}

async function getConnectedClient(accountId: string): Promise<TelegramClient> {
  const existing = activeClients.get(accountId);
  if (existing && existing.connected) return existing;

  const account = await prisma.telegramAccount.findUnique({ where: { id: accountId } });
  if (!account || !account.encryptedSession) {
    throw new AppError(409, 'Telegram account is not paired yet');
  }

  const decrypted = decryptText(account.encryptedSession);
  let sessionStr = decrypted;
  let storedApiId: number | undefined;
  let storedApiHash: string | undefined;
  try {
    const parsed = JSON.parse(decrypted) as {
      session?: string;
      apiId?: number;
      apiHash?: string;
    };
    if (parsed && typeof parsed === 'object' && parsed.session) {
      sessionStr = parsed.session;
      storedApiId = parsed.apiId;
      storedApiHash = parsed.apiHash;
    }
  } catch {
    // legacy plain session string
  }

  const { apiId, apiHash } = getApiCredentials(storedApiId, storedApiHash);
  const client = new TelegramClient(new StringSession(sessionStr), apiId, apiHash, {
    connectionRetries: 3,
  });
  await client.connect();
  activeClients.set(accountId, client);
  return client;
}

router.get('/accounts', requireAuth, async (_req, res, next) => {
  try {
    const accounts = await prisma.telegramAccount.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        label: true,
        phoneNumber: true,
        username: true,
        status: true,
        lastConnectedAt: true,
        lastError: true,
        createdAt: true,
      },
    });
    res.json({ accounts });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(64),
        label: z.string().trim().min(1).max(64),
      })
      .parse(req.body);

    const account = await prisma.telegramAccount.create({
      data: {
        name: parsed.name,
        label: parsed.label,
        status: 'disconnected',
      },
    });
    res.status(201).json({ account });
  } catch (err) {
    next(err);
  }
});

router.delete('/accounts/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const client = activeClients.get(id);
    if (client) {
      await client.disconnect().catch(() => {});
      activeClients.delete(id);
    }
    pendingLogins.delete(id);
    await prisma.telegramAccount.delete({ where: { id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/start-login', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const parsed = z
      .object({
        phoneNumber: z.string().trim().min(7).max(20),
        apiId: z.coerce.number().int().positive().optional(),
        apiHash: z.string().optional(),
      })
      .parse(req.body);

    const { apiId, apiHash } = getApiCredentials(parsed.apiId, parsed.apiHash);
    const client = new TelegramClient(new StringSession(''), apiId, apiHash, {
      connectionRetries: 3,
    });
    await client.connect();

    const { phoneCodeHash } = await client.sendCode({ apiId, apiHash }, parsed.phoneNumber);
    pendingLogins.set(id, { client, phoneNumber: parsed.phoneNumber, phoneCodeHash, apiId, apiHash });

    await prisma.telegramAccount.update({
      where: { id },
      data: { status: 'connecting', phoneNumber: parsed.phoneNumber, lastError: null },
    });

    res.json({ ok: true, message: 'OTP code sent to your Telegram app' });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/verify-login', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const pending = pendingLogins.get(id);
    if (!pending) {
      throw new AppError(400, 'No pending Telegram login found. Start login first.');
    }

    const { code, password } = z
      .object({
        code: z.string().trim().min(4).max(10),
        password: z.string().optional(),
      })
      .parse(req.body);

    try {
      await pending.client.invoke(
        new Api.auth.SignIn({
          phoneNumber: pending.phoneNumber,
          phoneCodeHash: pending.phoneCodeHash,
          phoneCode: code,
        }),
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('SESSION_PASSWORD_NEEDED')) {
        if (!password) {
          res.json({ requires2FA: true });
          return;
        }
        await pending.client.signInWithPassword(
          {
            apiId: pending.apiId,
            apiHash: pending.apiHash,
          },
          {
            password: async () => password,
            onError: (e) => {
              throw e;
            },
          },
        );
      } else {
        throw err;
      }
    }

    const me = (await pending.client.getMe()) as { username?: string; phone?: string };
    const sessionStr = pending.client.session.save() as unknown as string;

    await prisma.telegramAccount.update({
      where: { id },
      data: {
        status: 'connected',
        phoneNumber: me.phone || pending.phoneNumber,
        username: me.username || null,
        encryptedSession: encryptText(
          JSON.stringify({
            session: sessionStr,
            apiId: pending.apiId,
            apiHash: pending.apiHash,
          }),
        ),
        lastConnectedAt: new Date(),
        lastError: null,
      },
    });

    activeClients.set(id, pending.client);
    pendingLogins.delete(id);

    await recordActivity({
      category: 'system',
      severity: 'success',
      action: 'telegram_connected',
      message: `Connected Telegram account ${me.username ? `@${me.username}` : pending.phoneNumber}`,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/dialogs', requireAuth, async (req, res, next) => {
  try {
    const client = await getConnectedClient(String(req.params.id));
    const dialogs = await client.getDialogs({ limit: 40 });

    res.json({
      dialogs: dialogs.map((d) => ({
        id: String(d.id),
        name: d.title || d.name || 'Unknown',
        isGroup: Boolean(d.isGroup),
        isChannel: Boolean(d.isChannel),
        unreadCount: d.unreadCount ?? 0,
        lastMessageText: d.message?.message || null,
        lastMessageAt: d.date ? new Date(d.date * 1000).toISOString() : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

const avatarCache = new Map<string, { buf: Buffer | null; ts: number }>();
const mediaCache = new Map<string, { buf: Buffer; mimeType: string; ts: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

router.get('/accounts/:id/avatar/:peerId', requireAuth, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const peerId = String(req.params.peerId);
    const cacheKey = `${id}:${peerId}`;
    const cached = avatarCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      if (!cached.buf) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(cached.buf);
      return;
    }

    const client = await getConnectedClient(id);
    const photo = await client.downloadProfilePhoto(peerId, { isBig: false });
    const buf = Buffer.isBuffer(photo) && photo.length > 0 ? photo : null;
    avatarCache.set(cacheKey, { buf, ts: Date.now() });

    if (!buf) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/dialogs/:peerId/messages', requireAuth, async (req, res, next) => {
  try {
    const client = await getConnectedClient(String(req.params.id));
    const peerId = String(req.params.peerId);
    const msgs = await client.getMessages(peerId, { limit: 50 });

    res.json({
      messages: msgs.reverse().map((m) => {
        const docMime =
          m.document && 'mimeType' in m.document ? String(m.document.mimeType || '') : '';
        const isVideo = Boolean(m.video || docMime.startsWith('video/'));
        const isAudio = Boolean(m.audio || m.voice || docMime.startsWith('audio/'));
        const isImage = Boolean(m.photo || docMime.startsWith('image/'));
        const hasMedia = Boolean(m.media);
        return {
          id: String(m.id),
          fromMe: Boolean(m.out),
          body: m.message || (hasMedia && !isImage && !isVideo && !isAudio ? '[Media]' : ''),
          hasMedia,
          isImage,
          isVideo,
          isAudio,
          timestamp: m.date ? new Date(m.date * 1000).toISOString() : new Date().toISOString(),
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/media/:peerId/:msgId', requireAuth, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const peerId = String(req.params.peerId);
    const msgId = Number(req.params.msgId);
    const cacheKey = `${id}:${peerId}:${msgId}`;
    let entry = mediaCache.get(cacheKey);
    if (!entry || Date.now() - entry.ts >= CACHE_TTL_MS) {
      const client = await getConnectedClient(id);
      const msgs = await client.getMessages(peerId, { ids: [msgId] });
      const msg = msgs[0];
      if (!msg || !msg.media) {
        res.status(404).end();
        return;
      }

      const downloaded = await client.downloadMedia(msg, {});
      if (!Buffer.isBuffer(downloaded) || downloaded.length === 0) {
        res.status(404).end();
        return;
      }

      const docMime =
        msg.document && 'mimeType' in msg.document ? String(msg.document.mimeType || '') : '';
      const mimeType =
        docMime ||
        (msg.video
          ? 'video/mp4'
          : msg.voice
            ? 'audio/ogg'
            : msg.audio
              ? 'audio/mpeg'
              : 'image/jpeg');

      if (mediaCache.size > 60) {
        const oldestKey = mediaCache.keys().next().value;
        if (oldestKey) mediaCache.delete(oldestKey);
      }
      entry = { buf: downloaded, mimeType, ts: Date.now() };
      mediaCache.set(cacheKey, entry);
    }

    const total = entry.buf.length;
    const range = req.headers.range;
    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=600');

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', chunkSize);
      res.send(entry.buf.subarray(start, end + 1));
      return;
    }

    res.setHeader('Content-Length', total);
    res.send(entry.buf);
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/send', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const client = await getConnectedClient(String(req.params.id));
    const { peerId, text } = z
      .object({
        peerId: z.string().min(1),
        text: z.string().trim().min(1).max(4096),
      })
      .parse(req.body);

    const sent = await client.sendMessage(peerId, { message: text });
    res.json({ ok: true, messageId: String(sent.id) });
  } catch (err) {
    next(err);
  }
});

export default router;

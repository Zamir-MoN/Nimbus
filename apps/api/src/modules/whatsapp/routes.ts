import { Router } from 'express';
import crypto from 'node:crypto';
import {
  createWhatsAppAccountSchema,
  sendWhatsAppMessageSchema,
  updateWhatsAppAccountSchema,
} from '@nimbus/shared';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { recordActivity } from '../../lib/activity.js';
import { wsHub } from '../../ws/hub.js';
import {
  requireAuth,
  requireCsrf,
  requireWorkerSecret,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/error.js';

const router = Router();

async function callWorker(path: string, method: string, body?: unknown) {
  const url = `${env.WORKER_URL}${path}`;
  const res = await fetch(url, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-worker-secret': env.WORKER_SHARED_SECRET,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let message = text;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) message = parsed.error;
    } catch {
      // keep raw text
    }
    throw new AppError(
      res.status >= 400 && res.status < 500 ? res.status : 502,
      message || `WhatsApp worker returned ${res.status}`,
    );
  }
  return res.json().catch(() => ({}));
}

function serializeAccount(a: {
  id: string;
  name: string;
  label: string;
  phoneNumber: string | null;
  status: string;
  lastConnectedAt: Date | null;
  lastError: string | null;
  qrCodeDataUrl: string | null;
  qrExpiresAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: a.id,
    name: a.name,
    label: a.label,
    phoneNumber: a.phoneNumber,
    status: a.status,
    lastConnectedAt: a.lastConnectedAt?.toISOString() ?? null,
    lastError: a.lastError,
    qrCodeDataUrl: a.qrCodeDataUrl,
    qrExpiresAt: a.qrExpiresAt?.toISOString() ?? null,
    isActive: a.isActive,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

// ==========================================
// User-facing authenticated routes
// ==========================================

router.get('/accounts', requireAuth, async (_req, res, next) => {
  try {
    const accounts = await prisma.whatsAppAccount.findMany({
      orderBy: { createdAt: 'asc' },
    });
    res.json({ accounts: accounts.map(serializeAccount) });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = createWhatsAppAccountSchema.parse(req.body);
    const sessionDirName = `wa_${crypto.randomUUID().replace(/-/g, '')}`;

    const account = await prisma.whatsAppAccount.create({
      data: {
        name: parsed.name,
        label: parsed.label,
        sessionDirName,
        status: 'disconnected',
      },
    });

    await recordActivity({
      category: 'whatsapp',
      severity: 'info',
      action: 'account_created',
      message: `Added WhatsApp account "${account.name}" (${account.label})`,
      metadata: { accountId: account.id },
    });

    res.status(201).json({ account: serializeAccount(account) });
  } catch (err) {
    next(err);
  }
});

router.patch('/accounts/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = updateWhatsAppAccountSchema.parse(req.body);
    const existing = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      throw new AppError(404, 'WhatsApp account not found');
    }

    const updated = await prisma.whatsAppAccount.update({
      where: { id: existing.id },
      data: {
        name: parsed.name ?? existing.name,
        label: parsed.label ?? existing.label,
      },
    });

    await recordActivity({
      category: 'whatsapp',
      severity: 'info',
      action: 'account_updated',
      message: `Updated WhatsApp account "${updated.name}" (${updated.label})`,
      metadata: { accountId: updated.id },
    });

    res.json({ account: serializeAccount(updated) });
  } catch (err) {
    next(err);
  }
});

router.delete('/accounts/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const existing = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      throw new AppError(404, 'WhatsApp account not found');
    }

    await callWorker(`/internal/accounts/${existing.id}/remove`, 'POST', {
      sessionDirName: existing.sessionDirName,
    }).catch(() => { });

    await prisma.whatsAppAccount.delete({ where: { id: existing.id } });

    await recordActivity({
      category: 'whatsapp',
      severity: 'warning',
      action: 'account_removed',
      message: `Removed WhatsApp account "${existing.name}"`,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/connect', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!account) throw new AppError(404, 'WhatsApp account not found');

    await prisma.whatsAppAccount.update({
      where: { id: account.id },
      data: { status: 'connecting', lastError: null, qrCodeDataUrl: null },
    });

    await callWorker(`/internal/accounts/${account.id}/connect`, 'POST', {
      sessionDirName: account.sessionDirName,
    });

    res.json({ ok: true, status: 'connecting' });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/disconnect', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!account) throw new AppError(404, 'WhatsApp account not found');

    await callWorker(`/internal/accounts/${account.id}/disconnect`, 'POST', {});
    await prisma.whatsAppAccount.update({
      where: { id: account.id },
      data: { status: 'disconnected', qrCodeDataUrl: null, qrExpiresAt: null },
    });

    res.json({ ok: true, status: 'disconnected' });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/reconnect', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!account) throw new AppError(404, 'WhatsApp account not found');

    await prisma.whatsAppAccount.update({
      where: { id: account.id },
      data: { status: 'reconnecting', lastError: null },
    });

    await callWorker(`/internal/accounts/${account.id}/reconnect`, 'POST', {
      sessionDirName: account.sessionDirName,
    });

    res.json({ ok: true, status: 'reconnecting' });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/chats', requireAuth, async (req, res, next) => {
  try {
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const chats = await prisma.whatsAppChat.findMany({
      where: {
        accountId: req.params.id,
        ...(search
          ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { jid: { contains: search, mode: 'insensitive' } },
              { lastMessageText: { contains: search, mode: 'insensitive' } },
            ],
          }
          : {}),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      take: limit,
      skip: offset,
    });

    res.json({
      chats: chats.map((c) => ({
        ...c,
        lastMessageAt: c.lastMessageAt?.toISOString() ?? null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/chats/:chatJid/messages', requireAuth, async (req, res, next) => {
  try {
    const chatJid = decodeURIComponent(req.params.chatJid);
    const limit = Math.min(Number(req.query.limit) || 60, 200);
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const [messages, reactionRows] = await Promise.all([
      prisma.whatsAppMessage.findMany({
        where: {
          accountId: req.params.id,
          chatJid,
          type: { not: 'reaction' },
          ...(search ? { body: { contains: search, mode: 'insensitive' } } : {}),
        },
        orderBy: { timestamp: 'desc' },
        take: limit,
      }),
      prisma.whatsAppMessage.findMany({
        where: {
          accountId: req.params.id,
          chatJid,
          type: 'reaction',
        },
        orderBy: { timestamp: 'asc' },
      }),
    ]);

    const reactionsByTarget = new Map<
      string,
      Array<{ emoji: string; fromMe: boolean; senderName: string | null }>
    >();
    for (const r of reactionRows) {
      const targetId = r.mediaFileName;
      if (!targetId || !r.body) continue;
      const list = reactionsByTarget.get(targetId) ?? [];
      list.push({
        emoji: r.body,
        fromMe: r.fromMe,
        senderName: r.senderName,
      });
      reactionsByTarget.set(targetId, list);
    }

    // Clear unread count when opening chat
    await prisma.whatsAppChat
      .updateMany({
        where: { accountId: req.params.id, jid: chatJid, unreadCount: { gt: 0 } },
        data: { unreadCount: 0 },
      })
      .catch(() => { });

    res.json({
      messages: messages.reverse().map((m) => ({
        ...m,
        timestamp: m.timestamp.toISOString(),
        reactions: reactionsByTarget.get(m.messageId) ?? [],
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/send', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!account) throw new AppError(404, 'WhatsApp account not found');
    if (account.status !== 'connected') {
      throw new AppError(409, 'WhatsApp account is not connected');
    }

    const parsed = sendWhatsAppMessageSchema.parse(req.body);
    const result = await callWorker(`/internal/accounts/${account.id}/send`, 'POST', {
      ...parsed,
      sessionDirName: account.sessionDirName,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/react', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!account) throw new AppError(404, 'WhatsApp account not found');
    if (account.status !== 'connected') {
      throw new AppError(409, 'WhatsApp account is not connected');
    }

    const { chatJid, targetMessageId, targetFromMe, emoji } = req.body as {
      chatJid: string;
      targetMessageId: string;
      targetFromMe?: boolean;
      emoji: string;
    };
    if (!chatJid || !targetMessageId) {
      throw new AppError(400, 'chatJid and targetMessageId are required');
    }

    const result = await callWorker(`/internal/accounts/${account.id}/react`, 'POST', {
      chatJid,
      targetMessageId,
      targetFromMe: Boolean(targetFromMe),
      emoji: emoji ?? '',
      sessionDirName: account.sessionDirName,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/send-media', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!account) throw new AppError(404, 'WhatsApp account not found');
    if (account.status !== 'connected') {
      throw new AppError(409, 'WhatsApp account is not connected');
    }

    const { chatJid, base64, mimeType, fileName, caption } = req.body as {
      chatJid: string;
      base64: string;
      mimeType: string;
      fileName?: string;
      caption?: string;
    };
    if (!chatJid || !base64 || !mimeType) {
      throw new AppError(400, 'chatJid, base64, and mimeType are required');
    }

    const result = await callWorker(`/internal/accounts/${account.id}/send-media`, 'POST', {
      chatJid,
      base64,
      mimeType,
      fileName,
      caption,
      sessionDirName: account.sessionDirName,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/chats/new', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.whatsAppAccount.findUnique({ where: { id: req.params.id } });
    if (!account) throw new AppError(404, 'WhatsApp account not found');

    const rawPhone = String(req.body?.phone || '').replace(/\D/g, '');
    const customName = String(req.body?.name || '').trim();
    if (rawPhone.length < 7 || rawPhone.length > 16) {
      throw new AppError(400, 'Enter a valid phone number with country code (digits only)');
    }

    const jid = `${rawPhone}@s.whatsapp.net`;
    const chat = await prisma.whatsAppChat.upsert({
      where: { accountId_jid: { accountId: account.id, jid } },
      update: customName ? { name: customName } : {},
      create: {
        accountId: account.id,
        jid,
        name: customName || `+${rawPhone}`,
        isGroup: false,
      },
    });

    res.json({
      chat: {
        ...chat,
        lastMessageAt: chat.lastMessageAt?.toISOString() ?? null,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/chats/:chatJid/read', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const chatJid = decodeURIComponent(req.params.chatJid);
    await prisma.whatsAppChat.updateMany({
      where: { accountId: req.params.id, jid: chatJid },
      data: { unreadCount: 0 },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// Worker-to-API internal bridge routes
// ==========================================

router.get('/internal/accounts', requireWorkerSecret, async (_req, res, next) => {
  try {
    const accounts = await prisma.whatsAppAccount.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        sessionDirName: true,
        status: true,
        autoReconnect: true,
      },
    });
    res.json({ accounts });
  } catch (err) {
    next(err);
  }
});

router.post('/internal/events/status', requireWorkerSecret, async (req, res, next) => {
  try {
    const { accountId, status, phoneNumber, qrCodeDataUrl, qrExpiresAt, lastError } = req.body;

    const updated = await prisma.whatsAppAccount.update({
      where: { id: accountId },
      data: {
        status,
        ...(phoneNumber !== undefined ? { phoneNumber } : {}),
        ...(qrCodeDataUrl !== undefined ? { qrCodeDataUrl } : {}),
        ...(qrExpiresAt !== undefined ? { qrExpiresAt: qrExpiresAt ? new Date(qrExpiresAt) : null } : {}),
        ...(lastError !== undefined ? { lastError } : {}),
        ...(status === 'connected'
          ? { lastConnectedAt: new Date(), qrCodeDataUrl: null, qrExpiresAt: null, lastError: null }
          : {}),
      },
    });

    if (qrCodeDataUrl) {
      wsHub.broadcast('whatsapp:qr', {
        accountId,
        qrCodeDataUrl,
        qrExpiresAt,
      });
    }

    wsHub.broadcast('whatsapp:status', {
      accountId,
      status: updated.status,
      phoneNumber: updated.phoneNumber,
      lastError: updated.lastError,
      lastConnectedAt: updated.lastConnectedAt?.toISOString() ?? null,
    });

    if (status === 'connected' || status === 'expired' || status === 'error') {
      await recordActivity({
        category: 'whatsapp',
        severity: status === 'connected' ? 'success' : status === 'expired' ? 'warning' : 'error',
        action: `whatsapp_${status}`,
        message: `WhatsApp "${updated.name}" is ${status}${lastError ? `: ${lastError}` : ''}`,
        metadata: { accountId },
        notify:
          status !== 'connected'
            ? { title: `WhatsApp ${status === 'expired' ? 'Session Expired' : 'Error'}` }
            : undefined,
      });
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/internal/events/chats', requireWorkerSecret, async (req, res, next) => {
  try {
    const { accountId, chats } = req.body as {
      accountId: string;
      chats: Array<{
        jid: string;
        name: string;
        isGroup: boolean;
        unreadCount?: number;
        lastMessageText?: string | null;
        lastMessageAt?: string | null;
        avatarUrl?: string | null;
        participantCount?: number;
      }>;
    };

    for (const chat of chats) {
      const existing = await prisma.whatsAppChat.findUnique({
        where: { accountId_jid: { accountId, jid: chat.jid } },
        select: { name: true },
      });
      const incomingIsNumericOnly = /^\+?\d+$/.test(chat.name);
      const existingIsNamed = existing && !/^\+?\d+$/.test(existing.name);
      const resolvedName = existingIsNamed && incomingIsNumericOnly ? existing.name : chat.name;

      await prisma.whatsAppChat.upsert({
        where: { accountId_jid: { accountId, jid: chat.jid } },
        update: {
          name: resolvedName,
          isGroup: chat.isGroup,
          ...(chat.unreadCount !== undefined ? { unreadCount: chat.unreadCount } : {}),
          ...(chat.lastMessageText !== undefined ? { lastMessageText: chat.lastMessageText } : {}),
          ...(chat.lastMessageAt ? { lastMessageAt: new Date(chat.lastMessageAt) } : {}),
          ...(chat.avatarUrl !== undefined ? { avatarUrl: chat.avatarUrl } : {}),
          ...(chat.participantCount !== undefined ? { participantCount: chat.participantCount } : {}),
        },
        create: {
          accountId,
          jid: chat.jid,
          name: resolvedName,
          isGroup: chat.isGroup,
          unreadCount: chat.unreadCount ?? 0,
          lastMessageText: chat.lastMessageText ?? null,
          lastMessageAt: chat.lastMessageAt ? new Date(chat.lastMessageAt) : null,
          avatarUrl: chat.avatarUrl ?? null,
          participantCount: chat.participantCount ?? null,
        },
      });
    }

    wsHub.broadcast('whatsapp:chats_updated', { accountId });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/internal/events/contacts', requireWorkerSecret, async (req, res, next) => {
  try {
    const { accountId, contacts } = req.body as {
      accountId: string;
      contacts: Array<{ jid: string; lid?: string | null; name: string }>;
    };

    for (const contact of contacts) {
      if (!contact.name || /^\+?\d+$/.test(contact.name)) continue;
      const targets = [contact.jid, ...(contact.lid ? [contact.lid] : [])];
      await prisma.whatsAppChat.updateMany({
        where: { accountId, jid: { in: targets } },
        data: { name: contact.name },
      });
    }

    wsHub.broadcast('whatsapp:chats_updated', { accountId });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/internal/events/message', requireWorkerSecret, async (req, res, next) => {
  try {
    const m = req.body;

    if (m.type === 'reaction' && m.mediaFileName) {
      const targetMessageId = String(m.mediaFileName);
      const senderKey = m.senderJid || (m.fromMe ? 'me' : m.chatJid);
      const reactionId = `reaction:${targetMessageId}:${senderKey}`;

      if (!m.body) {
        await prisma.whatsAppMessage.deleteMany({
          where: { accountId: m.accountId, messageId: reactionId },
        });
      } else {
        await prisma.whatsAppMessage.upsert({
          where: { accountId_messageId: { accountId: m.accountId, messageId: reactionId } },
          update: {
            body: String(m.body),
            timestamp: new Date(m.timestamp),
          },
          create: {
            accountId: m.accountId,
            chatJid: m.chatJid,
            messageId: reactionId,
            fromMe: Boolean(m.fromMe),
            senderName: m.senderName ?? null,
            senderJid: m.senderJid ?? null,
            type: 'reaction',
            body: String(m.body),
            mediaFileName: targetMessageId,
            timestamp: new Date(m.timestamp),
            status: 'read',
          },
        });
      }

      wsHub.broadcast('whatsapp:message', {
        accountId: m.accountId,
        chatJid: m.chatJid,
        type: 'reaction',
      });
      res.json({ ok: true });
      return;
    }

    const saved = await prisma.whatsAppMessage.upsert({
      where: {
        accountId_messageId: { accountId: m.accountId, messageId: m.messageId },
      },
      update: {
        status: m.status ?? 'sent',
        ...(m.mediaUrl ? { mediaUrl: m.mediaUrl } : {}),
      },
      create: {
        accountId: m.accountId,
        chatJid: m.chatJid,
        messageId: m.messageId,
        fromMe: Boolean(m.fromMe),
        senderName: m.senderName ?? null,
        senderJid: m.senderJid ?? null,
        type: m.type ?? 'text',
        body: m.body ?? null,
        mediaMimeType: m.mediaMimeType ?? null,
        mediaFileName: m.mediaFileName ?? null,
        mediaSizeBytes: m.mediaSizeBytes ?? null,
        mediaUrl: m.mediaUrl ?? null,
        timestamp: new Date(m.timestamp),
        status: m.status ?? 'sent',
      },
    });

    await prisma.whatsAppChat.upsert({
      where: { accountId_jid: { accountId: m.accountId, jid: m.chatJid } },
      update: {
        lastMessageText: m.body || `[${m.type}]`,
        lastMessageAt: new Date(m.timestamp),
        ...(m.fromMe ? {} : { unreadCount: { increment: 1 } }),
      },
      create: {
        accountId: m.accountId,
        jid: m.chatJid,
        name: m.chatName || m.senderName || m.chatJid.split('@')[0],
        isGroup: m.chatJid.endsWith('@g.us'),
        lastMessageText: m.body || `[${m.type}]`,
        lastMessageAt: new Date(m.timestamp),
        unreadCount: m.fromMe ? 0 : 1,
      },
    });

    wsHub.broadcast('whatsapp:message', {
      ...saved,
      timestamp: saved.timestamp.toISOString(),
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const STATUS_RANK: Record<string, number> = {
  pending: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

router.post('/internal/events/message-status', requireWorkerSecret, async (req, res, next) => {
  try {
    const { accountId, updates } = req.body as {
      accountId: string;
      updates: Array<{ messageId: string; status: 'sent' | 'delivered' | 'read' }>;
    };

    for (const u of updates) {
      const existing = await prisma.whatsAppMessage.findUnique({
        where: { accountId_messageId: { accountId, messageId: u.messageId } },
        select: { id: true, status: true },
      });
      if (!existing) continue;
      if ((STATUS_RANK[u.status] ?? 0) <= (STATUS_RANK[existing.status] ?? 0)) continue;

      await prisma.whatsAppMessage.update({
        where: { id: existing.id },
        data: { status: u.status },
      });
    }

    wsHub.broadcast('whatsapp:message', { accountId });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;

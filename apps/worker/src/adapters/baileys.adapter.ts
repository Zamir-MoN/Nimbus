import path from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import type { WhatsAppConnectionStatus, WhatsAppMessageType } from '@nimbus/shared';
import { useEncryptedAuthState } from '../storage/encrypted-auth-state.js';
import type {
  ProviderChatPayload,
  ProviderEventCallbacks,
  ProviderMessagePayload,
  WhatsAppProviderAdapter,
} from './provider.js';

const silentLogger = pino({ level: 'silent' });

function extractMessageContent(msg: WAMessage): {
  type: WhatsAppMessageType;
  body: string | null;
  mediaMimeType: string | null;
  mediaFileName: string | null;
  mediaSizeBytes: number | null;
} {
  const m = msg.message;
  if (!m) {
    return { type: 'system', body: null, mediaMimeType: null, mediaFileName: null, mediaSizeBytes: null };
  }

  if (m.conversation) {
    return { type: 'text', body: m.conversation, mediaMimeType: null, mediaFileName: null, mediaSizeBytes: null };
  }
  if (m.extendedTextMessage?.text) {
    return {
      type: 'text',
      body: m.extendedTextMessage.text,
      mediaMimeType: null,
      mediaFileName: null,
      mediaSizeBytes: null,
    };
  }
  if (m.imageMessage) {
    return {
      type: 'image',
      body: m.imageMessage.caption || '[Image]',
      mediaMimeType: m.imageMessage.mimetype || 'image/jpeg',
      mediaFileName: null,
      mediaSizeBytes: Number(m.imageMessage.fileLength || 0) || null,
    };
  }
  if (m.documentMessage) {
    return {
      type: 'document',
      body: m.documentMessage.caption || m.documentMessage.fileName || '[Document]',
      mediaMimeType: m.documentMessage.mimetype || 'application/octet-stream',
      mediaFileName: m.documentMessage.fileName || 'document',
      mediaSizeBytes: Number(m.documentMessage.fileLength || 0) || null,
    };
  }
  if (m.audioMessage) {
    return {
      type: 'audio',
      body: m.audioMessage.ptt ? '[Voice message]' : '[Audio]',
      mediaMimeType: m.audioMessage.mimetype || 'audio/ogg',
      mediaFileName: null,
      mediaSizeBytes: Number(m.audioMessage.fileLength || 0) || null,
    };
  }
  if (m.videoMessage) {
    return {
      type: 'video',
      body: m.videoMessage.caption || '[Video]',
      mediaMimeType: m.videoMessage.mimetype || 'video/mp4',
      mediaFileName: null,
      mediaSizeBytes: Number(m.videoMessage.fileLength || 0) || null,
    };
  }
  if (m.stickerMessage) {
    return {
      type: 'sticker',
      body: '[Sticker]',
      mediaMimeType: m.stickerMessage.mimetype || 'image/webp',
      mediaFileName: null,
      mediaSizeBytes: null,
    };
  }

  return { type: 'system', body: '[Unsupported message type]', mediaMimeType: null, mediaFileName: null, mediaSizeBytes: null };
}

/**
 * Baileys multi-device linked-device adapter.
 * Note: Uses the unofficial WhatsApp Web multi-device protocol; isolated behind
 * WhatsAppProviderAdapter so it can be swapped cleanly.
 */
export class BaileysProviderAdapter implements WhatsAppProviderAdapter {
  private socket: WASocket | null = null;
  private status: WhatsAppConnectionStatus = 'disconnected';
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private manualDisconnect = false;
  private clearSessionFn: (() => Promise<void>) | null = null;

  constructor(
    private readonly accountId: string,
    private readonly sessionBaseDir: string,
    private readonly sessionDirName: string,
    private readonly callbacks: ProviderEventCallbacks,
  ) {}

  getStatus(): WhatsAppConnectionStatus {
    return this.status;
  }

  private getSessionPath(): string {
    return path.join(this.sessionBaseDir, this.sessionDirName);
  }

  private async setStatus(
    status: WhatsAppConnectionStatus,
    extra?: {
      phoneNumber?: string | null;
      qrCodeDataUrl?: string | null;
      qrExpiresAt?: string | null;
      lastError?: string | null;
    },
  ) {
    this.status = status;
    await this.callbacks.onStatus({ status, ...extra }).catch(() => {});
  }

  async connect(): Promise<void> {
    this.manualDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    // Close existing socket if any before reconnecting
    if (this.socket) {
      try {
        this.socket.end(undefined);
      } catch {
        // ignore
      }
      this.socket = null;
    }

    await this.setStatus('connecting', { lastError: null });

    const { state, saveCreds, clearSession } = await useEncryptedAuthState(this.getSessionPath());
    this.clearSessionFn = clearSession;

    const { version } = await fetchLatestBaileysVersion().catch(() => ({
      version: [2, 3000, 1015901307] as [number, number, number],
    }));

    const sock = makeWASocket({
      version,
      logger: silentLogger,
      printQRInTerminal: false,
      browser: ['NIMBUS', 'Chrome', '128.0.0'],
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, silentLogger),
      },
      syncFullHistory: false,
      markOnlineOnConnect: false,
    });

    this.socket = sock;

    sock.ev.on('creds.update', async () => {
      await saveCreds().catch(() => {});
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          const qrCodeDataUrl = await QRCode.toDataURL(qr, {
            width: 280,
            margin: 2,
            color: { dark: '#0B0D12', light: '#F1F4F9' },
          });
          const qrExpiresAt = new Date(Date.now() + 45_000).toISOString();
          await this.setStatus('qr_ready', { qrCodeDataUrl, qrExpiresAt, lastError: null });
        } catch (err) {
          await this.setStatus('error', { lastError: `QR generation failed: ${String(err)}` });
        }
      }

      if (connection === 'open') {
        this.reconnectAttempt = 0;
        const jid = sock.user?.id || '';
        const phoneNumber = jid.split(':')[0] || jid.split('@')[0] || null;
        await this.setStatus('connected', {
          phoneNumber,
          qrCodeDataUrl: null,
          qrExpiresAt: null,
          lastError: null,
        });
      }

      if (connection === 'close') {
        if (this.manualDisconnect) {
          await this.setStatus('disconnected', { qrCodeDataUrl: null, qrExpiresAt: null });
          return;
        }

        const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (isLoggedOut) {
          await this.clearSessionFn?.();
          await this.setStatus('expired', {
            qrCodeDataUrl: null,
            qrExpiresAt: null,
            lastError: 'WhatsApp session logged out or expired. Please scan QR again.',
          });
          return;
        }

        // Exponential backoff reconnect
        this.reconnectAttempt += 1;
        const delayMs = Math.min(60_000, 3000 * Math.pow(2, Math.min(this.reconnectAttempt - 1, 4)));
        await this.setStatus('reconnecting', {
          lastError: `Connection closed (code ${statusCode ?? 'unknown'}). Reconnecting in ${Math.round(delayMs / 1000)}s...`,
        });

        this.reconnectTimer = setTimeout(() => {
          this.connect().catch(() => {});
        }, delayMs);
      }
    });

    sock.ev.on('messaging-history.set', async ({ chats }) => {
      if (!chats || chats.length === 0) return;
      const mapped: ProviderChatPayload[] = chats
        .filter((c) => c.id && c.id !== 'status@broadcast')
        .slice(0, 100)
        .map((c) => ({
          jid: c.id!,
          name: c.name || c.id!.split('@')[0],
          isGroup: c.id!.endsWith('@g.us'),
          unreadCount: c.unreadCount ?? 0,
          lastMessageAt: c.conversationTimestamp
            ? new Date(Number(c.conversationTimestamp) * 1000).toISOString()
            : null,
        }));
      if (mapped.length > 0) {
        await this.callbacks.onChats(mapped).catch(() => {});
      }
    });

    sock.ev.on('chats.upsert', async (chats) => {
      const mapped: ProviderChatPayload[] = chats
        .filter((c) => c.id && c.id !== 'status@broadcast')
        .map((c) => ({
          jid: c.id!,
          name: c.name || c.id!.split('@')[0],
          isGroup: c.id!.endsWith('@g.us'),
          unreadCount: c.unreadCount ?? 0,
        }));
      if (mapped.length > 0) {
        await this.callbacks.onChats(mapped).catch(() => {});
      }
    });

    sock.ev.on('messages.upsert', async ({ messages }) => {
      for (const msg of messages) {
        const chatJid = msg.key.remoteJid;
        if (!chatJid || chatJid === 'status@broadcast') continue;

        const content = extractMessageContent(msg);
        const tsSeconds = Number(msg.messageTimestamp || Math.floor(Date.now() / 1000));
        const payload: ProviderMessagePayload = {
          chatJid,
          chatName: msg.pushName || chatJid.split('@')[0],
          messageId: msg.key.id || `${Date.now()}`,
          fromMe: Boolean(msg.key.fromMe),
          senderName: msg.pushName ?? null,
          senderJid: msg.key.participant ?? chatJid,
          type: content.type,
          body: content.body,
          mediaMimeType: content.mediaMimeType,
          mediaFileName: content.mediaFileName,
          mediaSizeBytes: content.mediaSizeBytes,
          mediaUrl: null,
          timestamp: new Date(tsSeconds * 1000).toISOString(),
          status: msg.key.fromMe ? 'sent' : 'delivered',
        };
        await this.callbacks.onMessage(payload).catch(() => {});
      }
    });
  }

  async disconnect(): Promise<void> {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.end(undefined);
      } catch {
        // ignore
      }
      this.socket = null;
    }
    await this.setStatus('disconnected', { qrCodeDataUrl: null, qrExpiresAt: null });
  }

  async reconnect(): Promise<void> {
    this.reconnectAttempt = 0;
    await this.connect();
  }

  async destroySession(): Promise<void> {
    await this.disconnect();
    if (this.clearSessionFn) {
      await this.clearSessionFn();
    } else {
      const { clearSession } = await useEncryptedAuthState(this.getSessionPath());
      await clearSession();
    }
  }

  async sendTextMessage(chatJid: string, text: string): Promise<{ messageId: string }> {
    if (!this.socket || this.status !== 'connected') {
      throw new Error('WhatsApp account is not connected');
    }
    const sent = await this.socket.sendMessage(chatJid, { text });
    const messageId = sent?.key.id || `msg_${Date.now()}`;
    return { messageId };
  }
}

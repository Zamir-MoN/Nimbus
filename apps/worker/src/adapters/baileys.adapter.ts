import path from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  type proto,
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
const MAX_INLINE_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB

function unwrapMessage(m: proto.IMessage | null | undefined): proto.IMessage | null {
  if (!m) return null;
  if (m.ephemeralMessage?.message) return unwrapMessage(m.ephemeralMessage.message);
  if (m.viewOnceMessage?.message) return unwrapMessage(m.viewOnceMessage.message);
  if (m.viewOnceMessageV2?.message) return unwrapMessage(m.viewOnceMessageV2.message);
  if (m.viewOnceMessageV2Extension?.message) return unwrapMessage(m.viewOnceMessageV2Extension.message);
  if (m.documentWithCaptionMessage?.message) return unwrapMessage(m.documentWithCaptionMessage.message);
  if (m.editedMessage?.message) return unwrapMessage(m.editedMessage.message);
  return m;
}

function extractMessageContent(msg: WAMessage): {
  skip?: boolean;
  type: WhatsAppMessageType;
  body: string | null;
  mediaMimeType: string | null;
  mediaFileName: string | null;
  mediaSizeBytes: number | null;
  hasDownloadableMedia?: boolean;
} {
  const m = unwrapMessage(msg.message);
  if (!m) {
    return { skip: true, type: 'system', body: null, mediaMimeType: null, mediaFileName: null, mediaSizeBytes: null };
  }

  // Skip internal protocol sync & key distribution frames
  if (m.protocolMessage || m.senderKeyDistributionMessage) {
    return { skip: true, type: 'system', body: null, mediaMimeType: null, mediaFileName: null, mediaSizeBytes: null };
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
  if (m.reactionMessage) {
    return {
      type: 'reaction',
      body: m.reactionMessage.text ?? '',
      mediaMimeType: null,
      mediaFileName: m.reactionMessage.key?.id || null,
      mediaSizeBytes: null,
    };
  }
  if (m.imageMessage) {
    return {
      type: 'image',
      body: m.imageMessage.caption || null,
      mediaMimeType: m.imageMessage.mimetype || 'image/jpeg',
      mediaFileName: null,
      mediaSizeBytes: Number(m.imageMessage.fileLength || 0) || null,
      hasDownloadableMedia: true,
    };
  }
  if (m.documentMessage) {
    return {
      type: 'document',
      body: m.documentMessage.caption || m.documentMessage.fileName || 'Document',
      mediaMimeType: m.documentMessage.mimetype || 'application/octet-stream',
      mediaFileName: m.documentMessage.fileName || 'document',
      mediaSizeBytes: Number(m.documentMessage.fileLength || 0) || null,
      hasDownloadableMedia: true,
    };
  }
  if (m.audioMessage) {
    return {
      type: 'audio',
      body: m.audioMessage.ptt ? 'Voice message' : 'Audio',
      mediaMimeType: m.audioMessage.mimetype || 'audio/ogg; codecs=opus',
      mediaFileName: null,
      mediaSizeBytes: Number(m.audioMessage.fileLength || 0) || null,
      hasDownloadableMedia: true,
    };
  }
  if (m.videoMessage) {
    return {
      type: 'video',
      body: m.videoMessage.caption || null,
      mediaMimeType: m.videoMessage.mimetype || 'video/mp4',
      mediaFileName: null,
      mediaSizeBytes: Number(m.videoMessage.fileLength || 0) || null,
      hasDownloadableMedia: true,
    };
  }
  if (m.stickerMessage) {
    return {
      type: 'sticker',
      body: null,
      mediaMimeType: m.stickerMessage.mimetype || 'image/webp',
      mediaFileName: null,
      mediaSizeBytes: Number(m.stickerMessage.fileLength || 0) || null,
      hasDownloadableMedia: true,
    };
  }
  if (m.contactMessage) {
    return {
      type: 'text',
      body: `Contact: ${m.contactMessage.displayName || 'Shared contact'}`,
      mediaMimeType: null,
      mediaFileName: null,
      mediaSizeBytes: null,
    };
  }
  if (m.locationMessage) {
    return {
      type: 'text',
      body: `Location: ${m.locationMessage.degreesLatitude}, ${m.locationMessage.degreesLongitude}`,
      mediaMimeType: null,
      mediaFileName: null,
      mediaSizeBytes: null,
    };
  }
  if (m.pollCreationMessage) {
    return {
      type: 'text',
      body: `Poll: ${m.pollCreationMessage.name || 'Poll'}`,
      mediaMimeType: null,
      mediaFileName: null,
      mediaSizeBytes: null,
    };
  }

  return { skip: true, type: 'system', body: null, mediaMimeType: null, mediaFileName: null, mediaSizeBytes: null };
}

function mapWaStatus(status: number | null | undefined, fromMe: boolean): 'sent' | 'delivered' | 'read' {
  if (!fromMe) return 'delivered';
  if (status === 4 || status === 5) return 'read';
  if (status === 3) return 'delivered';
  return 'sent';
}

export class BaileysProviderAdapter implements WhatsAppProviderAdapter {
  private socket: WASocket | null = null;
  private status: WhatsAppConnectionStatus = 'disconnected';
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private manualDisconnect = false;
  private isConnecting = false;
  private contactNames = new Map<string, string>();
  private clearSessionFn: (() => Promise<void>) | null = null;

  constructor(
    private readonly accountId: string,
    private readonly sessionBaseDir: string,
    private readonly sessionDirName: string,
    private readonly callbacks: ProviderEventCallbacks,
  ) { }

  getStatus(): WhatsAppConnectionStatus {
    return this.status;
  }

  private getSessionPath(): string {
    return path.join(this.sessionBaseDir, this.sessionDirName);
  }

  private async resolveInlineMediaUrl(
    msg: WAMessage,
    content: ReturnType<typeof extractMessageContent>,
  ): Promise<string | null> {
    if (
      !content.hasDownloadableMedia ||
      !content.mediaMimeType ||
      (content.mediaSizeBytes && content.mediaSizeBytes > MAX_INLINE_MEDIA_BYTES)
    ) {
      return null;
    }
    try {
      const buf = (await downloadMediaMessage(msg, 'buffer', {})) as Buffer;
      if (buf && buf.length <= MAX_INLINE_MEDIA_BYTES) {
        return `data:${content.mediaMimeType};base64,${buf.toString('base64')}`;
      }
    } catch {
      // Non-fatal: keep metadata even if media download fails
    }
    return null;
  }

  private async resolveChatMeta(
    sock: WASocket,
    jid: string,
    explicitName?: string | null,
  ): Promise<{ name: string; avatarUrl: string | null }> {
    let name = explicitName || this.contactNames.get(jid) || null;
    let pnJid: string | null = null;

    if (jid.endsWith('@lid')) {
      try {
        const mapped = await sock.signalRepository?.lidMapping?.getPNForLID(jid);
        if (mapped) {
          pnJid = mapped.replace(/:\d+@/, '@');
          if (!name) {
            name = this.contactNames.get(pnJid) || null;
          }
        }
      } catch {
        // ignore
      }
    }

    if (!name) {
      if (pnJid) {
        name = `+${pnJid.split('@')[0]}`;
      } else if (jid.endsWith('@s.whatsapp.net')) {
        name = `+${jid.split('@')[0].split(':')[0]}`;
      } else {
        name = jid.split('@')[0];
      }
    }

    const avatarUrl =
      (await sock.profilePictureUrl(pnJid || jid, 'image').catch(() => null)) || null;

    return { name, avatarUrl };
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
    console.log(`[Worker:${this.accountId}] Status -> ${status}${extra?.lastError ? ` (${extra.lastError})` : ''}`);
    await this.callbacks.onStatus({ status, ...extra }).catch(() => { });
  }

  async connect(): Promise<void> {
    if (this.isConnecting) return;
    this.isConnecting = true;
    this.manualDisconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const oldSocket = this.socket;
    this.socket = null;
    if (oldSocket) {
      try {
        oldSocket.ev.removeAllListeners('connection.update');
        oldSocket.ev.removeAllListeners('creds.update');
        oldSocket.ev.removeAllListeners('messages.upsert');
        oldSocket.ev.removeAllListeners('messages.update');
        oldSocket.ev.removeAllListeners('message-receipt.update');
        oldSocket.ev.removeAllListeners('chats.upsert');
        oldSocket.ev.removeAllListeners('chats.update');
        oldSocket.ev.removeAllListeners('contacts.upsert');
        oldSocket.ev.removeAllListeners('contacts.update');
        oldSocket.ev.removeAllListeners('messaging-history.set');
        oldSocket.end(undefined);
      } catch {
        // ignore
      }
    }

    try {
      await this.setStatus('connecting', { lastError: null });

      const { state, saveCreds, clearSession } = await useEncryptedAuthState(this.getSessionPath());
      this.clearSessionFn = clearSession;

      const { version } = await Promise.race([
        fetchLatestBaileysVersion(),
        new Promise<{ version: [number, number, number] }>((resolve) =>
          setTimeout(() => resolve({ version: [2, 3000, 1027934701] }), 4000),
        ),
      ]).catch(() => ({
        version: [2, 3000, 1027934701] as [number, number, number],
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
        syncFullHistory: true,
        shouldSyncHistoryMessage: () => true,
        markOnlineOnConnect: false,
      });

      this.socket = sock;

      sock.ev.on('creds.update', async () => {
        if (this.socket !== sock) return;
        await saveCreds().catch(() => { });
      });

      sock.ev.on('connection.update', async (update) => {
        if (this.socket !== sock) return;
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

          // Sync all participating group names, avatars & participant counts
          sock
            .groupFetchAllParticipating()
            .then(async (groups) => {
              const groupChats: ProviderChatPayload[] = await Promise.all(
                Object.values(groups).map(async (g) => ({
                  jid: g.id,
                  name: g.subject,
                  isGroup: true,
                  participantCount: g.participants?.length,
                  avatarUrl: (await sock.profilePictureUrl(g.id, 'image').catch(() => null)) || null,
                })),
              );
              if (groupChats.length > 0) {
                await this.callbacks.onChats(groupChats).catch(() => { });
              }
            })
            .catch(() => { });
        }

        if (connection === 'close') {
          if (this.manualDisconnect) {
            await this.setStatus('disconnected', { qrCodeDataUrl: null, qrExpiresAt: null });
            return;
          }

          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } })?.output?.statusCode;
          const isLoggedOut = statusCode === DisconnectReason.loggedOut;
          const isReplaced = statusCode === DisconnectReason.connectionReplaced;

          if (isLoggedOut) {
            await this.clearSessionFn?.();
            await this.setStatus('expired', {
              qrCodeDataUrl: null,
              qrExpiresAt: null,
              lastError: 'WhatsApp session logged out or expired. Please scan QR again.',
            });
            return;
          }

          if (isReplaced) {
            await this.setStatus('disconnected', {
              qrCodeDataUrl: null,
              qrExpiresAt: null,
              lastError: 'Connection replaced by another session. Click Reconnect to take over.',
            });
            return;
          }

          if (this.reconnectAttempt >= 5) {
            await this.setStatus('error', {
              qrCodeDataUrl: null,
              qrExpiresAt: null,
              lastError: `Failed to reconnect after 5 attempts (last code ${statusCode ?? 'unknown'}). Click Reconnect or Pair QR.`,
            });
            return;
          }

          this.reconnectAttempt += 1;
          const delayMs = Math.min(30_000, 3000 * Math.pow(2, this.reconnectAttempt - 1));
          await this.setStatus('reconnecting', {
            lastError: `Connection closed (code ${statusCode ?? 'unknown'}). Reconnecting in ${Math.round(delayMs / 1000)}s (attempt ${this.reconnectAttempt}/5)...`,
          });

          this.reconnectTimer = setTimeout(() => {
            if (this.socket === sock && !this.manualDisconnect) {
              this.connect().catch(() => { });
            }
          }, delayMs);
        }
      });

      const ingestContacts = async (
        contacts: Array<{
          id?: string;
          lid?: string;
          phoneNumber?: string;
          name?: string;
          notify?: string;
          verifiedName?: string;
        }>,
      ) => {
        const updates: Array<{ jid: string; lid?: string | null; name: string }> = [];
        for (const c of contacts) {
          const displayName = c.name || c.notify || c.verifiedName;
          const jid = c.phoneNumber || c.id;
          if (!jid) continue;

          let resolvedName = displayName;
          if (!resolvedName && c.phoneNumber) {
            resolvedName = `+${c.phoneNumber.split('@')[0].split(':')[0]}`;
          }
          if (!resolvedName) continue;

          this.contactNames.set(jid, resolvedName);
          if (c.id) this.contactNames.set(c.id, resolvedName);
          if (c.lid) this.contactNames.set(c.lid, resolvedName);
          updates.push({ jid, lid: c.lid ?? (c.id?.endsWith('@lid') ? c.id : null), name: resolvedName });
        }
        if (updates.length > 0) {
          await this.callbacks.onContacts(updates).catch(() => { });
        }
      };

      sock.ev.on('contacts.upsert', async (contacts) => {
        if (this.socket !== sock) return;
        await ingestContacts(contacts);
      });

      sock.ev.on('contacts.update', async (contacts) => {
        if (this.socket !== sock) return;
        await ingestContacts(contacts);
      });

      sock.ev.on('messaging-history.set', async ({ chats, contacts, messages }) => {
        if (this.socket !== sock) return;
        if (contacts && contacts.length > 0) {
          await ingestContacts(contacts);
        }
        if (chats && chats.length > 0) {
          const filteredChats = chats
            .filter((c) => c.id && c.id !== 'status@broadcast')
            .slice(0, 80);

          const mapped: ProviderChatPayload[] = await Promise.all(
            filteredChats.map(async (c) => {
              const meta = await this.resolveChatMeta(sock, c.id!, c.name);
              return {
                jid: c.id!,
                name: meta.name,
                isGroup: c.id!.endsWith('@g.us'),
                unreadCount: c.unreadCount ?? 0,
                avatarUrl: meta.avatarUrl,
                lastMessageAt: c.conversationTimestamp
                  ? new Date(Number(c.conversationTimestamp) * 1000).toISOString()
                  : null,
              };
            }),
          );
          if (mapped.length > 0) {
            await this.callbacks.onChats(mapped).catch(() => { });
          }
        }
        if (messages && messages.length > 0) {
          for (const msg of messages.slice(-150)) {
            const chatJid = msg.key.remoteJid;
            if (!chatJid || chatJid === 'status@broadcast') continue;
            const content = extractMessageContent(msg);
            if (content.skip) continue;
            const mediaUrl = await this.resolveInlineMediaUrl(msg, content);
            const tsSeconds = Number(msg.messageTimestamp || Math.floor(Date.now() / 1000));
            await this.callbacks
              .onMessage({
                chatJid,
                chatName: this.contactNames.get(chatJid) || msg.pushName || chatJid.split('@')[0],
                messageId: msg.key.id || `${Date.now()}`,
                fromMe: Boolean(msg.key.fromMe),
                senderName: msg.pushName ?? this.contactNames.get(msg.key.participant ?? chatJid) ?? null,
                senderJid: msg.key.participant ?? chatJid,
                type: content.type,
                body: content.body,
                mediaMimeType: content.mediaMimeType,
                mediaFileName: content.mediaFileName,
                mediaSizeBytes: content.mediaSizeBytes,
                mediaUrl,
                timestamp: new Date(tsSeconds * 1000).toISOString(),
                status: mapWaStatus(msg.status, Boolean(msg.key.fromMe)),
              })
              .catch(() => { });
          }
        }
      });

      sock.ev.on('chats.upsert', async (chats) => {
        if (this.socket !== sock) return;
        const filtered = chats.filter((c) => c.id && c.id !== 'status@broadcast');
        const mapped: ProviderChatPayload[] = await Promise.all(
          filtered.map(async (c) => {
            const meta = await this.resolveChatMeta(sock, c.id!, c.name);
            return {
              jid: c.id!,
              name: meta.name,
              isGroup: c.id!.endsWith('@g.us'),
              unreadCount: c.unreadCount ?? 0,
              avatarUrl: meta.avatarUrl,
            };
          }),
        );
        if (mapped.length > 0) {
          await this.callbacks.onChats(mapped).catch(() => { });
        }
      });

      sock.ev.on('chats.update', async (updates) => {
        if (this.socket !== sock) return;
        const mapped: ProviderChatPayload[] = updates
          .filter((c) => c.id && c.id !== 'status@broadcast' && (c.name || this.contactNames.get(c.id)))
          .map((c) => ({
            jid: c.id!,
            name: c.name || this.contactNames.get(c.id!) || c.id!.split('@')[0],
            isGroup: c.id!.endsWith('@g.us'),
            ...(c.unreadCount !== undefined && c.unreadCount !== null ? { unreadCount: c.unreadCount } : {}),
          }));
        if (mapped.length > 0) {
          await this.callbacks.onChats(mapped).catch(() => { });
        }
      });

      sock.ev.on('messages.upsert', async ({ messages }) => {
        if (this.socket !== sock) return;
        for (const msg of messages) {
          const chatJid = msg.key.remoteJid;
          if (!chatJid || chatJid === 'status@broadcast') continue;

          const content = extractMessageContent(msg);
          if (content.skip) continue;

          const mediaUrl = await this.resolveInlineMediaUrl(msg, content);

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
            mediaUrl,
            timestamp: new Date(tsSeconds * 1000).toISOString(),
            status: mapWaStatus(msg.status, Boolean(msg.key.fromMe)),
          };
          await this.callbacks.onMessage(payload).catch(() => { });
        }
      });

      sock.ev.on('messages.update', async (updates) => {
        if (this.socket !== sock) return;
        const statusUpdates: Array<{ messageId: string; status: 'sent' | 'delivered' | 'read' }> = [];
        for (const u of updates) {
          if (!u.key?.id || u.update?.status === undefined || u.update?.status === null) continue;
          statusUpdates.push({
            messageId: u.key.id,
            status: mapWaStatus(u.update.status, true),
          });
        }
        if (statusUpdates.length > 0) {
          await this.callbacks.onMessageStatus(statusUpdates).catch(() => { });
        }
      });

      sock.ev.on('message-receipt.update', async (receipts) => {
        if (this.socket !== sock) return;
        const statusUpdates: Array<{ messageId: string; status: 'sent' | 'delivered' | 'read' }> = [];
        for (const r of receipts) {
          if (!r.key?.id) continue;
          if (r.receipt.readTimestamp || r.receipt.playedTimestamp) {
            statusUpdates.push({ messageId: r.key.id, status: 'read' });
          } else if (r.receipt.receiptTimestamp) {
            statusUpdates.push({ messageId: r.key.id, status: 'delivered' });
          }
        }
        if (statusUpdates.length > 0) {
          await this.callbacks.onMessageStatus(statusUpdates).catch(() => { });
        }
      });
    } finally {
      this.isConnecting = false;
    }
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

  private async resolveRecipientJid(chatJid: string): Promise<string> {
    if (!this.socket) throw new Error('WhatsApp socket not initialized');
    if (chatJid.endsWith('@s.whatsapp.net')) {
      const results = await this.socket.onWhatsApp(chatJid).catch(() => []);
      const match = results?.[0];
      if (!match?.exists) {
        throw new Error(`Number +${chatJid.split('@')[0]} is not registered on WhatsApp`);
      }
      return match.jid;
    }
    return chatJid;
  }

  async sendTextMessage(chatJid: string, text: string): Promise<{ messageId: string }> {
    if (!this.socket || this.status !== 'connected') {
      throw new Error('WhatsApp account is not connected');
    }
    try {
      const targetJid = await this.resolveRecipientJid(chatJid);
      const sent = await this.socket.sendMessage(targetJid, { text });
      const messageId = sent?.key.id || `msg_${Date.now()}`;
      await this.callbacks
        .onMessage({
          chatJid,
          messageId,
          fromMe: true,
          type: 'text',
          body: text,
          timestamp: new Date().toISOString(),
          status: 'sent',
        })
        .catch(() => { });
      return { messageId };
    } catch (err) {
      console.error('[Baileys] sendTextMessage failed:', err);
      throw err;
    }
  }

  async sendReaction(chatJid: string, targetMessageId: string, targetFromMe: boolean, emoji: string) {
    if (!this.socket || this.status !== 'connected') {
      throw new Error('WhatsApp account is not connected');
    }
    const targetJid = await this.resolveRecipientJid(chatJid);
    await this.socket.sendMessage(targetJid, {
      react: {
        text: emoji,
        key: {
          remoteJid: targetJid,
          fromMe: targetFromMe,
          id: targetMessageId,
        },
      },
    });
    const ts = new Date().toISOString();
    await this.callbacks.onMessage({
      chatJid,
      messageId: `reaction:${targetMessageId}:me`,
      fromMe: true,
      senderJid: 'me',
      type: 'reaction',
      body: emoji,
      mediaFileName: targetMessageId,
      timestamp: ts,
      status: 'sent',
    });
    return { ok: true };
  }

  async sendMediaMessage(params: {
    chatJid: string;
    buffer: Buffer;
    mimeType: string;
    fileName?: string;
    caption?: string;
  }): Promise<{ messageId: string }> {
    if (!this.socket || this.status !== 'connected') {
      throw new Error('WhatsApp account is not connected');
    }

    const { chatJid, buffer, mimeType, fileName, caption } = params;
    try {
      const targetJid = await this.resolveRecipientJid(chatJid);
      let content: Parameters<WASocket['sendMessage']>[1];
      let msgType: WhatsAppMessageType = 'document';

      if (mimeType.startsWith('image/')) {
        msgType = 'image';
        content = { image: buffer, mimetype: mimeType, caption: caption || undefined };
      } else if (mimeType.startsWith('audio/')) {
        msgType = 'audio';
        content = { audio: buffer, mimetype: mimeType, ptt: false };
      } else if (mimeType.startsWith('video/')) {
        msgType = 'video';
        content = { video: buffer, mimetype: mimeType, caption: caption || undefined };
      } else {
        content = {
          document: buffer,
          mimetype: mimeType,
          fileName: fileName || 'file',
          caption: caption || undefined,
        };
      }

      const sent = await this.socket.sendMessage(targetJid, content);
      const messageId = sent?.key.id || `msg_${Date.now()}`;
      await this.callbacks
        .onMessage({
          chatJid,
          messageId,
          fromMe: true,
          type: msgType,
          body: caption || fileName || null,
          mediaMimeType: mimeType,
          mediaFileName: fileName ?? null,
          mediaSizeBytes: buffer.length,
          mediaUrl: buffer.length <= MAX_INLINE_MEDIA_BYTES ? `data:${mimeType};base64,${buffer.toString('base64')}` : null,
          timestamp: new Date().toISOString(),
          status: 'sent',
        })
        .catch(() => { });
      return { messageId };
    } catch (err) {
      console.error('[Baileys] sendMediaMessage failed:', err);
      throw err;
    }
  }
}

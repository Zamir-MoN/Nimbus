import fsSync from 'node:fs';
import path from 'node:path';
import { workerEnv } from './config/env.js';
import { BaileysProviderAdapter } from './adapters/baileys.adapter.js';
import type { WhatsAppProviderAdapter } from './adapters/provider.js';

async function postToApi(path: string, body: unknown) {
  await fetch(`${workerEnv.API_URL}/api/whatsapp${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-worker-secret': workerEnv.WORKER_SHARED_SECRET,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}

export class AccountConnectionManager {
  private adapters = new Map<string, WhatsAppProviderAdapter>();

  private createAdapter(accountId: string, sessionDirName: string): WhatsAppProviderAdapter {
    return new BaileysProviderAdapter(accountId, workerEnv.WHATSAPP_SESSION_DIR, sessionDirName, {
      onStatus: async (event) => {
        await postToApi('/internal/events/status', { accountId, ...event });
      },
      onChats: async (chats) => {
        await postToApi('/internal/events/chats', { accountId, chats });
      },
      onContacts: async (contacts) => {
        await postToApi('/internal/events/contacts', { accountId, contacts });
      },
      onMessage: async (message) => {
        await postToApi('/internal/events/message', { accountId, ...message });
      },
      onMessageStatus: async (updates) => {
        await postToApi('/internal/events/message-status', { accountId, updates });
      },
    });
  }

  async connectAccount(accountId: string, sessionDirName: string) {
    let adapter = this.adapters.get(accountId);
    if (!adapter) {
      adapter = this.createAdapter(accountId, sessionDirName);
      this.adapters.set(accountId, adapter);
    }
    await adapter.connect();
  }

  async disconnectAccount(accountId: string) {
    const adapter = this.adapters.get(accountId);
    if (adapter) {
      await adapter.disconnect();
    }
  }

  async reconnectAccount(accountId: string, sessionDirName: string) {
    let adapter = this.adapters.get(accountId);
    if (!adapter) {
      adapter = this.createAdapter(accountId, sessionDirName);
      this.adapters.set(accountId, adapter);
    }
    await adapter.reconnect();
  }

  async removeAccount(accountId: string, sessionDirName: string) {
    let adapter = this.adapters.get(accountId);
    if (!adapter) {
      adapter = this.createAdapter(accountId, sessionDirName);
    }
    await adapter.destroySession();
    this.adapters.delete(accountId);
  }

  async sendMessage(accountId: string, chatJid: string, text: string) {
    const adapter = this.adapters.get(accountId);
    if (!adapter) {
      throw new Error('Account worker instance is not active');
    }
    return adapter.sendTextMessage(chatJid, text);
  }

  async sendReaction(
    accountId: string,
    params: { chatJid: string; targetMessageId: string; targetFromMe: boolean; emoji: string },
  ) {
    const adapter = this.adapters.get(accountId);
    if (!adapter) {
      throw new Error('Account worker instance is not active');
    }
    return adapter.sendReaction(params.chatJid, params.targetMessageId, params.targetFromMe, params.emoji);
  }

  async sendMediaMessage(
    accountId: string,
    params: { chatJid: string; base64: string; mimeType: string; fileName?: string; caption?: string },
  ) {
    const adapter = this.adapters.get(accountId);
    if (!adapter) {
      throw new Error('Account worker instance is not active');
    }
    const buffer = Buffer.from(params.base64, 'base64');
    return adapter.sendMediaMessage({
      chatJid: params.chatJid,
      buffer,
      mimeType: params.mimeType,
      fileName: params.fileName,
      caption: params.caption,
    });
  }

  async recoverPersistedAccounts() {
    try {
      const res = await fetch(`${workerEnv.API_URL}/api/whatsapp/internal/accounts`, {
        headers: { 'x-worker-secret': workerEnv.WORKER_SHARED_SECRET },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        accounts: Array<{
          id: string;
          name: string;
          sessionDirName: string;
          status: string;
          autoReconnect: boolean;
        }>;
      };

      for (const acc of data.accounts) {
        if (acc.autoReconnect && ['connected', 'reconnecting', 'connecting'].includes(acc.status)) {
          const sessionDir = path.join(workerEnv.WHATSAPP_SESSION_DIR, acc.sessionDirName);
          const hasLocalCreds =
            fsSync.existsSync(path.join(sessionDir, 'creds.json.enc')) ||
            fsSync.existsSync(path.join(sessionDir, 'creds.json'));
          if (!hasLocalCreds) {
            console.log(
              `[Worker] Skipping recovery for ${acc.name} (${acc.id}): no local session credentials on this host`,
            );
            continue;
          }
          console.log(`[Worker] Recovering WhatsApp account: ${acc.name} (${acc.id})`);
          this.connectAccount(acc.id, acc.sessionDirName).catch((err) => {
            console.error(`[Worker] Failed to recover ${acc.id}:`, err);
          });
        }
      }
    } catch (err) {
      console.warn('[Worker] Could not fetch accounts for recovery yet:', String(err));
    }
  }

  async shutdownAll() {
    const tasks: Promise<void>[] = [];
    for (const adapter of this.adapters.values()) {
      tasks.push(adapter.disconnect().catch(() => { }));
    }
    await Promise.all(tasks);
  }

  getActiveCount() {
    return this.adapters.size;
  }
}

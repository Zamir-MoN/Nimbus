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

  private hasLocalSessionCreds(sessionDirName: string): boolean {
    const sessionDir = path.join(workerEnv.WHATSAPP_SESSION_DIR, sessionDirName);
    return (
      fsSync.existsSync(path.join(sessionDir, 'creds.json.enc')) ||
      fsSync.existsSync(path.join(sessionDir, 'creds.json'))
    );
  }

  private async ensureConnectedAdapter(
    accountId: string,
    sessionDirName?: string,
  ): Promise<WhatsAppProviderAdapter> {
    let adapter = this.adapters.get(accountId);
    if (adapter && adapter.getStatus() === 'connected') {
      return adapter;
    }

    let dirName = sessionDirName;
    if (!dirName) {
      try {
        const res = await fetch(`${workerEnv.API_URL}/api/whatsapp/internal/accounts`, {
          headers: { 'x-worker-secret': workerEnv.WORKER_SHARED_SECRET },
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            accounts: Array<{ id: string; sessionDirName: string }>;
          };
          dirName = data.accounts.find((a) => a.id === accountId)?.sessionDirName;
        }
      } catch {
        // ignore
      }
    }

    if (dirName && this.hasLocalSessionCreds(dirName)) {
      if (!adapter) {
        await this.connectAccount(accountId, dirName);
        adapter = this.adapters.get(accountId);
      } else if (adapter.getStatus() !== 'connected') {
        await adapter.reconnect();
      }

      const deadline = Date.now() + 10_000;
      while (adapter && adapter.getStatus() !== 'connected' && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
      }
      if (adapter && adapter.getStatus() === 'connected') {
        return adapter;
      }
    }

    if (dirName && !this.hasLocalSessionCreds(dirName)) {
      throw new Error(
        'This WhatsApp session is paired on another server (no session keys on this host). Use that server or click Pair QR here.',
      );
    }
    throw new Error('Account worker instance is not active. Click Reconnect or Pair QR.');
  }

  async sendMessage(accountId: string, chatJid: string, text: string, sessionDirName?: string) {
    const adapter = await this.ensureConnectedAdapter(accountId, sessionDirName);
    return adapter.sendTextMessage(chatJid, text);
  }

  async sendReaction(
    accountId: string,
    params: {
      chatJid: string;
      targetMessageId: string;
      targetFromMe: boolean;
      emoji: string;
      sessionDirName?: string;
    },
  ) {
    const adapter = await this.ensureConnectedAdapter(accountId, params.sessionDirName);
    return adapter.sendReaction(params.chatJid, params.targetMessageId, params.targetFromMe, params.emoji);
  }

  async sendMediaMessage(
    accountId: string,
    params: {
      chatJid: string;
      base64: string;
      mimeType: string;
      fileName?: string;
      caption?: string;
      sessionDirName?: string;
    },
  ) {
    const adapter = await this.ensureConnectedAdapter(accountId, params.sessionDirName);
    const buffer = Buffer.from(params.base64, 'base64');
    return adapter.sendMediaMessage({
      chatJid: params.chatJid,
      buffer,
      mimeType: params.mimeType,
      fileName: params.fileName,
      caption: params.caption,
    });
  }

  async recoverPersistedAccounts(attempt = 1): Promise<void> {
    try {
      const res = await fetch(`${workerEnv.API_URL}/api/whatsapp/internal/accounts`, {
        headers: { 'x-worker-secret': workerEnv.WORKER_SHARED_SECRET },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
          if (!this.hasLocalSessionCreds(acc.sessionDirName)) {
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
      console.warn(
        `[Worker] Could not fetch accounts for recovery (attempt ${attempt}/15):`,
        String(err),
      );
      if (attempt < 15) {
        setTimeout(() => {
          this.recoverPersistedAccounts(attempt + 1);
        }, 4000);
      }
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

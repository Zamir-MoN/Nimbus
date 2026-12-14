import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  type AuthenticationCreds,
  type AuthenticationState,
  BufferJSON,
  initAuthCreds,
  proto,
  type SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import { workerEnv } from '../config/env.js';

const KEY = crypto.createHash('sha256').update(workerEnv.ENCRYPTION_KEY).digest();

function encryptBuffer(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function decryptBuffer(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(':');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Corrupt encrypted session file');
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
  return dec.toString('utf8');
}

function sanitizeFileName(name: string): string {
  return name.replace(/\//g, '__').replace(/:/g, '-').replace(/[^a-zA-Z0-9._-]/g, '_');
}

/**
 * Encrypted, per-account isolated auth state stored on persistent volume.
 * Credentials and Signal keys are encrypted at rest with AES-256-GCM.
 */
export async function useEncryptedAuthState(sessionDir: string): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  clearSession: () => Promise<void>;
}> {
  await fs.mkdir(sessionDir, { recursive: true });

  const writeData = async (data: unknown, file: string) => {
    const filePath = path.join(sessionDir, `${sanitizeFileName(file)}.enc`);
    const json = JSON.stringify(data, BufferJSON.replacer);
    const encrypted = encryptBuffer(json);
    await fs.writeFile(filePath, encrypted, 'utf8');
  };

  const readData = async (file: string): Promise<unknown | null> => {
    const filePath = path.join(sessionDir, `${sanitizeFileName(file)}.enc`);
    try {
      const encrypted = await fs.readFile(filePath, 'utf8');
      const json = decryptBuffer(encrypted);
      return JSON.parse(json, BufferJSON.reviver);
    } catch {
      return null;
    }
  };

  const removeData = async (file: string) => {
    const filePath = path.join(sessionDir, `${sanitizeFileName(file)}.enc`);
    await fs.rm(filePath, { force: true }).catch(() => {});
  };

  const creds = ((await readData('creds')) as AuthenticationCreds | null) ?? initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data: { [id: string]: SignalDataTypeMap[typeof type] } = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>);
              }
              if (value) {
                data[id] = value as SignalDataTypeMap[typeof type];
              }
            }),
          );
          return data;
        },
        set: async (data) => {
          const tasks: Promise<void>[] = [];
          for (const category of Object.keys(data) as Array<keyof SignalDataTypeMap>) {
            const categoryData = data[category];
            if (!categoryData) continue;
            for (const id of Object.keys(categoryData)) {
              const value = categoryData[id];
              const file = `${category}-${id}`;
              tasks.push(value ? writeData(value, file) : removeData(file));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: async () => {
      await writeData(creds, 'creds');
    },
    clearSession: async () => {
      await fs.rm(sessionDir, { recursive: true, force: true }).catch(() => {});
    },
  };
}

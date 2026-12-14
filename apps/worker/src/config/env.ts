import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  WORKER_PORT: z.coerce.number().int().positive().default(4001),
  API_URL: z.string().default('http://localhost:4000'),
  WORKER_SHARED_SECRET: z.string().min(16),
  ENCRYPTION_KEY: z.string().min(32),
  WHATSAPP_SESSION_DIR: z.string().default('./data/whatsapp-sessions'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('[WORKER ENV] Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const workerEnv = parsed.data;

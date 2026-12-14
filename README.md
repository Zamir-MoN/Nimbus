# NIMBUS — Private Personal Control Centre

NIMBUS is a private, single-owner web-based personal toolbox, multi-account WhatsApp control centre, diagnostic suite, and server manager.

## Architecture

Monorepo managed with `npm` workspaces:

- `packages/shared` (`@nimbus/shared`): Shared TypeScript DTOs, Zod validation schemas, and tool registry definitions.
- `apps/web` (`@nimbus/web`): Next.js 15 App Router frontend with Tailwind CSS, GSAP animations, Lucide icons, and TanStack Query.
- `apps/api` (`@nimbus/api`): Express.js + TypeScript REST API, `ws` WebSocket hub, Argon2id + TOTP authentication, Prisma ORM (PostgreSQL), tool handlers, and server metrics collector.
- `apps/worker` (`@nimbus/worker`): Dedicated WhatsApp Connection Worker using an isolated `WhatsAppProviderAdapter` (`BaileysProviderAdapter`) with AES-256-GCM encrypted per-account session files.

## Local Development

### Prerequisites

- Node.js 20+
- PostgreSQL 15+

### Setup

1. Copy `.env.example` to `.env` and fill in strong secrets (`openssl rand -hex 32` for `SESSION_SECRET`, `ENCRYPTION_KEY`, `WORKER_SHARED_SECRET`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma client, run migrations, and seed the single-owner account & tool registry:
   ```bash
   npm run db:generate
   npx prisma migrate dev --schema=apps/api/prisma/schema.prisma --name init
   npm run db:seed
   ```
4. Start all services (`web`, `api`, `worker`):
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000` and sign in with `NIMBUS_OWNER_EMAIL` / `NIMBUS_OWNER_PASSWORD`.

### Tests & Build

```bash
npm run build
npm test
```

## Railway Deployment

Deploy as **4 services** in one Railway project:

1. **PostgreSQL**: Add Railway's managed PostgreSQL plugin.
2. **NIMBUS API** (`railway.api.toml` / `Dockerfile.api`):
   - Set `DATABASE_URL` (from Railway Postgres), `SESSION_SECRET`, `ENCRYPTION_KEY`, `CORS_ORIGIN` (your frontend URL), `WORKER_URL` (internal Railway URL of the worker, e.g. `http://nimbus-worker.railway.internal:4001`), `WORKER_SHARED_SECRET`, `NIMBUS_OWNER_EMAIL`, `NIMBUS_OWNER_PASSWORD`.
   - After first deploy, run `npx prisma db seed` once via Railway CLI or one-off command to create your owner account.
3. **NIMBUS WhatsApp Worker** (`railway.worker.toml` / `Dockerfile.worker`):
   - Attach a **Railway Volume** mounted at `/data/whatsapp-sessions`.
   - Set `numReplicas = 1` (already configured in `railway.worker.toml`) to prevent duplicate WhatsApp connections.
   - Set `API_URL` (internal Railway URL of the API, e.g. `http://nimbus-api.railway.internal:4000`), `WORKER_SHARED_SECRET`, `ENCRYPTION_KEY`, `WHATSAPP_SESSION_DIR=/data/whatsapp-sessions`.
4. **NIMBUS Web** (`railway.web.toml` / `Dockerfile.web`):
   - Set build/runtime variables `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` pointing to your public API domain (e.g. `https://api.yourdomain.com` and `wss://api.yourdomain.com/ws`).

## WhatsApp Integration & Security Notes

- **Provider Isolation**: The WhatsApp client is isolated behind `WhatsAppProviderAdapter` (`apps/worker/src/adapters/provider.ts`). The current implementation (`BaileysProviderAdapter`) uses `@whiskeysockets/baileys` (an unofficial WhatsApp Web multi-device protocol).
- **Compatibility & Policy**: Unofficial linked-device libraries depend on WhatsApp Web protocol compatibility and should only be used for normal, user-initiated personal messaging. Do not use for unsolicited bulk messaging.
- **Session Persistence**: Each account's Signal keys and credentials are stored in an isolated directory under `WHATSAPP_SESSION_DIR` and encrypted at rest with AES-256-GCM (`ENCRYPTION_KEY`).

## Backup & Recovery

- **Database**: Enable automated Railway PostgreSQL backups or run `pg_dump "$DATABASE_URL" > nimbus-backup.sql`.
- **WhatsApp Sessions**: Back up the `/data/whatsapp-sessions` Railway Volume together with `ENCRYPTION_KEY` (required to decrypt session files).

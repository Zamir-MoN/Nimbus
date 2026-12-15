FROM node:20-slim AS builder
WORKDIR /app

RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/

RUN npm ci

COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/worker apps/worker
COPY apps/web apps/web
COPY start-all.mjs ./

RUN npm run build -w @nimbus/shared
RUN npx prisma generate --schema=apps/api/prisma/schema.prisma
RUN npm run build -w @nimbus/api
RUN npm run build -w @nimbus/worker
RUN npm run build -w @nimbus/web

FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV WHATSAPP_SESSION_DIR=/data/whatsapp-sessions

RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates iputils-ping && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /data/whatsapp-sessions

COPY --from=builder /app/package.json ./
COPY --from=builder /app/start-all.mjs ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/worker/package.json ./apps/worker/
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder /app/apps/web/.next/standalone ./apps/web/.next/standalone
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/standalone/apps/web/.next/static

EXPOSE 8080
CMD ["node", "start-all.mjs"]

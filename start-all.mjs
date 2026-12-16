import http from 'node:http';
import net from 'node:net';
import { spawn, execSync } from 'node:child_process';

const PORT = Number(process.env.PORT) || 8080;

if (!process.env.DATABASE_URL) {
  console.error('[NIMBUS] ERROR: DATABASE_URL is not set! Add a PostgreSQL database in Railway and set DATABASE_URL=${{Postgres.DATABASE_URL}}');
  process.exit(1);
}

// 1. Run Prisma migrations with retries (strip -pooler on Neon & disable advisory lock if needed)
const migrateDbUrl = process.env.DATABASE_URL.replace('-pooler.', '.');
let migrated = false;
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    console.log(`[NIMBUS] Running database migrations (attempt ${attempt}/3)...`);
    execSync('node ./node_modules/prisma/build/index.js migrate deploy --schema=apps/api/prisma/schema.prisma', {
      stdio: 'inherit',
      env: {
        ...process.env,
        DATABASE_URL: migrateDbUrl,
        PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: '1',
      },
    });
    migrated = true;
    break;
  } catch (err) {
    console.warn(`[NIMBUS] Migration attempt ${attempt} failed, retrying in 3s...`);
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

// 2. Run idempotent seed (also verifies DB schema is already usable if migrate timed out on advisory lock)
let dbReady = migrated;
try {
  console.log('[NIMBUS] Seeding database (if needed)...');
  execSync('node ./node_modules/tsx/dist/cli.mjs apps/api/prisma/seed.ts', { stdio: 'inherit' });
  dbReady = true;
} catch (err) {
  console.warn('[NIMBUS] Seed warning (continuing startup):', err instanceof Error ? err.message : String(err));
}

if (!dbReady) {
  console.error('[NIMBUS] ERROR: Could not connect to PostgreSQL. Check DATABASE_URL.');
  process.exit(1);
}

// 3. Start API (4000), Worker (4001), and Web (3000)
const childEnv = {
  ...process.env,
  API_PORT: '4000',
  API_URL: 'http://127.0.0.1:4000',
  WORKER_PORT: '4001',
  WORKER_URL: 'http://127.0.0.1:4001',
  PORT: '3000',
  HOSTNAME: '127.0.0.1',
};

const apiProc = spawn('node', ['apps/api/dist/index.js'], { env: childEnv, stdio: 'inherit' });
const workerProc = spawn('node', ['apps/worker/dist/index.js'], { env: childEnv, stdio: 'inherit' });
const webProc = spawn('node', ['apps/web/.next/standalone/apps/web/server.js'], {
  env: childEnv,
  stdio: 'inherit',
});

// 4. Unified reverse proxy on PORT (8080)
function targetForPath(url = '/') {
  if (url.startsWith('/api') || url.startsWith('/ws') || url === '/health') {
    return { host: '127.0.0.1', port: 4000 };
  }
  return { host: '127.0.0.1', port: 3000 };
}

const server = http.createServer((req, res) => {
  const target = targetForPath(req.url);
  const proxyReq = http.request(
    {
      host: target.host,
      port: target.port,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        host: req.headers.host || `127.0.0.1:${target.port}`,
      },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    },
  );
  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502);
      res.end('Service starting...');
    }
  });
  req.pipe(proxyReq, { end: true });
});

server.on('upgrade', (req, socket, head) => {
  const target = targetForPath(req.url);
  const upstream = net.connect(target.port, target.host, () => {
    const headerLines = Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`);
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headerLines.join('\r\n')}\r\n\r\n`);
    if (head && head.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[NIMBUS] All-in-one gateway listening on port ${PORT}`);
});

function shutdown() {
  apiProc.kill('SIGTERM');
  workerProc.kill('SIGTERM');
  webProc.kill('SIGTERM');
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

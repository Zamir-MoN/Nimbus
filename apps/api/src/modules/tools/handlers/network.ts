import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assertSafeTargetHost } from '../ssrf.js';
import { AppError } from '../../../middleware/error.js';

const execFileAsync = promisify(execFile);

function normalizeUrl(input: string): URL {
  const raw = input.trim();
  const withProto = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
  const url = new URL(withProto);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new AppError(400, 'Only HTTP and HTTPS protocols are supported');
  }
  return url;
}

export async function runDnsLookup(input: Record<string, unknown>) {
  const domain = String(input.domain || '').trim();
  const recordType = String(input.type || 'ALL').toUpperCase();
  const { hostname } = await assertSafeTargetHost(domain);

  const results: Record<string, unknown> = { domain: hostname };

  const safeResolve = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch {
      return null;
    }
  };

  if (recordType === 'ALL' || recordType === 'A') {
    results.A = await safeResolve(() => dns.resolve4(hostname));
  }
  if (recordType === 'ALL' || recordType === 'AAAA') {
    results.AAAA = await safeResolve(() => dns.resolve6(hostname));
  }
  if (recordType === 'ALL' || recordType === 'MX') {
    results.MX = await safeResolve(() => dns.resolveMx(hostname));
  }
  if (recordType === 'ALL' || recordType === 'TXT') {
    results.TXT = await safeResolve(() => dns.resolveTxt(hostname));
  }
  if (recordType === 'ALL' || recordType === 'NS') {
    results.NS = await safeResolve(() => dns.resolveNs(hostname));
  }
  if (recordType === 'ALL' || recordType === 'CNAME') {
    results.CNAME = await safeResolve(() => dns.resolveCname(hostname));
  }

  return results;
}

export async function runPing(input: Record<string, unknown>) {
  const target = String(input.host || '').trim();
  const port = Number(input.port) || 443;
  const count = Math.min(Math.max(Number(input.count) || 4, 1), 8);

  if (port < 1 || port > 65535) throw new AppError(400, 'Invalid port');
  const { hostname, resolvedIp } = await assertSafeTargetHost(target);

  const samples: Array<{ seq: number; latencyMs: number | null; ok: boolean; error?: string }> = [];

  for (let i = 1; i <= count; i++) {
    const start = performance.now();
    const result = await new Promise<{ ok: boolean; latencyMs: number | null; error?: string }>((resolve) => {
      const socket = net.createConnection({ host: resolvedIp, port, timeout: 4000 }, () => {
        const latencyMs = Math.round((performance.now() - start) * 100) / 100;
        socket.destroy();
        resolve({ ok: true, latencyMs });
      });
      socket.on('timeout', () => {
        socket.destroy();
        resolve({ ok: false, latencyMs: null, error: 'Timeout' });
      });
      socket.on('error', (err) => {
        socket.destroy();
        resolve({ ok: false, latencyMs: null, error: err.message });
      });
    });
    samples.push({ seq: i, ...result });
  }

  const valid = samples.filter((s) => s.ok && s.latencyMs !== null).map((s) => s.latencyMs!);
  const avgMs = valid.length ? Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100 : null;
  const minMs = valid.length ? Math.min(...valid) : null;
  const maxMs = valid.length ? Math.max(...valid) : null;

  return {
    host: hostname,
    resolvedIp,
    port,
    method: 'TCP Connect',
    transmitted: count,
    received: valid.length,
    packetLossPercent: Math.round(((count - valid.length) / count) * 100),
    minMs,
    avgMs,
    maxMs,
    samples,
  };
}

export async function runTraceroute(input: Record<string, unknown>) {
  const target = String(input.host || '').trim();
  const { hostname, resolvedIp } = await assertSafeTargetHost(target);

  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'tracert' : 'traceroute';
  const args = isWin ? ['-d', '-h', '15', '-w', '1500', resolvedIp] : ['-n', '-m', '15', '-w', '2', resolvedIp];

  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout: 20_000 });
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return {
      host: hostname,
      resolvedIp,
      command: `${cmd} ${args.join(' ')}`,
      rawLines: lines,
    };
  } catch (err) {
    return {
      host: hostname,
      resolvedIp,
      command: `${cmd} ${args.join(' ')}`,
      note: 'OS traceroute binary unavailable or timed out in this container; showing error details.',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runPublicIp() {
  const res = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    throw new AppError(502, `Failed to query public IP service (${res.status})`);
  }
  return res.json();
}

export async function runHttpHeaders(input: Record<string, unknown>) {
  const url = normalizeUrl(String(input.url || ''));
  await assertSafeTargetHost(url.hostname);

  const start = performance.now();
  const res = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const durationMs = Math.round((performance.now() - start) * 100) / 100;

  const headers: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headers[key] = value;
  });

  return {
    url: url.toString(),
    status: res.status,
    statusText: res.statusText,
    durationMs,
    headers,
  };
}

export async function runSslCheck(input: Record<string, unknown>) {
  const rawHost = String(input.host || '').trim();
  const port = Number(input.port) || 443;
  const { hostname, resolvedIp } = await assertSafeTargetHost(rawHost);

  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host: resolvedIp,
        port,
        servername: hostname,
        rejectUnauthorized: false,
        timeout: 8000,
      },
      () => {
        const cert = socket.getPeerCertificate(true);
        const authorized = socket.authorized;
        const authorizationError = socket.authorizationError;
        const protocol = socket.getProtocol();
        const cipher = socket.getCipher();
        const alpnProtocol = socket.alpnProtocol;
        socket.end();

        const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
        const daysRemaining = validTo
          ? Math.floor((validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : null;

        resolve({
          host: hostname,
          port,
          authorized,
          authorizationError: authorizationError || null,
          protocol,
          cipher,
          alpnProtocol: alpnProtocol || null,
          certificate: {
            subject: cert.subject,
            issuer: cert.issuer,
            validFrom: cert.valid_from,
            validTo: cert.valid_to,
            daysRemaining,
            serialNumber: cert.serialNumber,
            fingerprint256: cert.fingerprint256,
            subjectAltName: cert.subjectaltname,
          },
        });
      },
    );

    socket.on('timeout', () => {
      socket.destroy();
      reject(new AppError(504, 'TLS connection timed out'));
    });

    socket.on('error', (err) => {
      socket.destroy();
      reject(new AppError(502, `TLS error: ${err.message}`));
    });
  });
}

export async function runUptimeCheck(input: Record<string, unknown>) {
  const url = normalizeUrl(String(input.url || ''));
  const { resolvedIp } = await assertSafeTargetHost(url.hostname);

  const start = performance.now();
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
    const responseTimeMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      url: url.toString(),
      finalUrl: res.url,
      resolvedIp,
      up: res.status >= 200 && res.status < 400,
      status: res.status,
      statusText: res.statusText,
      responseTimeMs,
    };
  } catch (err) {
    const responseTimeMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      url: url.toString(),
      resolvedIp,
      up: false,
      status: null,
      responseTimeMs,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

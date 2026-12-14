import dns from 'node:dns/promises';
import net from 'node:net';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/error.js';

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return true;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA
  if (normalized.startsWith('fe80:')) return true; // link-local
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isPrivateIPv4(v4);
  }
  return false;
}

export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true;
}

export async function assertSafeTargetHost(hostOrUrl: string): Promise<{ hostname: string; resolvedIp: string }> {
  let hostname = hostOrUrl.trim();
  if (hostname.startsWith('http://') || hostname.startsWith('https://')) {
    hostname = new URL(hostname).hostname;
  }
  hostname = hostname.replace(/^\[|\]$/g, '');

  if (!hostname || hostname.length > 253) {
    throw new AppError(400, 'Invalid hostname or URL');
  }

  if (net.isIP(hostname)) {
    if (!env.ALLOW_PRIVATE_NETWORK_DIAGNOSTICS && isPrivateIp(hostname)) {
      throw new AppError(403, 'Private or reserved IP addresses are blocked by security policy');
    }
    return { hostname, resolvedIp: hostname };
  }

  const records = await dns.lookup(hostname, { all: true }).catch(() => []);
  if (records.length === 0) {
    throw new AppError(400, `Could not resolve hostname: ${hostname}`);
  }

  for (const r of records) {
    if (!env.ALLOW_PRIVATE_NETWORK_DIAGNOSTICS && isPrivateIp(r.address)) {
      throw new AppError(403, `Resolved address ${r.address} is private or reserved`);
    }
  }

  return { hostname, resolvedIp: records[0].address };
}

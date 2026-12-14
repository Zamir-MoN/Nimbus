import { runDnsLookup, runHttpHeaders, runSslCheck, runUptimeCheck } from './network.js';

const SECURITY_HEADERS = [
  { key: 'strict-transport-security', label: 'Strict-Transport-Security (HSTS)', weight: 25 },
  { key: 'content-security-policy', label: 'Content-Security-Policy (CSP)', weight: 25 },
  { key: 'x-content-type-options', label: 'X-Content-Type-Options', weight: 15 },
  { key: 'x-frame-options', label: 'X-Frame-Options', weight: 15 },
  { key: 'referrer-policy', label: 'Referrer-Policy', weight: 10 },
  { key: 'permissions-policy', label: 'Permissions-Policy', weight: 10 },
] as const;

export async function runSecurityHeaders(input: Record<string, unknown>) {
  const res = await runHttpHeaders(input);
  let score = 0;

  const checks = SECURITY_HEADERS.map((item) => {
    const value = res.headers[item.key] ?? null;
    const present = Boolean(value);
    if (present) score += item.weight;
    return {
      header: item.label,
      present,
      value,
      weight: item.weight,
    };
  });

  const grade =
    score >= 90 ? 'A+' : score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';

  return {
    url: res.url,
    status: res.status,
    score,
    grade,
    checks,
  };
}

export async function runSslConfig(input: Record<string, unknown>) {
  return runSslCheck(input);
}

export async function runSiteDiagnostics(input: Record<string, unknown>) {
  const target = String(input.url || input.host || '').trim();
  const hostname = target.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];

  const [dnsResult, uptimeResult, securityResult, sslResult] = await Promise.allSettled([
    runDnsLookup({ domain: hostname, type: 'ALL' }),
    runUptimeCheck({ url: target }),
    runSecurityHeaders({ url: target }),
    runSslCheck({ host: hostname, port: 443 }),
  ]);

  return {
    target,
    dns: dnsResult.status === 'fulfilled' ? dnsResult.value : { error: String(dnsResult.reason) },
    uptime: uptimeResult.status === 'fulfilled' ? uptimeResult.value : { error: String(uptimeResult.reason) },
    securityHeaders:
      securityResult.status === 'fulfilled' ? securityResult.value : { error: String(securityResult.reason) },
    ssl: sslResult.status === 'fulfilled' ? sslResult.value : { error: String(sslResult.reason) },
  };
}

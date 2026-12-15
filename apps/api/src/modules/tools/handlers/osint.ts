import dns from 'node:dns/promises';
import net from 'node:net';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { assertSafeTargetHost } from '../ssrf.js';
import { AppError } from '../../../middleware/error.js';

export async function runRdapDomain(input: Record<string, unknown>) {
  const raw = String(input.domain || '').trim().toLowerCase();
  const domain = raw.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!domain || !domain.includes('.')) {
    throw new AppError(400, 'Enter a valid domain name (e.g. example.com)');
  }
  await assertSafeTargetHost(domain);

  const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    headers: { accept: 'application/rdap+json, application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new AppError(res.status === 404 ? 404 : 502, `RDAP lookup failed (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    ldhName?: string;
    status?: string[];
    events?: Array<{ eventAction: string; eventDate: string }>;
    nameservers?: Array<{ ldhName: string }>;
    entities?: Array<{ roles?: string[]; vcardArray?: unknown[] }>;
  };

  return {
    domain: data.ldhName || domain,
    status: data.status ?? [],
    events: data.events ?? [],
    nameservers: (data.nameservers ?? []).map((n) => n.ldhName),
    entityCount: data.entities?.length ?? 0,
  };
}

export async function runIpIntel(input: Record<string, unknown>) {
  const ip = String(input.ip || '').trim();
  if (!net.isIP(ip)) {
    throw new AppError(400, 'Enter a valid IPv4 or IPv6 address');
  }
  await assertSafeTargetHost(ip);

  const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new AppError(502, `IP intelligence service returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as Record<string, unknown>;
  return data;
}

export async function runCtSubdomains(input: Record<string, unknown>) {
  const raw = String(input.domain || '').trim().toLowerCase();
  const domain = raw.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
  if (!domain || !domain.includes('.')) {
    throw new AppError(400, 'Enter a valid domain name (e.g. example.com)');
  }
  await assertSafeTargetHost(domain);

  const res = await fetch(`https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new AppError(502, `Certificate Transparency log returned HTTP ${res.status}`);
  }

  const rows = (await res.json()) as Array<{ name_value?: string }>;
  const set = new Set<string>();
  for (const row of rows) {
    if (!row.name_value) continue;
    for (const entry of row.name_value.split('\n')) {
      const clean = entry.trim().toLowerCase().replace(/^\*\./, '');
      if (clean && clean.endsWith(domain)) {
        set.add(clean);
      }
    }
  }

  const subdomains = Array.from(set).sort().slice(0, 200);
  return {
    domain,
    count: subdomains.length,
    subdomains,
  };
}

export async function runEmailOsint(input: Record<string, unknown>) {
  const raw = String(input.target || '').trim().toLowerCase();
  const domain = raw.includes('@') ? raw.split('@')[1] : raw;
  if (!domain || !domain.includes('.')) {
    throw new AppError(400, 'Enter a valid email address or domain');
  }
  await assertSafeTargetHost(domain);

  const safeResolve = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch {
      return null;
    }
  };

  const [mx, txt, dmarc] = await Promise.all([
    safeResolve(() => dns.resolveMx(domain)),
    safeResolve(() => dns.resolveTxt(domain)),
    safeResolve(() => dns.resolveTxt(`_dmarc.${domain}`)),
  ]);

  const flatTxt = (txt ?? []).map((t) => t.join(''));
  const spfRecords = flatTxt.filter((t) => t.toLowerCase().startsWith('v=spf1'));
  const dmarcRecords = (dmarc ?? []).map((t) => t.join(''));

  return {
    input: raw,
    domain,
    mxRecords: mx ?? [],
    spfRecords,
    dmarcRecords,
    hasEmailSecurity: spfRecords.length > 0 && dmarcRecords.length > 0,
  };
}

const PUBLIC_PLATFORMS: Array<{ name: string; url: (u: string) => string }> = [
  { name: 'GitHub', url: (u) => `https://github.com/${u}` },
  { name: 'GitLab', url: (u) => `https://gitlab.com/${u}` },
  { name: 'Dev.to', url: (u) => `https://dev.to/${u}` },
  { name: 'npm', url: (u) => `https://www.npmjs.com/~${u}` },
  { name: 'PyPI', url: (u) => `https://pypi.org/user/${u}/` },
  { name: 'HackerNews', url: (u) => `https://news.ycombinator.com/user?id=${u}` },
  { name: 'Reddit', url: (u) => `https://www.reddit.com/user/${u}/about.json` },
  { name: 'Keybase', url: (u) => `https://keybase.io/${u}` },
];

export async function runUsernameOsint(input: Record<string, unknown>) {
  const username = String(input.username || '').trim();
  if (!/^[a-zA-Z0-9._-]{2,40}$/.test(username)) {
    throw new AppError(400, 'Enter a valid username (2-40 alphanumeric, ., _, - characters)');
  }

  const checks = await Promise.all(
    PUBLIC_PLATFORMS.map(async (p) => {
      const url = p.url(encodeURIComponent(username));
      try {
        const res = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          headers: { 'user-agent': 'NIMBUS-OSINT/1.0' },
          signal: AbortSignal.timeout(6000),
        });
        return {
          platform: p.name,
          url,
          exists: res.status === 200,
          status: res.status,
        };
      } catch {
        return {
          platform: p.name,
          url,
          exists: false,
          status: null,
        };
      }
    }),
  );

  return {
    username,
    foundCount: checks.filter((c) => c.exists).length,
    results: checks,
  };
}

export async function runRobotsInspector(input: Record<string, unknown>) {
  const raw = String(input.url || '').trim();
  const base = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
  const origin = new URL(base).origin;
  await assertSafeTargetHost(new URL(origin).hostname);

  const [robotsRes, sitemapRes] = await Promise.allSettled([
    fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(8000) }),
    fetch(`${origin}/sitemap.xml`, { method: 'HEAD', signal: AbortSignal.timeout(8000) }),
  ]);

  let robotsTxt: string | null = null;
  let robotsStatus: number | null = null;
  if (robotsRes.status === 'fulfilled') {
    robotsStatus = robotsRes.value.status;
    if (robotsRes.value.ok) {
      robotsTxt = (await robotsRes.value.text()).slice(0, 8000);
    }
  }

  const sitemapStatus = sitemapRes.status === 'fulfilled' ? sitemapRes.value.status : null;

  return {
    origin,
    robotsStatus,
    robotsTxt,
    sitemapUrl: `${origin}/sitemap.xml`,
    sitemapExists: sitemapStatus !== null && sitemapStatus >= 200 && sitemapStatus < 400,
    sitemapStatus,
  };
}

export async function runWaybackLookup(input: Record<string, unknown>) {
  const raw = String(input.url || '').trim();
  const url = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
  const parsed = new URL(url);
  await assertSafeTargetHost(parsed.hostname);

  const res = await fetch(
    `https://archive.org/wayback/available?url=${encodeURIComponent(parsed.toString())}`,
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!res.ok) {
    throw new AppError(502, `Wayback Machine returned HTTP ${res.status}`);
  }
  return res.json();
}

export async function runMacVendor(input: Record<string, unknown>) {
  const mac = String(input.mac || '').trim();
  if (!/^([0-9A-Fa-f]{2}[:-]?){3,6}$/.test(mac)) {
    throw new AppError(400, 'Enter a valid MAC address or OUI prefix (e.g. 00:1A:2B:3C:4D:5E)');
  }

  const res = await fetch(`https://api.macvendors.com/${encodeURIComponent(mac)}`, {
    signal: AbortSignal.timeout(6000),
  });
  if (res.status === 404) {
    return { mac, vendor: null, found: false };
  }
  if (!res.ok) {
    throw new AppError(502, `MAC vendor lookup returned HTTP ${res.status}`);
  }
  const vendor = await res.text();
  return { mac, vendor: vendor.trim(), found: true };
}

export async function runPhoneOsint(input: Record<string, unknown>) {
  const raw = String(input.phone || '').trim();
  const normalizedInput = raw.startsWith('+') ? raw : `+${raw.replace(/\D/g, '')}`;

  const parsed = parsePhoneNumberFromString(normalizedInput);
  if (!parsed) {
    throw new AppError(400, 'Enter a valid international phone number (e.g. +919876543210)');
  }

  const e164 = parsed.number;
  const national = parsed.formatNational();
  const international = parsed.formatInternational();
  const countryCode = parsed.country ?? null;
  const countryName =
    countryCode && typeof Intl !== 'undefined' && Intl.DisplayNames
      ? new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode) ?? countryCode
      : countryCode;

  const numNoPlus = e164.replace(/^\+/, '');
  const dorks = {
    generalSearch: `https://www.google.com/search?q=${encodeURIComponent(`"${e164}" OR "${international}" OR "${national}"`)}`,
    socialMentions: `https://www.google.com/search?q=${encodeURIComponent(`site:facebook.com OR site:instagram.com OR site:linkedin.com OR site:twitter.com "${e164}" OR "${numNoPlus}"`)}`,
    reputationCheck: `https://www.google.com/search?q=${encodeURIComponent(`"${e164}" OR "${numNoPlus}" scam OR spam OR owner`)}`,
    duckDuckGo: `https://duckduckgo.com/?q=${encodeURIComponent(`"${e164}" OR "${international}"`)}`,
  };

  return {
    input: raw,
    valid: parsed.isValid(),
    possible: parsed.isPossible(),
    e164,
    international,
    national,
    rfc3966: parsed.getURI(),
    country: countryCode,
    countryName,
    callingCode: `+${parsed.countryCallingCode}`,
    lineType: parsed.getType() ?? 'UNKNOWN',
    osintSearchLinks: dorks,
  };
}

export async function runCryptoOsint(input: Record<string, unknown>) {
  const address = String(input.address || '').trim();
  if (!address) throw new AppError(400, 'Enter a Bitcoin or Ethereum address');

  if (/^0x[a-fA-F0-9]{40}$/.test(address)) {
    const res = await fetch(`https://api.blockcypher.com/v1/eth/main/addrs/${address}/balance`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new AppError(502, `Ethereum lookup returned HTTP ${res.status}`);
    const data = (await res.json()) as {
      balance?: number;
      total_received?: number;
      total_sent?: number;
      n_tx?: number;
    };
    return {
      chain: 'Ethereum (ETH)',
      address,
      balanceEth: data.balance !== undefined ? data.balance / 1e18 : null,
      txCount: data.n_tx ?? null,
      explorerUrl: `https://etherscan.io/address/${address}`,
    };
  }

  if (/^(1|3|bc1)[a-zA-Z0-9]{25,62}$/.test(address)) {
    const res = await fetch(`https://blockstream.info/api/address/${encodeURIComponent(address)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new AppError(502, `Bitcoin lookup returned HTTP ${res.status}`);
    const data = (await res.json()) as {
      chain_stats?: { funded_txo_sum: number; spent_txo_sum: number; tx_count: number };
    };
    const funded = data.chain_stats?.funded_txo_sum ?? 0;
    const spent = data.chain_stats?.spent_txo_sum ?? 0;
    return {
      chain: 'Bitcoin (BTC)',
      address,
      balanceBtc: (funded - spent) / 1e8,
      totalReceivedBtc: funded / 1e8,
      txCount: data.chain_stats?.tx_count ?? 0,
      explorerUrl: `https://blockstream.info/address/${address}`,
    };
  }

  throw new AppError(400, 'Unsupported address format (provide a valid BTC or ETH 0x... address)');
}

export async function runThreatHash(input: Record<string, unknown>) {
  const hash = String(input.hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32}$|^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(hash)) {
    throw new AppError(400, 'Enter a valid MD5 (32), SHA-1 (40), or SHA-256 (64) hex hash');
  }

  const [circlRes, mbRes] = await Promise.allSettled([
    hash.length === 64
      ? fetch(`https://hashlookup.circl.lu/lookup/sha256/${hash}`, {
          signal: AbortSignal.timeout(8000),
        }).then(async (r) => (r.ok ? r.json() : { status: r.status }))
      : Promise.resolve({ note: 'CIRCL Hashlookup requires SHA-256' }),
    fetch('https://mb-api.abuse.ch/api/v1/', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query: 'get_info', hash }),
      signal: AbortSignal.timeout(8000),
    }).then(async (r) => (r.ok ? r.json() : { status: r.status })),
  ]);

  return {
    hash,
    circlHashlookup: circlRes.status === 'fulfilled' ? circlRes.value : { error: String(circlRes.reason) },
    malwareBazaar: mbRes.status === 'fulfilled' ? mbRes.value : { error: String(mbRes.reason) },
  };
}

export async function runUrlUnshorten(input: Record<string, unknown>) {
  const raw = String(input.url || '').trim();
  const initial = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
  let current = new URL(initial).toString();
  const hops: Array<{ step: number; url: string; status: number; location: string | null }> = [];

  for (let i = 1; i <= 10; i++) {
    const parsed = new URL(current);
    await assertSafeTargetHost(parsed.hostname);
    const res = await fetch(current, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });
    const loc = res.headers.get('location');
    hops.push({ step: i, url: current, status: res.status, location: loc });
    if (loc && res.status >= 300 && res.status < 400) {
      current = new URL(loc, current).toString();
    } else {
      break;
    }
  }

  return {
    initialUrl: initial,
    finalUrl: current,
    redirectCount: Math.max(0, hops.length - 1),
    hops,
  };
}

export async function runGeoOsint(input: Record<string, unknown>) {
  const raw = String(input.coords || '').trim();
  const parts = raw.split(/[,\s]+/).map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
    throw new AppError(400, 'Enter coordinates as "latitude, longitude" (e.g. 28.6139, 77.2090)');
  }
  const [lat, lon] = parts;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new AppError(400, 'Latitude must be -90..90 and longitude -180..180');
  }

  const res = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`,
    {
      headers: { 'user-agent': 'NIMBUS-OSINT/1.0' },
      signal: AbortSignal.timeout(8000),
    },
  );
  const geo = res.ok ? await res.json() : { error: `HTTP ${res.status}` };

  return {
    latitude: lat,
    longitude: lon,
    reverseGeocode: geo,
    mapLinks: {
      openStreetMap: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=15/${lat}/${lon}`,
      googleMaps: `https://www.google.com/maps?q=${lat},${lon}`,
      bingMaps: `https://www.bing.com/maps?cp=${lat}~${lon}&lvl=15`,
      sunCalc: `https://www.suncalc.org/#/${lat},${lon},15`,
    },
  };
}

export function runDorkBuilder(input: Record<string, unknown>) {
  const target = String(input.target || '').trim();
  if (!target) throw new AppError(400, 'Enter a domain, keyword, or identifier');

  const isDomain = target.includes('.') && !target.includes(' ');
  const queries = isDomain
    ? {
        indexedPages: `site:${target}`,
        documents: `site:${target} filetype:pdf OR filetype:docx OR filetype:xlsx OR filetype:csv`,
        loginPortals: `site:${target} inurl:login OR inurl:admin OR intitle:"sign in"`,
        subdomains: `site:*.${target} -www`,
        pastebinMentions: `"${target}" site:pastebin.com OR site:github.com`,
      }
    : {
        exactMatch: `"${target}"`,
        socialProfiles: `"${target}" site:linkedin.com OR site:github.com OR site:x.com`,
        documents: `"${target}" filetype:pdf OR filetype:doc`,
        newsMentions: `"${target}"`,
      };

  const links = Object.fromEntries(
    Object.entries(queries).map(([k, q]) => [
      k,
      {
        query: q,
        google: `https://www.google.com/search?q=${encodeURIComponent(q)}`,
        duckDuckGo: `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
      },
    ]),
  );

  return { target, queries: links };
}

export async function runOsintLibrary(input: Record<string, unknown>) {
  const query = String(input.query || '').trim().toLowerCase();
  const res = await fetch(
    'https://raw.githubusercontent.com/The-OSINT-Newsletter/OSINT-Tools-Library/main/README.md',
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!res.ok) {
    throw new AppError(502, `Failed to fetch OSINT-Tools-Library (HTTP ${res.status})`);
  }

  const markdown = await res.text();
  const lines = markdown.split(/\r?\n/);
  let currentCategory = 'General';
  const entries: Array<{ category: string; name: string; url: string; description: string }> = [];

  for (const line of lines) {
    const heading = line.match(/^#{2,4}\s+(.+)/);
    if (heading) {
      currentCategory = heading[1].replace(/[*_`]/g, '').trim();
      continue;
    }

    // Match markdown links in list items or table rows
    const linkMatch = line.match(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)(.*)/);
    if (linkMatch) {
      const name = linkMatch[1].trim();
      const url = linkMatch[2].trim();
      const description = linkMatch[3].replace(/^[\s\-:|]+/, '').trim();
      if (
        !query ||
        name.toLowerCase().includes(query) ||
        currentCategory.toLowerCase().includes(query) ||
        description.toLowerCase().includes(query)
      ) {
        entries.push({ category: currentCategory, name, url, description });
      }
    }
  }

  return {
    source: 'https://github.com/The-OSINT-Newsletter/OSINT-Tools-Library',
    filter: query || '(all)',
    totalMatched: entries.length,
    tools: entries.slice(0, 150),
  };
}

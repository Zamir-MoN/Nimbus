import crypto from 'node:crypto';
import { AppError } from '../../../middleware/error.js';

export function runJsonFormatter(input: Record<string, unknown>) {
  const raw = String(input.text ?? '');
  const mode = String(input.mode ?? 'format');
  const indent = Math.min(Math.max(Number(input.indent) || 2, 0), 8);

  try {
    const parsed = JSON.parse(raw);
    const formatted = mode === 'minify' ? JSON.stringify(parsed) : JSON.stringify(parsed, null, indent);
    return {
      valid: true,
      formatted,
      sizeBytes: Buffer.byteLength(formatted, 'utf8'),
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Invalid JSON',
    };
  }
}

export function runBase64Codec(input: Record<string, unknown>) {
  const text = String(input.text ?? '');
  const action = String(input.action ?? 'encode');
  const urlSafe = Boolean(input.urlSafe);

  if (action === 'decode') {
    const normalized = urlSafe ? text.replace(/-/g, '+').replace(/_/g, '/') : text;
    return {
      output: Buffer.from(normalized, 'base64').toString('utf8'),
    };
  }

  let encoded = Buffer.from(text, 'utf8').toString('base64');
  if (urlSafe) {
    encoded = encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  return { output: encoded };
}

export function runUrlCodec(input: Record<string, unknown>) {
  const text = String(input.text ?? '');
  const action = String(input.action ?? 'encode');

  if (action === 'decode') {
    return { output: decodeURIComponent(text) };
  }
  return { output: encodeURIComponent(text) };
}

export function runHashGenerator(input: Record<string, unknown>) {
  const text = String(input.text ?? '');
  return {
    md5: crypto.createHash('md5').update(text).digest('hex'),
    sha1: crypto.createHash('sha1').update(text).digest('hex'),
    sha256: crypto.createHash('sha256').update(text).digest('hex'),
    sha512: crypto.createHash('sha512').update(text).digest('hex'),
  };
}

export function runJwtInspector(input: Record<string, unknown>) {
  const token = String(input.token ?? '').trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AppError(400, 'JWT must contain 3 dot-separated segments');
  }

  const decodePart = (segment: string) => {
    const b64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  };

  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);

  const nowSec = Math.floor(Date.now() / 1000);
  const isExpired = typeof payload.exp === 'number' ? payload.exp < nowSec : null;

  return {
    header,
    payload,
    signaturePresent: parts[2].length > 0,
    isExpired,
    issuedAtIso: typeof payload.iat === 'number' ? new Date(payload.iat * 1000).toISOString() : null,
    expiresAtIso: typeof payload.exp === 'number' ? new Date(payload.exp * 1000).toISOString() : null,
  };
}

export function runUuidGenerator(input: Record<string, unknown>) {
  const count = Math.min(Math.max(Number(input.count) || 5, 1), 100);
  const uuids = Array.from({ length: count }, () => crypto.randomUUID());
  return { uuids };
}

export function runTimestampConverter(input: Record<string, unknown>) {
  const value = String(input.value ?? '').trim();
  let date: Date;

  if (!value) {
    date = new Date();
  } else if (/^\d+$/.test(value)) {
    const num = Number(value);
    date = new Date(value.length <= 10 ? num * 1000 : num);
  } else {
    date = new Date(value);
  }

  if (Number.isNaN(date.getTime())) {
    throw new AppError(400, 'Invalid date or Unix timestamp');
  }

  return {
    iso8601: date.toISOString(),
    unixSeconds: Math.floor(date.getTime() / 1000),
    unixMilliseconds: date.getTime(),
    utcString: date.toUTCString(),
  };
}

export function runRegexTester(input: Record<string, unknown>) {
  const pattern = String(input.pattern ?? '');
  const flags = String(input.flags ?? 'g');
  const text = String(input.text ?? '');

  if (pattern.length > 500) {
    throw new AppError(400, 'Regex pattern too long');
  }

  const regex = new RegExp(pattern, flags);
  const matches: Array<{ match: string; index: number; groups: Record<string, string> | undefined }> = [];

  if (flags.includes('g')) {
    for (const m of text.matchAll(regex)) {
      matches.push({
        match: m[0],
        index: m.index ?? 0,
        groups: m.groups,
      });
      if (matches.length >= 200) break;
    }
  } else {
    const m = regex.exec(text);
    if (m) {
      matches.push({
        match: m[0],
        index: m.index,
        groups: m.groups,
      });
    }
  }

  return {
    matchCount: matches.length,
    matches,
  };
}

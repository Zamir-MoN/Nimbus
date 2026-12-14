import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma.js';
import { hashToken, timingSafeEqualStr } from '../lib/crypto.js';
import { env } from '../config/env.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    email: string;
    name: string;
    sessionId: string;
    csrfToken: string;
  };
}

export const SESSION_COOKIE_NAME = 'nimbus_session';
export const CSRF_COOKIE_NAME = 'nimbus_csrf';

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const tokenHash = hashToken(token);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!session || session.expiresAt < new Date()) {
      if (session) {
        await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
      }
      res.clearCookie(SESSION_COOKIE_NAME);
      res.clearCookie(CSRF_COOKIE_NAME);
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }

    // Update lastSeenAt asynchronously without blocking the request
    prisma.session
      .update({
        where: { id: session.id },
        data: { lastSeenAt: new Date() },
      })
      .catch(() => {});

    req.auth = {
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      sessionId: session.id,
      csrfToken: session.csrfToken,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireCsrf(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }

  const headerToken = req.get('x-csrf-token');
  const expectedToken = req.auth?.csrfToken;

  if (!headerToken || !expectedToken || !timingSafeEqualStr(headerToken, expectedToken)) {
    res.status(403).json({ error: 'Invalid or missing CSRF token' });
    return;
  }

  next();
}

export function requireWorkerSecret(req: Request, res: Response, next: NextFunction) {
  const secret = req.get('x-worker-secret');
  if (!secret || !timingSafeEqualStr(secret, env.WORKER_SHARED_SECRET)) {
    res.status(401).json({ error: 'Unauthorized worker request' });
    return;
  }
  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: { windowMs: number; max: number; keyPrefix: string }) {
  const buckets = new Map<string, RateBucket>();

  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }, options.windowMs).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.max) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please try again in ${retryAfterSec}s.`,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

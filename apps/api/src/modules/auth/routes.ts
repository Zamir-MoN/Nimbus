import { Router } from 'express';
import argon2 from 'argon2';
import QRCode from 'qrcode';
import {
  loginSchema,
  changePasswordSchema,
  totpVerifySchema,
} from '@nimbus/shared';
import { prisma } from '../../lib/prisma.js';
import {
  decryptText,
  encryptText,
  generateRandomToken,
  hashToken,
} from '../../lib/crypto.js';
import { buildTotpUri, generateTotpSecret, verifyTotp } from '../../lib/totp.js';
import { recordActivity } from '../../lib/activity.js';
import {
  type AuthenticatedRequest,
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createRateLimiter,
  requireAuth,
  requireCsrf,
} from '../../middleware/auth.js';
import { env } from '../../config/env.js';

const router = Router();

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyPrefix: 'login',
});

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

function setSessionCookies(res: import('express').Response, sessionToken: string, csrfToken: string) {
  const isProd = env.NODE_ENV === 'production';
  res.cookie(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

router.post('/login', loginRateLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const email = parsed.email.toLowerCase();

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const waitSec = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000);
      res.status(423).json({
        error: `Account temporarily locked due to failed attempts. Try again in ${waitSec}s.`,
      });
      return;
    }

    const validPassword = await argon2.verify(user.passwordHash, parsed.password);
    if (!validPassword) {
      const attempts = user.failedLoginAttempts + 1;
      const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : attempts,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null,
        },
      });

      await recordActivity({
        category: 'auth',
        severity: 'warning',
        action: 'login_failed',
        message: `Failed login attempt for ${email}`,
        metadata: { ip: req.ip },
      });

      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }

    if (user.totpEnabled) {
      if (!parsed.totpCode) {
        res.status(200).json({ requiresTotp: true });
        return;
      }
      if (!user.totpSecretEncrypted) {
        res.status(500).json({ error: 'TOTP configuration error' });
        return;
      }
      const secret = decryptText(user.totpSecretEncrypted);
      if (!verifyTotp(secret, parsed.totpCode)) {
        res.status(401).json({ error: 'Invalid two-factor authentication code' });
        return;
      }
    }

    const rawToken = generateRandomToken(32);
    const csrfToken = generateRandomToken(24);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash,
        csrfToken,
        userAgent: req.get('user-agent') ?? null,
        ipAddress: req.ip ?? null,
        expiresAt,
      },
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });

    setSessionCookies(res, rawToken, csrfToken);

    await recordActivity({
      category: 'auth',
      severity: 'success',
      action: 'login_success',
      message: `Signed in to NIMBUS`,
      metadata: { ip: req.ip, userAgent: req.get('user-agent') },
    });

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        totpEnabled: user.totpEnabled,
        lastLoginAt: new Date().toISOString(),
      },
      csrfToken,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: {
        id: true,
        email: true,
        name: true,
        totpEnabled: true,
        lastLoginAt: true,
      },
    });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({
      user: {
        ...user,
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      },
      csrfToken: req.auth!.csrfToken,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    await prisma.session.delete({ where: { id: req.auth!.sessionId } }).catch(() => {});
    res.clearCookie(SESSION_COOKIE_NAME);
    res.clearCookie(CSRF_COOKIE_NAME);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/logout-all', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    await prisma.session.deleteMany({ where: { userId: req.auth!.userId } });
    res.clearCookie(SESSION_COOKIE_NAME);
    res.clearCookie(CSRF_COOKIE_NAME);

    await recordActivity({
      category: 'auth',
      severity: 'info',
      action: 'logout_all',
      message: 'Signed out from all active devices',
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/sessions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const sessions = await prisma.session.findMany({
      where: { userId: req.auth!.userId, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
    });

    res.json({
      sessions: sessions.map((s) => ({
        id: s.id,
        userAgent: s.userAgent,
        ipAddress: s.ipAddress,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        isCurrent: s.id === req.auth!.sessionId,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/sessions/:id', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    await prisma.session.deleteMany({
      where: {
        id: String(req.params.id),
        userId: req.auth!.userId,
      },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/password', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const valid = await argon2.verify(user.passwordHash, parsed.currentPassword);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }

    const newHash = await argon2.hash(parsed.newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });

    await recordActivity({
      category: 'auth',
      severity: 'info',
      action: 'password_changed',
      message: 'Owner account password updated',
      notify: { title: 'Password Updated' },
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/totp/setup', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const secret = generateTotpSecret();
    const encrypted = encryptText(secret);
    const otpauthUri = buildTotpUri(secret, user.email);
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 220,
      margin: 2,
      color: { dark: '#0B0D12', light: '#F1F4F9' },
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        totpSecretEncrypted: encrypted,
        totpEnabled: false,
      },
    });

    res.json({
      secret,
      otpauthUri,
      qrCodeDataUrl,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/totp/verify', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = totpVerifySchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user || !user.totpSecretEncrypted) {
      res.status(400).json({ error: 'TOTP setup has not been initiated' });
      return;
    }

    const secret = decryptText(user.totpSecretEncrypted);
    if (!verifyTotp(secret, parsed.code)) {
      res.status(400).json({ error: 'Invalid verification code' });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { totpEnabled: true },
    });

    await recordActivity({
      category: 'auth',
      severity: 'success',
      action: 'totp_enabled',
      message: 'Two-factor authentication (TOTP) enabled',
      notify: { title: '2FA Enabled' },
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/totp/disable', requireAuth, requireCsrf, async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = totpVerifySchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user || !user.totpEnabled || !user.totpSecretEncrypted) {
      res.status(400).json({ error: 'TOTP is not enabled' });
      return;
    }

    const secret = decryptText(user.totpSecretEncrypted);
    if (!verifyTotp(secret, parsed.code)) {
      res.status(400).json({ error: 'Invalid verification code' });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { totpEnabled: false, totpSecretEncrypted: null },
    });

    await recordActivity({
      category: 'auth',
      severity: 'warning',
      action: 'totp_disabled',
      message: 'Two-factor authentication (TOTP) disabled',
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;

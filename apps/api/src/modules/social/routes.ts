import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { decryptText, encryptText } from '../../lib/crypto.js';
import { generateCurrentTotp } from '../../lib/totp.js';
import { recordActivity } from '../../lib/activity.js';
import { requireAuth, requireCsrf } from '../../middleware/auth.js';
import { AppError } from '../../middleware/error.js';

const router = Router();

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';

router.get('/accounts', requireAuth, async (_req, res, next) => {
  try {
    const rows = await prisma.socialAccount.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        platform: true,
        name: true,
        handle: true,
        pageOrIgId: true,
        encryptedToken: true,
        status: true,
        lastError: true,
        createdAt: true,
      },
    });
    const accounts = rows.map(({ encryptedToken, ...rest }) => {
      let phoneNumber = '';
      let hasPassword = false;
      let hasCookie = false;
      let hasBackup = false;
      let hasTotp = false;
      if (rest.status === 'vault') {
        try {
          const parsed = JSON.parse(decryptText(encryptedToken)) as {
            phoneNumber?: string;
            password?: string;
            cookieNote?: string;
            totpSecret?: string;
            backupCodes?: string;
          };
          if (parsed && typeof parsed === 'object') {
            phoneNumber = parsed.phoneNumber || '';
            hasPassword = Boolean(parsed.password);
            hasCookie = Boolean(parsed.cookieNote);
            hasBackup = Boolean(parsed.backupCodes);
            hasTotp = Boolean(parsed.totpSecret);
          }
        } catch {
          hasPassword = Boolean(encryptedToken);
        }
      }
      return {
        ...rest,
        phoneNumber,
        hasPassword,
        hasCookie,
        hasBackup,
        hasTotp,
      };
    });
    res.json({ accounts });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = z
      .object({
        platform: z.enum(['instagram', 'facebook']),
        mode: z.enum(['vault', 'graph']).default('vault'),
        name: z.string().trim().min(1).max(64),
        handle: z.string().trim().max(128).optional(),
        phoneNumber: z.string().trim().max(40).optional(),
        password: z.string().max(256).optional(),
        cookieNote: z.string().max(16_384).optional(),
        totpSecret: z.string().max(256).optional(),
        backupCodes: z.string().max(4096).optional(),
        pageOrIgId: z.string().trim().max(128).optional(),
        accessToken: z.string().trim().optional(),
      })
      .parse(req.body);

    if (parsed.mode === 'vault') {
      if (!parsed.handle || (!parsed.password && !parsed.cookieNote && !parsed.totpSecret && !parsed.phoneNumber)) {
        throw new AppError(400, 'Username/email and at least one credential or 2FA secret are required');
      }
      if (parsed.totpSecret) {
        try {
          generateCurrentTotp(parsed.totpSecret);
        } catch {
          throw new AppError(400, 'Invalid Base32 2FA secret key');
        }
      }
      const payload = JSON.stringify({
        phoneNumber: parsed.phoneNumber || '',
        password: parsed.password || '',
        cookieNote: parsed.cookieNote || '',
        totpSecret: parsed.totpSecret || '',
        backupCodes: parsed.backupCodes || '',
      });
      const account = await prisma.socialAccount.create({
        data: {
          platform: parsed.platform,
          name: parsed.name,
          handle: parsed.handle,
          pageOrIgId: 'vault',
          encryptedToken: encryptText(payload),
          status: 'vault',
        },
        select: {
          id: true,
          platform: true,
          name: true,
          handle: true,
          pageOrIgId: true,
          status: true,
          lastError: true,
          createdAt: true,
        },
      });
      res.status(201).json({ account });
      return;
    }

    if (!parsed.pageOrIgId || !parsed.accessToken) {
      throw new AppError(400, 'Page/IG ID and Access Token are required');
    }

    const verifyRes = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(parsed.pageOrIgId)}?fields=id,name,username&access_token=${encodeURIComponent(
        parsed.accessToken,
      )}`,
      { signal: AbortSignal.timeout(8000) },
    );

    if (!verifyRes.ok) {
      const errData = (await verifyRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new AppError(
        400,
        errData.error?.message || `Meta Graph API rejected token (HTTP ${verifyRes.status})`,
      );
    }

    const meta = (await verifyRes.json()) as { username?: string; name?: string };
    const account = await prisma.socialAccount.create({
      data: {
        platform: parsed.platform,
        name: parsed.name || meta.name || parsed.platform,
        handle: meta.username ? `@${meta.username}` : null,
        pageOrIgId: parsed.pageOrIgId,
        encryptedToken: encryptText(parsed.accessToken),
        status: 'connected',
      },
      select: {
        id: true,
        platform: true,
        name: true,
        handle: true,
        pageOrIgId: true,
        status: true,
        lastError: true,
        createdAt: true,
      },
    });

    await recordActivity({
      category: 'system',
      severity: 'success',
      action: 'social_connected',
      message: `Connected ${account.platform} account "${account.name}" via Meta Graph API`,
    });

    res.status(201).json({ account });
  } catch (err) {
    next(err);
  }
});

router.patch('/accounts/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.socialAccount.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Social account not found');

    const parsed = z
      .object({
        platform: z.enum(['instagram', 'facebook']).optional(),
        name: z.string().trim().min(1).max(64).optional(),
        handle: z.string().trim().max(128).optional(),
        phoneNumber: z.string().trim().max(40).optional(),
        password: z.string().max(256).optional(),
        cookieNote: z.string().max(16_384).optional(),
        totpSecret: z.string().max(256).optional(),
        backupCodes: z.string().max(4096).optional(),
      })
      .parse(req.body);

    if (parsed.totpSecret) {
      try {
        generateCurrentTotp(parsed.totpSecret);
      } catch {
        throw new AppError(400, 'Invalid Base32 2FA secret key');
      }
    }

    let prev = {
      phoneNumber: '',
      password: '',
      cookieNote: '',
      totpSecret: '',
      backupCodes: '',
    };
    try {
      const raw = decryptText(existing.encryptedToken);
      const obj = JSON.parse(raw) as Partial<typeof prev>;
      if (obj && typeof obj === 'object') {
        prev = { ...prev, ...obj };
      } else {
        prev.password = raw;
      }
    } catch {
      // ignore
    }

    const updatedPayload = JSON.stringify({
      phoneNumber: parsed.phoneNumber !== undefined ? parsed.phoneNumber : prev.phoneNumber,
      password: parsed.password !== undefined ? parsed.password : prev.password,
      cookieNote: parsed.cookieNote !== undefined ? parsed.cookieNote : prev.cookieNote,
      totpSecret: parsed.totpSecret !== undefined ? parsed.totpSecret : prev.totpSecret,
      backupCodes: parsed.backupCodes !== undefined ? parsed.backupCodes : prev.backupCodes,
    });

    const updated = await prisma.socialAccount.update({
      where: { id },
      data: {
        platform: parsed.platform ?? existing.platform,
        name: parsed.name ?? existing.name,
        handle: parsed.handle !== undefined ? parsed.handle : existing.handle,
        encryptedToken: existing.status === 'vault' ? encryptText(updatedPayload) : existing.encryptedToken,
      },
      select: {
        id: true,
        platform: true,
        name: true,
        handle: true,
        pageOrIgId: true,
        status: true,
        lastError: true,
        createdAt: true,
      },
    });

    res.json({ account: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/reveal', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.socialAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Social account not found');
    const raw = decryptText(account.encryptedToken);
    let phoneNumber = '';
    let secret = raw;
    let cookieNote = '';
    let totpSecret = '';
    let hasTotp = false;
    let backupCodes = '';
    try {
      const parsed = JSON.parse(raw) as {
        phoneNumber?: string;
        password?: string;
        cookieNote?: string;
        totpSecret?: string;
        backupCodes?: string;
      };
      if (
        parsed &&
        typeof parsed === 'object' &&
        ('password' in parsed || 'cookieNote' in parsed || 'totpSecret' in parsed || 'phoneNumber' in parsed)
      ) {
        phoneNumber = parsed.phoneNumber || '';
        secret = parsed.password || '';
        cookieNote = parsed.cookieNote || '';
        totpSecret = parsed.totpSecret || '';
        hasTotp = Boolean(parsed.totpSecret);
        backupCodes = parsed.backupCodes || '';
      }
    } catch {
      // legacy plain-string secret
    }
    res.json({
      handle: account.handle,
      phoneNumber,
      secret,
      cookieNote,
      totpSecret,
      hasTotp,
      backupCodes,
    });
  } catch (err) {
    next(err);
  }
});

async function handleGetTotp(
  req: { params: { id?: string } },
  res: { json: (body: unknown) => void },
  next: (err: unknown) => void,
) {
  try {
    const account = await prisma.socialAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Social account not found');
    const raw = decryptText(account.encryptedToken);
    let totpSecret = '';
    try {
      const parsed = JSON.parse(raw) as { totpSecret?: string };
      totpSecret = parsed.totpSecret || '';
    } catch {
      totpSecret = '';
    }
    if (!totpSecret) {
      throw new AppError(404, 'No 2FA secret configured for this account');
    }
    res.json(generateCurrentTotp(totpSecret));
  } catch (err) {
    next(err);
  }
}

router.get('/accounts/:id/totp', requireAuth, handleGetTotp);
router.post('/accounts/:id/totp', requireAuth, requireCsrf, handleGetTotp);

router.delete('/accounts/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    await prisma.socialAccount.delete({ where: { id: String(req.params.id) } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/conversations', requireAuth, async (req, res, next) => {
  try {
    const account = await prisma.socialAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Social account not found');

    const token = decryptText(account.encryptedToken);
    const platformParam = account.platform === 'instagram' ? '&platform=instagram' : '';
    const r = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(account.pageOrIgId)}/conversations?fields=id,updated_time,participants${platformParam}&access_token=${encodeURIComponent(
        token,
      )}`,
      { signal: AbortSignal.timeout(8000) },
    );

    if (!r.ok) {
      const errData = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new AppError(502, errData.error?.message || `Graph API returned ${r.status}`);
    }

    const data = (await r.json()) as {
      data?: Array<{
        id: string;
        updated_time?: string;
        participants?: { data?: Array<{ id: string; name?: string; username?: string }> };
      }>;
    };

    const conversations = (data.data ?? []).map((c) => {
      const other = c.participants?.data?.find((p) => p.id !== account.pageOrIgId);
      return {
        id: c.id,
        name: other?.name || other?.username || c.id,
        recipientId: other?.id || null,
        updatedAt: c.updated_time || null,
      };
    });

    res.json({ conversations });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/conversations/:convId/messages', requireAuth, async (req, res, next) => {
  try {
    const account = await prisma.socialAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Social account not found');

    const token = decryptText(account.encryptedToken);
    const r = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(String(req.params.convId))}?fields=messages{id,message,from,created_time,attachments{mime_type,file_url,image_data,video_data}}&access_token=${encodeURIComponent(
        token,
      )}`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (!r.ok) {
      throw new AppError(502, `Graph API returned ${r.status}`);
    }
    const data = (await r.json()) as {
      messages?: {
        data?: Array<{
          id: string;
          message?: string;
          from?: { id: string; name?: string };
          created_time: string;
          attachments?: {
            data?: Array<{
              mime_type?: string;
              file_url?: string;
              image_data?: { url?: string };
              video_data?: { url?: string };
            }>;
          };
        }>;
      };
    };

    const messages = (data.messages?.data ?? [])
      .map((m) => {
        const attachments = (m.attachments?.data ?? [])
          .map((att) => {
            const url = att.image_data?.url || att.video_data?.url || att.file_url || '';
            if (!url) return null;
            const mime = att.mime_type || '';
            const type =
              att.video_data?.url || mime.startsWith('video/')
                ? 'video'
                : att.image_data?.url || mime.startsWith('image/')
                  ? 'image'
                  : 'file';
            return { type, url };
          })
          .filter((a): a is { type: 'image' | 'video' | 'file'; url: string } => a !== null);

        return {
          id: m.id,
          fromMe: m.from?.id === account.pageOrIgId,
          senderName: m.from?.name || null,
          body: m.message || (attachments.length > 0 ? '' : '[Attachment]'),
          attachments,
          timestamp: m.created_time,
        };
      })
      .reverse();

    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/send', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.socialAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Social account not found');

    const { recipientId, text } = z
      .object({
        recipientId: z.string().min(1),
        text: z.string().trim().min(1).max(2000),
      })
      .parse(req.body);

    const token = decryptText(account.encryptedToken);
    const r = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(account.pageOrIgId)}/messages?access_token=${encodeURIComponent(
        token,
      )}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          recipient: { id: recipientId },
          message: { text },
        }),
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!r.ok) {
      const errData = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new AppError(502, errData.error?.message || `Graph API send failed (${r.status})`);
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;

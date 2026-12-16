import { Router } from 'express';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { decryptText, encryptText } from '../../lib/crypto.js';
import { recordActivity } from '../../lib/activity.js';
import { requireAuth, requireCsrf } from '../../middleware/auth.js';
import { AppError } from '../../middleware/error.js';

const router = Router();

const MAIL_PRESETS: Record<
  string,
  { imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }
> = {
  gmail: { imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 465 },
  outlook: {
    imapHost: 'outlook.office365.com',
    imapPort: 993,
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
  },
  hotmail: {
    imapHost: 'outlook.office365.com',
    imapPort: 993,
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
  },
  yahoo: {
    imapHost: 'imap.mail.yahoo.com',
    imapPort: 993,
    smtpHost: 'smtp.mail.yahoo.com',
    smtpPort: 465,
  },
  icloud: {
    imapHost: 'imap.mail.me.com',
    imapPort: 993,
    smtpHost: 'smtp.mail.me.com',
    smtpPort: 587,
  },
};

const createMailSchema = z.object({
  name: z.string().trim().min(1).max(64),
  provider: z.enum(['gmail', 'outlook', 'hotmail', 'yahoo', 'icloud', 'custom']),
  email: z.string().email(),
  password: z.string().min(1),
  imapHost: z.string().optional(),
  imapPort: z.coerce.number().int().positive().optional(),
  smtpHost: z.string().optional(),
  smtpPort: z.coerce.number().int().positive().optional(),
});

function createImapClient(acc: {
  email: string;
  imapHost: string;
  imapPort: number;
  encryptedPassword: string;
}) {
  return new ImapFlow({
    host: acc.imapHost,
    port: acc.imapPort,
    secure: acc.imapPort === 993,
    auth: {
      user: acc.email,
      pass: decryptText(acc.encryptedPassword),
    },
    logger: false,
  });
}

router.get('/accounts', requireAuth, async (_req, res, next) => {
  try {
    const accounts = await prisma.mailAccount.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        provider: true,
        email: true,
        imapHost: true,
        imapPort: true,
        smtpHost: true,
        smtpPort: true,
        status: true,
        lastCheckedAt: true,
        lastError: true,
        createdAt: true,
      },
    });
    res.json({ accounts });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = createMailSchema.parse(req.body);
    const preset = MAIL_PRESETS[parsed.provider];
    const imapHost = parsed.imapHost || preset?.imapHost;
    const imapPort = parsed.imapPort || preset?.imapPort || 993;
    const smtpHost = parsed.smtpHost || preset?.smtpHost;
    const smtpPort = parsed.smtpPort || preset?.smtpPort || 465;

    if (!imapHost || !smtpHost) {
      throw new AppError(400, 'IMAP and SMTP host are required for custom mail servers');
    }

    const encryptedPassword = encryptText(parsed.password);
    const client = createImapClient({
      email: parsed.email,
      imapHost,
      imapPort,
      encryptedPassword,
    });

    try {
      await client.connect();
      await client.logout();
    } catch (err) {
      throw new AppError(
        400,
        `IMAP login failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const account = await prisma.mailAccount.create({
      data: {
        name: parsed.name,
        provider: parsed.provider,
        email: parsed.email,
        imapHost,
        imapPort,
        smtpHost,
        smtpPort,
        encryptedPassword,
        status: 'connected',
        lastCheckedAt: new Date(),
      },
      select: {
        id: true,
        name: true,
        provider: true,
        email: true,
        imapHost: true,
        imapPort: true,
        smtpHost: true,
        smtpPort: true,
        status: true,
        lastCheckedAt: true,
        lastError: true,
        createdAt: true,
      },
    });

    await recordActivity({
      category: 'system',
      severity: 'success',
      action: 'mail_account_added',
      message: `Connected mail account ${account.email} (${account.provider})`,
    });

    res.status(201).json({ account });
  } catch (err) {
    next(err);
  }
});

router.delete('/accounts/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    await prisma.mailAccount.delete({ where: { id: String(req.params.id) } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/messages', requireAuth, async (req, res, next) => {
  try {
    const account = await prisma.mailAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Mail account not found');

    const folder = typeof req.query.folder === 'string' ? req.query.folder : 'INBOX';
    const limit = Math.min(Number(req.query.limit) || 25, 50);

    const client = createImapClient(account);
    const messages: Array<{
      uid: number;
      subject: string;
      from: string;
      to: string;
      date: string | null;
      seen: boolean;
    }> = [];

    try {
      await client.connect();
      const lock = await client.getMailboxLock(folder);
      try {
        const total = client.mailbox ? client.mailbox.exists : 0;
        if (total > 0) {
          const start = Math.max(1, total - limit + 1);
          for await (const msg of client.fetch(`${start}:*`, {
            uid: true,
            flags: true,
            envelope: true,
          })) {
            const fromAddr = msg.envelope?.from?.[0];
            const toAddr = msg.envelope?.to?.[0];
            messages.push({
              uid: msg.uid,
              subject: msg.envelope?.subject || '(No Subject)',
              from: fromAddr?.name
                ? `${fromAddr.name} <${fromAddr.address}>`
                : fromAddr?.address || 'Unknown',
              to: toAddr?.address || account.email,
              date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : null,
              seen: msg.flags?.has('\\Seen') ?? false,
            });
          }
        }
      } finally {
        lock.release();
      }
      await client.logout();

      await prisma.mailAccount.update({
        where: { id: account.id },
        data: { status: 'connected', lastCheckedAt: new Date(), lastError: null },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await prisma.mailAccount
        .update({ where: { id: account.id }, data: { status: 'error', lastError: msg } })
        .catch(() => {});
      throw new AppError(502, `Failed to fetch mailbox: ${msg}`);
    }

    res.json({ messages: messages.reverse() });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/messages/:uid', requireAuth, async (req, res, next) => {
  try {
    const account = await prisma.mailAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Mail account not found');

    const folder = typeof req.query.folder === 'string' ? req.query.folder : 'INBOX';
    const uid = Number(req.params.uid);
    if (!Number.isInteger(uid) || uid <= 0) throw new AppError(400, 'Invalid UID');

    const client = createImapClient(account);
    let rawText = '';

    try {
      await client.connect();
      const lock = await client.getMailboxLock(folder);
      try {
        const downloaded = await client.download(String(uid), undefined, { uid: true });
        const chunks: Buffer[] = [];
        if (downloaded?.content) {
          for await (const chunk of downloaded.content) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
        }
        rawText = Buffer.concat(chunks).toString('utf8');
      } finally {
        lock.release();
      }
      await client.logout();
    } catch (err) {
      throw new AppError(502, `Failed to read email: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Extract readable body after MIME headers
    const splitIdx = rawText.search(/\r?\n\r?\n/);
    const body = splitIdx !== -1 ? rawText.slice(splitIdx + 2).trim() : rawText;

    res.json({ uid, body: body.slice(0, 50_000) });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/send', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.mailAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Mail account not found');

    const { to, subject, text } = z
      .object({
        to: z.string().email(),
        subject: z.string().min(1).max(300),
        text: z.string().min(1).max(50_000),
      })
      .parse(req.body);

    const transporter = nodemailer.createTransport({
      host: account.smtpHost,
      port: account.smtpPort,
      secure: account.smtpPort === 465,
      auth: {
        user: account.email,
        pass: decryptText(account.encryptedPassword),
      },
    });

    const info = await transporter.sendMail({
      from: `${account.name} <${account.email}>`,
      to,
      subject,
      text,
    });

    await recordActivity({
      category: 'system',
      severity: 'info',
      action: 'mail_sent',
      message: `Sent email from ${account.email} to ${to}`,
    });

    res.json({ ok: true, messageId: info.messageId });
  } catch (err) {
    next(err);
  }
});

export default router;

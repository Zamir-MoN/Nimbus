import { Router } from 'express';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { decryptText, encryptText } from '../../lib/crypto.js';
import { generateCurrentTotp } from '../../lib/totp.js';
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
  mode: z.enum(['imap', 'vault', 'oauth']).default('imap'),
  name: z.string().trim().min(1).max(64),
  provider: z.enum(['gmail', 'outlook', 'hotmail', 'yahoo', 'icloud', 'custom']),
  email: z.string().email(),
  password: z.string().optional().default(''),
  phoneNumber: z.string().trim().max(40).optional(),
  recoveryEmail: z.string().trim().max(256).optional(),
  clientId: z.string().trim().max(256).optional(),
  refreshToken: z.string().trim().max(4096).optional(),
  totpSecret: z.string().max(256).optional(),
  backupCodes: z.string().max(4096).optional(),
  webUrl: z.string().max(512).optional(),
  imapHost: z.string().optional(),
  imapPort: z.coerce.number().int().positive().optional(),
  smtpHost: z.string().optional(),
  smtpPort: z.coerce.number().int().positive().optional(),
});

interface MailSecretPayload {
  password?: string;
  phoneNumber?: string;
  recoveryEmail?: string;
  clientId?: string;
  refreshToken?: string;
  totpSecret?: string;
  backupCodes?: string;
  webUrl?: string;
}

function parseMailSecrets(encrypted: string): MailSecretPayload {
  const raw = decryptText(encrypted);
  try {
    const parsed = JSON.parse(raw) as MailSecretPayload;
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch {
    // legacy plain string password
  }
  return { password: raw };
}

async function refreshMicrosoftGraphToken(clientId: string, refreshToken: string) {
  const res = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      scope: 'https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/Mail.Send offline_access',
    }),
    signal: AbortSignal.timeout(12_000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new AppError(
      400,
      data.error_description || data.error || `Microsoft OAuth2 refresh failed (HTTP ${res.status})`,
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
  };
}

function sanitizeEmailHtml(html: string): string {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  if (/<head[\s>]/i.test(cleaned)) {
    return cleaned.replace(/<head([^>]*)>/i, '<head$1><base target="_blank" />');
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank" /><style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:16px;color:#111827;background:#ffffff;line-height:1.5;word-break:break-word;}img{max-width:100%;height:auto;}</style></head><body>${cleaned}</body></html>`;
}

function decodeQuotedPrintable(input: string): string {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (
      unfolded[i] === '=' &&
      i + 2 < unfolded.length &&
      /^[0-9a-fA-F]{2}$/.test(unfolded.slice(i + 1, i + 3))
    ) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = unfolded.charCodeAt(i);
      if (code < 128) {
        bytes.push(code);
      } else {
        for (const b of Buffer.from(unfolded[i], 'utf8')) bytes.push(b);
      }
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function decodeMimeTransfer(body: string, encoding: string): string {
  const enc = encoding.trim().toLowerCase();
  if (enc === 'base64') {
    const clean = body.replace(/\s+/g, '');
    return Buffer.from(clean, 'base64').toString('utf8');
  }
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }
  return body;
}

function extractMimeParts(rawMime: string): { text: string; html: string } {
  const sepMatch = rawMime.match(/\r?\n\r?\n/);
  if (!sepMatch || sepMatch.index === undefined) {
    return { text: rawMime.trim(), html: '' };
  }

  const rawHeaders = rawMime.slice(0, sepMatch.index);
  const rawBody = rawMime.slice(sepMatch.index + sepMatch[0].length);
  const unfoldedHeaders = rawHeaders.replace(/\r?\n[ \t]+/g, ' ');

  const ctMatch = unfoldedHeaders.match(/^content-type:\s*([^\r\n]+)/im);
  const cteMatch = unfoldedHeaders.match(/^content-transfer-encoding:\s*([^\r\n]+)/im);
  const contentType = (ctMatch?.[1] || 'text/plain').toLowerCase();
  const encoding = cteMatch?.[1] || '';

  if (contentType.includes('multipart/')) {
    const boundaryMatch = ctMatch?.[1].match(/boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
    const boundary = boundaryMatch?.[1] || boundaryMatch?.[2];
    if (boundary) {
      const parts = rawBody.split(`--${boundary}`);
      let text = '';
      let html = '';
      for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed || trimmed === '--' || trimmed.startsWith('--')) continue;
        const sub = extractMimeParts(part.replace(/^\r?\n/, ''));
        if (sub.text && !text) text = sub.text;
        if (sub.html && !html) html = sub.html;
      }
      return { text, html };
    }
  }

  const decoded = decodeMimeTransfer(rawBody, encoding).trim();
  if (contentType.includes('text/html')) {
    return { text: '', html: decoded };
  }
  if (contentType.includes('text/plain')) {
    return { text: decoded, html: '' };
  }
  return { text: '', html: '' };
}

function stripHtmlToReadable(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/(p|div|tr|li|h[1-6]|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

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
      pass: parseMailSecrets(acc.encryptedPassword).password || decryptText(acc.encryptedPassword),
    },
    logger: false,
  });
}

router.get('/accounts', requireAuth, async (_req, res, next) => {
  try {
    const rows = await prisma.mailAccount.findMany({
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
        encryptedPassword: true,
        status: true,
        lastCheckedAt: true,
        lastError: true,
        createdAt: true,
      },
    });
    const accounts = rows.map(({ encryptedPassword, ...rest }) => {
      let phoneNumber = '';
      let recoveryEmail = '';
      let hasPassword = false;
      let hasBackup = false;
      let hasTotp = false;
      let webUrl = '';
      if (rest.status === 'vault' || rest.status === 'oauth') {
        try {
          const parsed = parseMailSecrets(encryptedPassword);
          phoneNumber = parsed.phoneNumber || '';
          recoveryEmail = parsed.recoveryEmail || '';
          hasPassword = Boolean(parsed.password);
          hasBackup = Boolean(parsed.backupCodes);
          hasTotp = Boolean(parsed.totpSecret);
          webUrl = parsed.webUrl || '';
        } catch {
          hasPassword = Boolean(encryptedPassword);
        }
      }
      return {
        ...rest,
        phoneNumber,
        recoveryEmail,
        hasPassword,
        hasBackup,
        hasTotp,
        webUrl,
      };
    });
    res.json({ accounts });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = createMailSchema.parse(req.body);

    if (parsed.totpSecret) {
      try {
        generateCurrentTotp(parsed.totpSecret);
      } catch {
        throw new AppError(400, 'Invalid Base32 2FA secret key');
      }
    }

    if (parsed.mode === 'oauth') {
      if (!parsed.clientId || !parsed.refreshToken) {
        throw new AppError(400, 'Client ID and Refresh Token are required for Outlook OAuth2');
      }
      const tokenResult = await refreshMicrosoftGraphToken(parsed.clientId, parsed.refreshToken);
      const oauthPayload: MailSecretPayload = {
        password: parsed.password || '',
        phoneNumber: parsed.phoneNumber || '',
        recoveryEmail: parsed.recoveryEmail || '',
        clientId: parsed.clientId,
        refreshToken: tokenResult.refreshToken,
        totpSecret: parsed.totpSecret || '',
        backupCodes: parsed.backupCodes || '',
        webUrl: parsed.webUrl || 'https://outlook.live.com/mail/',
      };

      const account = await prisma.mailAccount.create({
        data: {
          name: parsed.name,
          provider: parsed.provider,
          email: parsed.email,
          imapHost: 'graph.microsoft.com',
          imapPort: 443,
          smtpHost: 'graph.microsoft.com',
          smtpPort: 443,
          encryptedPassword: encryptText(JSON.stringify(oauthPayload)),
          status: 'oauth',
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
        message: `Connected Outlook OAuth2 mailbox ${account.email}`,
      });

      res.status(201).json({ account });
      return;
    }

    if (parsed.mode === 'vault') {
      const vaultPayload: MailSecretPayload = {
        password: parsed.password || '',
        phoneNumber: parsed.phoneNumber || '',
        recoveryEmail: parsed.recoveryEmail || '',
        totpSecret: parsed.totpSecret || '',
        backupCodes: parsed.backupCodes || '',
        webUrl: parsed.webUrl || '',
      };
      const account = await prisma.mailAccount.create({
        data: {
          name: parsed.name,
          provider: parsed.provider,
          email: parsed.email,
          imapHost: 'vault',
          imapPort: 993,
          smtpHost: 'vault',
          smtpPort: 587,
          encryptedPassword: encryptText(JSON.stringify(vaultPayload)),
          status: 'vault',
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
      res.status(201).json({ account });
      return;
    }

    if (!parsed.password) {
      throw new AppError(400, 'App Password is required for IMAP connection');
    }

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
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('login is disabled')) {
        throw new AppError(
          400,
          'Microsoft disabled IMAP passwords for Outlook/Hotmail. Use "Outlook OAuth2" (with Client ID & Refresh Token) or "Vault & Open".',
        );
      }
      throw new AppError(400, `IMAP login failed: ${msg}`);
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

router.patch('/accounts/:id', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.mailAccount.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Mail account not found');

    const parsed = z
      .object({
        name: z.string().trim().min(1).max(64).optional(),
        provider: z.enum(['gmail', 'outlook', 'hotmail', 'yahoo', 'icloud', 'custom']).optional(),
        email: z.string().email().optional(),
        phoneNumber: z.string().trim().max(40).optional(),
        recoveryEmail: z.string().trim().max(256).optional(),
        clientId: z.string().trim().max(256).optional(),
        refreshToken: z.string().trim().max(4096).optional(),
        password: z.string().max(256).optional(),
        totpSecret: z.string().max(256).optional(),
        backupCodes: z.string().max(4096).optional(),
        webUrl: z.string().max(512).optional(),
      })
      .parse(req.body);

    if (parsed.totpSecret) {
      try {
        generateCurrentTotp(parsed.totpSecret);
      } catch {
        throw new AppError(400, 'Invalid Base32 2FA secret key');
      }
    }

    const prev = parseMailSecrets(existing.encryptedPassword);
    const updatedPayload: MailSecretPayload = {
      password: parsed.password !== undefined ? parsed.password : prev.password || '',
      phoneNumber: parsed.phoneNumber !== undefined ? parsed.phoneNumber : prev.phoneNumber || '',
      recoveryEmail: parsed.recoveryEmail !== undefined ? parsed.recoveryEmail : prev.recoveryEmail || '',
      clientId: parsed.clientId !== undefined ? parsed.clientId : prev.clientId || '',
      refreshToken: parsed.refreshToken !== undefined ? parsed.refreshToken : prev.refreshToken || '',
      totpSecret: parsed.totpSecret !== undefined ? parsed.totpSecret : prev.totpSecret || '',
      backupCodes: parsed.backupCodes !== undefined ? parsed.backupCodes : prev.backupCodes || '',
      webUrl: parsed.webUrl !== undefined ? parsed.webUrl : prev.webUrl || '',
    };

    const updated = await prisma.mailAccount.update({
      where: { id },
      data: {
        name: parsed.name ?? existing.name,
        provider: parsed.provider ?? existing.provider,
        email: parsed.email ?? existing.email,
        encryptedPassword:
          existing.status === 'vault' || existing.status === 'oauth'
            ? encryptText(JSON.stringify(updatedPayload))
            : existing.encryptedPassword,
      },
      select: {
        id: true,
        name: true,
        provider: true,
        email: true,
        status: true,
      },
    });
    res.json({ account: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/accounts/:id/reveal', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const account = await prisma.mailAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Mail account not found');
    const parsed = parseMailSecrets(account.encryptedPassword);
    res.json({
      email: account.email,
      phoneNumber: parsed.phoneNumber || '',
      recoveryEmail: parsed.recoveryEmail || '',
      clientId: parsed.clientId || '',
      refreshToken: parsed.refreshToken || '',
      password: parsed.password || '',
      totpSecret: parsed.totpSecret || '',
      backupCodes: parsed.backupCodes || '',
      webUrl: parsed.webUrl || '',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/accounts/:id/totp', requireAuth, async (req, res, next) => {
  try {
    const account = await prisma.mailAccount.findUnique({ where: { id: String(req.params.id) } });
    if (!account) throw new AppError(404, 'Mail account not found');
    const parsed = parseMailSecrets(account.encryptedPassword);
    if (!parsed.totpSecret) {
      throw new AppError(404, 'No 2FA secret configured for this mailbox');
    }
    res.json(generateCurrentTotp(parsed.totpSecret));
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

    if (account.status === 'oauth') {
      const secrets = parseMailSecrets(account.encryptedPassword);
      if (!secrets.clientId || !secrets.refreshToken) {
        throw new AppError(400, 'Missing OAuth2 Client ID or Refresh Token');
      }
      const { accessToken, refreshToken: rotatedToken } = await refreshMicrosoftGraphToken(
        secrets.clientId,
        secrets.refreshToken,
      );

      if (rotatedToken && rotatedToken !== secrets.refreshToken) {
        await prisma.mailAccount
          .update({
            where: { id: account.id },
            data: {
              encryptedPassword: encryptText(JSON.stringify({ ...secrets, refreshToken: rotatedToken })),
            },
          })
          .catch(() => {});
      }

      const graphFolder =
        folder === 'Sent' ? 'sentitems' : folder === 'Junk' ? 'junkemail' : 'inbox';

      const graphRes = await fetch(
        `https://graph.microsoft.com/v1.0/me/mailFolders/${graphFolder}/messages?$top=${limit}&$orderby=receivedDateTime desc&$select=id,subject,from,toRecipients,receivedDateTime,isRead,bodyPreview`,
        {
          headers: { authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(12_000),
        },
      );
      if (!graphRes.ok) {
        const errText = await graphRes.text();
        throw new AppError(502, `Outlook Graph error (${graphRes.status}): ${errText.slice(0, 200)}`);
      }
      const graphData = (await graphRes.json()) as {
        value?: Array<{
          id: string;
          subject?: string;
          from?: { emailAddress?: { name?: string; address?: string } };
          toRecipients?: Array<{ emailAddress?: { address?: string } }>;
          receivedDateTime?: string;
          isRead?: boolean;
          bodyPreview?: string;
        }>;
      };

      await prisma.mailAccount
        .update({
          where: { id: account.id },
          data: { lastCheckedAt: new Date(), lastError: null },
        })
        .catch(() => {});

      res.json({
        messages: (graphData.value ?? []).map((m) => ({
          uid: m.id,
          subject: m.subject || '(No Subject)',
          from: m.from?.emailAddress?.name
            ? `${m.from.emailAddress.name} <${m.from.emailAddress.address || ''}>`
            : m.from?.emailAddress?.address || 'Unknown',
          to: m.toRecipients?.[0]?.emailAddress?.address || account.email,
          date: m.receivedDateTime || null,
          seen: Boolean(m.isRead),
          preview: m.bodyPreview || '',
        })),
      });
      return;
    }

    const client = createImapClient(account);
    const messages: Array<{
      uid: string;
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
              uid: String(msg.uid),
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
    const rawUid = decodeURIComponent(String(req.params.uid));

    if (account.status === 'oauth') {
      const secrets = parseMailSecrets(account.encryptedPassword);
      if (!secrets.clientId || !secrets.refreshToken) {
        throw new AppError(400, 'Missing OAuth2 Client ID or Refresh Token');
      }
      const { accessToken } = await refreshMicrosoftGraphToken(secrets.clientId, secrets.refreshToken);
      const msgRes = await fetch(
        `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(rawUid)}?$select=id,subject,body,bodyPreview`,
        {
          headers: { authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(12_000),
        },
      );
      if (!msgRes.ok) {
        throw new AppError(502, `Failed to read Outlook email (HTTP ${msgRes.status})`);
      }
      const msg = (await msgRes.json()) as {
        body?: { contentType?: string; content?: string };
        bodyPreview?: string;
      };
      const content = msg.body?.content || msg.bodyPreview || '';
      const isHtml = msg.body?.contentType?.toLowerCase() === 'html';
      const textBody = isHtml ? stripHtmlToReadable(content) : content;
      const htmlBody = isHtml ? sanitizeEmailHtml(content) : null;

      res.json({ uid: rawUid, body: textBody.slice(0, 50_000), html: htmlBody });
      return;
    }

    const uid = Number(rawUid);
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

    const { text, html } = extractMimeParts(rawText);
    const cleanText = text || (html ? stripHtmlToReadable(html) : rawText);
    const cleanHtml = html ? sanitizeEmailHtml(html) : null;

    res.json({ uid: String(uid), body: cleanText.slice(0, 50_000), html: cleanHtml });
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

    if (account.status === 'oauth') {
      const secrets = parseMailSecrets(account.encryptedPassword);
      if (!secrets.clientId || !secrets.refreshToken) {
        throw new AppError(400, 'Missing OAuth2 Client ID or Refresh Token');
      }
      const { accessToken } = await refreshMicrosoftGraphToken(secrets.clientId, secrets.refreshToken);
      const sendRes = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            subject,
            body: { contentType: 'Text', content: text },
            toRecipients: [{ emailAddress: { address: to } }],
          },
          saveToSentItems: true,
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!sendRes.ok) {
        const errText = await sendRes.text();
        throw new AppError(502, `Outlook send failed (${sendRes.status}): ${errText.slice(0, 200)}`);
      }
      await recordActivity({
        category: 'system',
        severity: 'info',
        action: 'mail_sent',
        message: `Sent email from ${account.email} to ${to}`,
      });
      res.json({ ok: true });
      return;
    }

    const transporter = nodemailer.createTransport({
      host: account.smtpHost,
      port: account.smtpPort,
      secure: account.smtpPort === 465,
      auth: {
        user: account.email,
        pass: parseMailSecrets(account.encryptedPassword).password || decryptText(account.encryptedPassword),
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

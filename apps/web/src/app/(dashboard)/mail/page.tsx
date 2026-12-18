'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Mail,
  Plus,
  Trash2,
  Send,
  RefreshCw,
  ArrowLeft,
  X,
  Loader2,
  PenSquare,
  Edit3,
  ShieldCheck,
  Copy,
  Check,
  Phone,
  KeyRound,
  FileKey,
  ExternalLink,
  AtSign,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';

interface MailAccount {
  id: string;
  name: string;
  provider: string;
  email: string;
  imapHost: string;
  smtpHost: string;
  status: string;
  lastError: string | null;
  phoneNumber?: string;
  recoveryEmail?: string;
  hasPassword?: boolean;
  hasBackup?: boolean;
  hasTotp?: boolean;
  webUrl?: string;
}

interface MailEnvelope {
  uid: string;
  subject: string;
  from: string;
  to: string;
  date: string | null;
  seen: boolean;
  preview?: string;
}

function getDefaultWebmailUrl(provider: string, customUrl?: string) {
  if (customUrl && customUrl.startsWith('http')) return customUrl;
  switch (provider) {
    case 'outlook':
    case 'hotmail':
      return 'https://outlook.live.com/mail/';
    case 'gmail':
      return 'https://mail.google.com/';
    case 'yahoo':
      return 'https://mail.yahoo.com/';
    case 'icloud':
      return 'https://www.icloud.com/mail';
    default:
      return 'https://outlook.live.com/mail/';
  }
}

export default function MailPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  usePageEntrance(pageRef, []);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [folder, setFolder] = useState<'INBOX' | 'Sent' | 'Junk'>('INBOX');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'rich' | 'text'>('rich');

  // Add / Edit Account Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [mode, setMode] = useState<'oauth' | 'vault' | 'imap'>('oauth');
  const [quickPaste, setQuickPaste] = useState('');
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<'gmail' | 'outlook' | 'hotmail' | 'yahoo' | 'icloud' | 'custom'>('outlook');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [clientId, setClientId] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [password, setPassword] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [backupCodes, setBackupCodes] = useState('');
  const [webUrl, setWebUrl] = useState('');
  const [imapHost, setImapHost] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [saving, setSaving] = useState(false);

  // Live 2FA state
  const [liveTotp, setLiveTotp] = useState<{ code: string; secondsRemaining: number } | null>(null);
  const [totpUnavailable, setTotpUnavailable] = useState(false);

  // Compose Modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [toEmail, setToEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [sending, setSending] = useState(false);

  const accountsQuery = useQuery({
    queryKey: ['mail', 'accounts'],
    queryFn: () => apiFetch<{ accounts: MailAccount[] }>('/api/mail/accounts'),
  });

  const accounts = accountsQuery.data?.accounts ?? [];
  useEffect(() => {
    if (accounts.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !accounts.some((a) => a.id === selectedId)) {
      setSelectedId(accounts[0].id);
    }
  }, [accounts, selectedId]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedId) ?? null,
    [accounts, selectedId],
  );

  const hasLiveInbox = Boolean(activeAccount && activeAccount.status !== 'vault');

  useEffect(() => {
    setLiveTotp(null);
    setTotpUnavailable(false);
    if (!activeAccount || activeAccount.status !== 'vault') return;

    if (activeAccount.hasTotp === false) {
      setTotpUnavailable(true);
      return;
    }

    let cancelled = false;
    async function fetchTotp() {
      if (!activeAccount) return;
      try {
        const res = await apiFetch<{ code: string; secondsRemaining: number }>(
          `/api/mail/accounts/${activeAccount.id}/totp`,
        );
        if (!cancelled) {
          setLiveTotp(res);
          setTotpUnavailable(false);
        }
      } catch {
        if (!cancelled) {
          setTotpUnavailable(true);
        }
      }
    }

    fetchTotp();
    const interval = setInterval(() => {
      setLiveTotp((prev) => {
        if (!prev) return null;
        if (prev.secondsRemaining <= 1) {
          fetchTotp();
          return prev;
        }
        return { ...prev, secondsRemaining: prev.secondsRemaining - 1 };
      });
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeAccount]);

  const messagesQuery = useQuery({
    queryKey: ['mail', 'messages', selectedId, folder],
    queryFn: () =>
      apiFetch<{ messages: MailEnvelope[] }>(
        `/api/mail/accounts/${selectedId}/messages?folder=${encodeURIComponent(folder)}&limit=30`,
      ),
    enabled: Boolean(hasLiveInbox),
  });

  const messages = messagesQuery.data?.messages ?? [];
  const activeEnvelope = useMemo(
    () => messages.find((m) => m.uid === selectedUid) ?? null,
    [messages, selectedUid],
  );

  const bodyQuery = useQuery({
    queryKey: ['mail', 'body', selectedId, folder, selectedUid],
    queryFn: () =>
      apiFetch<{ uid: string; body: string; html?: string | null }>(
        `/api/mail/accounts/${selectedId}/messages/${encodeURIComponent(selectedUid!)}?folder=${encodeURIComponent(folder)}`,
      ),
    enabled: Boolean(hasLiveInbox && selectedUid),
  });

  function applyQuickPaste(raw: string) {
    setQuickPaste(raw);
    const trimmed = raw.trim();
    if (!trimmed) return;

    // Parse key: value lines (user, password, verifyEmail/refreshToken, expiryText/clientId, otherInfo)
    const lines = trimmed.split(/\r?\n/);
    const map: Record<string, string> = {};
    for (const line of lines) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const k = line.slice(0, idx).trim().toLowerCase();
        const v = line.slice(idx + 1).trim();
        if (v) map[k] = v;
      }
    }

    if (map.user || map.email) {
      const parsedEmail = map.user || map.email;
      setEmail(parsedEmail);
      if (!name) setName(parsedEmail.split('@')[0]);
      if (parsedEmail.includes('@hotmail.')) setProvider('hotmail');
      else if (parsedEmail.includes('@outlook.')) setProvider('outlook');
    }
    if (map.password || map.pass) setPassword(map.password || map.pass);
    if (map.verifyemail || map.refreshtoken || map.refresh_token || map.token) {
      setRefreshToken(map.verifyemail || map.refreshtoken || map.refresh_token || map.token);
    }
    if (map.expirytext || map.clientid || map.client_id) {
      setClientId(map.expirytext || map.clientid || map.client_id);
    }
    if (map.otherinfo || map.recovery || map.recoveryemail) {
      setRecoveryEmail(map.otherinfo || map.recovery || map.recoveryemail);
    }

    // Also support delimiter format: email:pass:refreshToken:clientId or pipe-separated
    if (!map.user && !map.email) {
      const sep = trimmed.includes('|') ? '|' : trimmed.includes(':') ? ':' : null;
      if (sep) {
        const parts = trimmed.split(sep).map((p) => p.trim());
        if (parts.length >= 4 && parts[0].includes('@')) {
          setEmail(parts[0]);
          if (!name) setName(parts[0].split('@')[0]);
          setPassword(parts[1]);
          const uuidPart = parts.find((p) => /^[0-9a-f-]{36}$/i.test(p));
          const tokenPart = parts.find((p) => p.startsWith('M.') || p.length > 60);
          if (tokenPart) setRefreshToken(tokenPart);
          if (uuidPart) setClientId(uuidPart);
          if (parts[4] && parts[4].includes('@')) {
            setRecoveryEmail(parts[4]);
          }
        }
      }
    }
  }

  function openAddModal() {
    setErrorMsg(null);
    setEditingId(null);
    setMode('oauth');
    setQuickPaste('');
    setProvider('outlook');
    setName('');
    setEmail('');
    setPhoneNumber('');
    setRecoveryEmail('');
    setClientId('');
    setRefreshToken('');
    setPassword('');
    setTotpSecret('');
    setBackupCodes('');
    setWebUrl('');
    setImapHost('');
    setSmtpHost('');
    setModalOpen(true);
  }

  async function openEditModal(acc: MailAccount) {
    setErrorMsg(null);
    setEditingId(acc.id);
    setMode(acc.status === 'oauth' ? 'oauth' : 'vault');
    setQuickPaste('');
    setProvider(acc.provider as typeof provider);
    setName(acc.name);
    setEmail(acc.email);
    try {
      const res = await apiFetch<{
        phoneNumber?: string;
        recoveryEmail?: string;
        clientId?: string;
        refreshToken?: string;
        password?: string;
        totpSecret?: string;
        backupCodes?: string;
        webUrl?: string;
      }>(`/api/mail/accounts/${acc.id}/reveal`, { method: 'POST' });
      setPhoneNumber(res.phoneNumber || '');
      setRecoveryEmail(res.recoveryEmail || '');
      setClientId(res.clientId || '');
      setRefreshToken(res.refreshToken || '');
      setPassword(res.password || '');
      setTotpSecret(res.totpSecret || '');
      setBackupCodes(res.backupCodes || '');
      setWebUrl(res.webUrl || '');
    } catch {
      setPhoneNumber('');
      setRecoveryEmail('');
      setClientId('');
      setRefreshToken('');
      setPassword('');
      setTotpSecret('');
      setBackupCodes('');
      setWebUrl('');
    }
    setModalOpen(true);
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      if (editingId) {
        await apiFetch(`/api/mail/accounts/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            provider,
            email: email.trim(),
            phoneNumber: phoneNumber.trim(),
            recoveryEmail: recoveryEmail.trim(),
            clientId: clientId.trim(),
            refreshToken: refreshToken.trim(),
            password,
            totpSecret,
            backupCodes,
            webUrl: webUrl.trim(),
          }),
        });
      } else {
        const res = await apiFetch<{ account: MailAccount }>('/api/mail/accounts', {
          method: 'POST',
          body: JSON.stringify(
            mode === 'oauth'
              ? {
                  mode: 'oauth',
                  name: name.trim(),
                  provider,
                  email: email.trim(),
                  password,
                  phoneNumber: phoneNumber.trim(),
                  recoveryEmail: recoveryEmail.trim(),
                  clientId: clientId.trim(),
                  refreshToken: refreshToken.trim(),
                  totpSecret,
                  backupCodes,
                }
              : mode === 'vault'
                ? {
                    mode: 'vault',
                    name: name.trim(),
                    provider,
                    email: email.trim(),
                    phoneNumber: phoneNumber.trim(),
                    recoveryEmail: recoveryEmail.trim(),
                    password,
                    totpSecret,
                    backupCodes,
                    webUrl: webUrl.trim(),
                  }
                : {
                    mode: 'imap',
                    name: name.trim(),
                    provider,
                    email: email.trim(),
                    password,
                    ...(provider === 'custom'
                      ? { imapHost: imapHost.trim(), smtpHost: smtpHost.trim() }
                      : {}),
                  },
          ),
        });
        setSelectedId(res.account.id);
      }
      setModalOpen(false);
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ['mail', 'accounts'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save mail account');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/mail/accounts/${id}`, { method: 'DELETE' });
    setSelectedUid(null);
    if (selectedId === id) setSelectedId(null);
    queryClient.invalidateQueries({ queryKey: ['mail', 'accounts'] });
  }

  async function copyField(
    id: string,
    field: 'email' | 'phoneNumber' | 'recoveryEmail' | 'password' | 'backupCodes',
  ) {
    setErrorMsg(null);
    if (field === 'email') {
      const acc = accounts.find((a) => a.id === id);
      if (!acc?.email) return;
      await navigator.clipboard.writeText(acc.email);
      setCopiedKey(`${id}-email`);
      setTimeout(() => setCopiedKey(null), 1500);
      return;
    }

    const res = await apiFetch<{
      phoneNumber?: string;
      recoveryEmail?: string;
      password?: string;
      backupCodes?: string;
    }>(`/api/mail/accounts/${id}/reveal`, { method: 'POST' });

    const value =
      field === 'phoneNumber'
        ? res.phoneNumber || ''
        : field === 'recoveryEmail'
          ? res.recoveryEmail || ''
          : field === 'backupCodes'
            ? res.backupCodes || ''
            : res.password || '';

    if (!value) {
      setErrorMsg(`No ${field} saved for this mailbox`);
      return;
    }
    await navigator.clipboard.writeText(value);
    setCopiedKey(`${id}-${field}`);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  async function handleSendMail(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/mail/accounts/${selectedId}/send`, {
        method: 'POST',
        body: JSON.stringify({ to: toEmail.trim(), subject: subject.trim(), text: bodyText }),
      });
      setComposeOpen(false);
      setToEmail('');
      setSubject('');
      setBodyText('');
      queryClient.invalidateQueries({ queryKey: ['mail', 'messages', selectedId] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to send email');
    } finally {
      setSending(false);
    }
  }

  return (
    <div ref={pageRef} className="space-y-4">
      <div className="nimbus-card p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
          <div className="w-8 h-8 rounded-lg bg-accent-primary/15 border border-accent-primary/30 text-accent-primary flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4" />
          </div>

          {accounts.map((acc) => (
            <button
              key={acc.id}
              onClick={() => {
                setSelectedId(acc.id);
                setSelectedUid(null);
              }}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border shrink-0 min-h-[36px] ${
                acc.id === selectedId
                  ? 'bg-accent-primary/15 border-accent-primary/40 text-text-primary'
                  : 'bg-bg-secondary border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  acc.status === 'connected' || acc.status === 'oauth' || acc.status === 'vault'
                    ? 'bg-status-success'
                    : 'bg-status-danger'
                }`}
              />
              <span>{acc.name}</span>
              <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-bg-elevated text-text-muted">
                {acc.provider}
              </span>
            </button>
          ))}

          <button
            onClick={openAddModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-bg-elevated hover:bg-white/10 text-text-primary border border-border-subtle shrink-0 min-h-[36px]"
          >
            <Plus className="w-3.5 h-3.5" /> Add Mailbox
          </button>
        </div>

        {activeAccount && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-mono text-text-muted truncate max-w-[200px] mr-1">
              {activeAccount.email}
            </span>
            {hasLiveInbox && (
              <>
                <button
                  onClick={() => setComposeOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium min-h-[32px]"
                >
                  <PenSquare className="w-3.5 h-3.5" /> Compose
                </button>
                <button
                  onClick={() => queryClient.invalidateQueries({ queryKey: ['mail', 'messages', selectedId] })}
                  className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[32px]"
                  title="Refresh mailbox"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => openEditModal(activeAccount)}
                  className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[32px]"
                  title="Edit credentials"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              onClick={() => handleDelete(activeAccount.id)}
              className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-status-danger hover:bg-status-danger/10 min-h-[32px]"
              title="Remove mailbox"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-status-danger/30 bg-status-danger/10 px-4 py-2.5 text-xs text-status-danger flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!activeAccount ? (
        <div className="nimbus-card p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-accent-primary/15 border border-accent-primary/30 text-accent-primary flex items-center justify-center mx-auto">
            <Mail className="w-5 h-5" />
          </div>
          <div className="text-sm font-medium text-text-primary">No mail accounts connected</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Connect Outlook / Hotmail via OAuth2 (Refresh Token + Client ID), Gmail / Yahoo via IMAP App Password, or save credentials in your Vault.
          </p>
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> Add Mailbox
          </button>
        </div>
      ) : activeAccount.status === 'vault' ? (
        <div className="nimbus-card p-3.5 max-w-md space-y-2.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border-subtle">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-accent-primary/15 border border-accent-primary/30 text-accent-primary flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-semibold text-text-primary truncate leading-tight">
                    {activeAccount.name}
                  </h2>
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-bg-secondary border border-border-subtle text-text-muted">
                    {activeAccount.provider}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono text-text-secondary">
                  <span className="truncate">{activeAccount.email}</span>
                  {activeAccount.phoneNumber && (
                    <span className="text-accent-secondary truncate">{activeAccount.phoneNumber}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openEditModal(activeAccount)}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-bg-secondary border border-border-subtle text-[11px] text-text-primary hover:bg-bg-elevated"
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => handleDelete(activeAccount.id)}
                className="p-1.5 rounded-md bg-bg-secondary border border-border-subtle text-status-danger hover:bg-status-danger/10"
                title="Remove mailbox"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="px-3 py-2 rounded-lg bg-bg-secondary border border-accent-primary/30 flex items-center justify-between gap-2">
            {liveTotp ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-accent-primary shrink-0" />
                  <span className="text-[11px] text-text-secondary">2FA</span>
                  <span className="text-base font-mono font-semibold tracking-[0.15em] text-text-primary">
                    {liveTotp.code.slice(0, 3)} {liveTotp.code.slice(3)}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] font-mono text-accent-secondary">
                    {liveTotp.secondsRemaining}s
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(liveTotp.code);
                      setCopiedKey(`${activeAccount.id}-totp`);
                      setTimeout(() => setCopiedKey(null), 1500);
                    }}
                    className="px-2 py-1 rounded-md bg-accent-primary/15 text-accent-primary text-[11px] font-medium flex items-center gap-1"
                  >
                    {copiedKey === `${activeAccount.id}-totp` ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>Copy</span>
                  </button>
                </div>
              </>
            ) : totpUnavailable ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 text-text-muted shrink-0" />
                  <span className="text-[11px] text-text-muted">2FA Auth Code: Not set</span>
                </div>
                <button
                  type="button"
                  onClick={() => openEditModal(activeAccount)}
                  className="px-2 py-1 rounded-md bg-accent-primary/15 text-accent-primary text-[11px] font-medium shrink-0"
                >
                  + Add 2FA
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2 text-[11px] text-text-muted">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent-primary" />
                <span>Loading 2FA code...</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => copyField(activeAccount.id, 'email')}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated"
            >
              {copiedKey === `${activeAccount.id}-email` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <AtSign className="w-3 h-3 text-text-secondary" />
              )}
              <span>Email</span>
            </button>

            <button
              type="button"
              onClick={() => copyField(activeAccount.id, 'phoneNumber')}
              disabled={!activeAccount.phoneNumber}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated disabled:opacity-40"
            >
              {copiedKey === `${activeAccount.id}-phoneNumber` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <Phone className="w-3 h-3 text-text-secondary" />
              )}
              <span>Number</span>
            </button>

            <button
              type="button"
              onClick={() => copyField(activeAccount.id, 'password')}
              disabled={!activeAccount.hasPassword}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated disabled:opacity-40"
            >
              {copiedKey === `${activeAccount.id}-password` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <KeyRound className="w-3 h-3 text-text-secondary" />
              )}
              <span>Password</span>
            </button>

            <button
              type="button"
              onClick={() => copyField(activeAccount.id, 'backupCodes')}
              disabled={!activeAccount.hasBackup}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated disabled:opacity-40"
            >
              {copiedKey === `${activeAccount.id}-backupCodes` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <FileKey className="w-3 h-3 text-text-secondary" />
              )}
              <span>Backup</span>
            </button>

            <a
              href={getDefaultWebmailUrl(activeAccount.provider, activeAccount.webUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="col-span-2 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-accent-primary text-bg-primary text-[11px] font-medium hover:opacity-90"
            >
              <span className="capitalize">Open {activeAccount.provider}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      ) : (
        /* Live Inbox (Outlook OAuth2 Graph API or IMAP) */
        <div className="space-y-2.5">
          {activeAccount.status === 'oauth' && (
            <div className="nimbus-card px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2 text-text-secondary">
                <span className="px-1.5 py-0.5 rounded bg-status-success/15 text-status-success font-medium">
                  Outlook OAuth2 Live
                </span>
                {activeAccount.recoveryEmail && (
                  <span className="font-mono text-text-muted">Recovery: {activeAccount.recoveryEmail}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => copyField(activeAccount.id, 'email')}
                  className="px-2 py-1 rounded bg-bg-secondary border border-border-subtle hover:bg-bg-elevated flex items-center gap-1"
                >
                  {copiedKey === `${activeAccount.id}-email` ? (
                    <Check className="w-3 h-3 text-status-success" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>Email</span>
                </button>
                {activeAccount.hasPassword && (
                  <button
                    type="button"
                    onClick={() => copyField(activeAccount.id, 'password')}
                    className="px-2 py-1 rounded bg-bg-secondary border border-border-subtle hover:bg-bg-elevated flex items-center gap-1"
                  >
                    {copiedKey === `${activeAccount.id}-password` ? (
                      <Check className="w-3 h-3 text-status-success" />
                    ) : (
                      <KeyRound className="w-3 h-3" />
                    )}
                    <span>Password</span>
                  </button>
                )}
                {activeAccount.recoveryEmail && (
                  <button
                    type="button"
                    onClick={() => copyField(activeAccount.id, 'recoveryEmail')}
                    className="px-2 py-1 rounded bg-bg-secondary border border-border-subtle hover:bg-bg-elevated flex items-center gap-1"
                  >
                    {copiedKey === `${activeAccount.id}-recoveryEmail` ? (
                      <Check className="w-3 h-3 text-status-success" />
                    ) : (
                      <AtSign className="w-3 h-3" />
                    )}
                    <span>Recovery</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="nimbus-card overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-16rem)] min-h-[500px]">
            <div
              className={`md:col-span-5 lg:col-span-4 border-r border-border-subtle flex flex-col min-h-0 ${
                selectedUid ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="p-3 border-b border-border-subtle flex items-center gap-1.5 text-xs">
                {(activeAccount.status === 'oauth' ? (['INBOX', 'Sent', 'Junk'] as const) : (['INBOX', 'Sent'] as const)).map((f) => (
                  <button
                    key={f}
                    onClick={() => {
                      setFolder(f);
                      setSelectedUid(null);
                    }}
                    className={`px-3 py-1.5 rounded-md ${
                      folder === f ? 'bg-accent-primary/15 text-accent-primary font-medium' : 'text-text-muted'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
                {messagesQuery.isLoading ? (
                  <div className="p-4 text-xs text-text-muted flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Syncing mailbox...
                  </div>
                ) : messagesQuery.isError ? (
                  <div className="p-4 text-xs text-status-danger">
                    {messagesQuery.error instanceof Error ? messagesQuery.error.message : 'Failed to load messages'}
                  </div>
                ) : messages.length === 0 ? (
                  <div className="p-6 text-center text-xs text-text-muted">No emails found in {folder}.</div>
                ) : (
                  messages.map((m) => (
                    <button
                      key={m.uid}
                      onClick={() => setSelectedUid(m.uid)}
                      className={`w-full text-left p-3.5 space-y-1 transition-colors ${
                        m.uid === selectedUid ? 'bg-bg-elevated' : 'hover:bg-bg-secondary/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs truncate ${!m.seen ? 'font-semibold text-text-primary' : 'font-medium text-text-secondary'}`}>
                          {m.from}
                        </span>
                        {m.date && (
                          <span className="text-[10px] text-text-muted shrink-0">
                            {new Date(m.date).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-text-primary truncate">{m.subject}</div>
                      {m.preview && (
                        <div className="text-[11px] text-text-muted truncate">{m.preview}</div>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>

            <div
              className={`md:col-span-7 lg:col-span-8 flex flex-col min-h-0 ${
                selectedUid ? 'flex' : 'hidden md:flex'
              }`}
            >
              {!activeEnvelope ? (
                <div className="flex-1 flex items-center justify-center text-xs text-text-muted">
                  Select an email to read
                </div>
              ) : (
                <>
                  <div className="p-4 border-b border-border-subtle bg-bg-secondary/60 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        onClick={() => setSelectedUid(null)}
                        className="md:hidden p-1 text-text-secondary hover:text-text-primary"
                      >
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-text-primary">{activeEnvelope.subject}</div>
                        <div className="text-xs text-text-secondary mt-0.5 truncate">
                          From: {activeEnvelope.from}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {bodyQuery.data?.html && (
                        <button
                          type="button"
                          onClick={() => setViewMode((v) => (v === 'rich' ? 'text' : 'rich'))}
                          className="px-2.5 py-1.5 rounded-lg bg-bg-secondary border border-border-subtle text-[11px] text-text-secondary hover:text-text-primary"
                        >
                          {viewMode === 'rich' ? 'Plain Text' : 'Rich View'}
                        </button>
                      )}
                      <button
                        onClick={() => {
                          const match = activeEnvelope.from.match(/<([^>]+)>/);
                          setToEmail(match ? match[1] : activeEnvelope.from);
                          setSubject(`Re: ${activeEnvelope.subject}`);
                          setComposeOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-bg-elevated border border-border-subtle text-xs text-text-primary shrink-0"
                      >
                        Reply
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-4">
                    {bodyQuery.isLoading ? (
                      <div className="text-xs text-text-muted flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading email body...
                      </div>
                    ) : viewMode === 'rich' && bodyQuery.data?.html ? (
                      <iframe
                        title={activeEnvelope.subject}
                        srcDoc={bodyQuery.data.html}
                        sandbox="allow-popups allow-popups-to-escape-sandbox"
                        className="w-full h-full min-h-[420px] rounded-lg bg-white border border-border-subtle"
                      />
                    ) : (
                      <pre className="text-xs font-sans text-text-primary whitespace-pre-wrap break-words leading-relaxed">
                        {bodyQuery.data?.body || '(Empty message)'}
                      </pre>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Mailbox Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setModalOpen(false)} />
          <form
            onSubmit={handleSaveAccount}
            autoComplete="off"
            className="relative w-full max-w-md max-h-[90vh] overflow-y-auto nimbus-card bg-bg-elevated p-5 space-y-3.5 z-10"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-primary">
                {editingId ? 'Edit Mail Account' : 'Add Mail Account'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-text-muted hover:text-text-primary">
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editingId && (
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-bg-secondary border border-border-subtle text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('oauth')}
                  className={`py-1.5 rounded-md font-medium ${
                    mode === 'oauth' ? 'bg-accent-primary text-bg-primary' : 'text-text-secondary'
                  }`}
                >
                  Outlook OAuth2
                </button>
                <button
                  type="button"
                  onClick={() => setMode('vault')}
                  className={`py-1.5 rounded-md font-medium ${
                    mode === 'vault' ? 'bg-accent-primary text-bg-primary' : 'text-text-secondary'
                  }`}
                >
                  Vault &amp; Open
                </button>
                <button
                  type="button"
                  onClick={() => setMode('imap')}
                  className={`py-1.5 rounded-md font-medium ${
                    mode === 'imap' ? 'bg-accent-primary text-bg-primary' : 'text-text-secondary'
                  }`}
                >
                  IMAP / SMTP
                </button>
              </div>
            )}

            {mode === 'oauth' && !editingId && (
              <div>
                <label className="block text-[11px] text-accent-secondary mb-1">
                  Quick Paste (paste full user/password/verifyEmail/expiryText block)
                </label>
                <textarea
                  rows={3}
                  value={quickPaste}
                  onChange={(e) => applyQuickPaste(e.target.value)}
                  placeholder="Paste user: ... password: ... verifyEmail: ... expiryText: ..."
                  className="nimbus-input w-full px-3 py-2 text-[11px] font-mono"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Label Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Elena Outlook"
                  className="nimbus-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Provider</label>
                <select
                  value={provider}
                  onChange={(e) => {
                    const val = e.target.value as typeof provider;
                    setProvider(val);
                  }}
                  className="nimbus-input w-full px-3 py-2 text-xs"
                >
                  <option value="outlook">Outlook</option>
                  <option value="hotmail">Hotmail</option>
                  <option value="gmail">Gmail</option>
                  <option value="yahoo">Yahoo</option>
                  <option value="icloud">iCloud</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  autoComplete="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@outlook.com"
                  className="nimbus-input w-full px-3 py-2 text-xs"
                />
              </div>
              {mode === 'oauth' ? (
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Recovery Email</label>
                  <input
                    type="text"
                    autoComplete="off"
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    placeholder="otherInfo..."
                    className="nimbus-input w-full px-3 py-2 text-xs"
                  />
                </div>
              ) : mode === 'vault' ? (
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Phone Number</label>
                  <input
                    type="text"
                    autoComplete="off"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+1..."
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
              ) : null}
            </div>

            {mode === 'oauth' && (
              <>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Client ID (expiryText / UUID)</label>
                  <input
                    type="text"
                    required
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="9e5f94bc-e8a4-4e73-b8be-63364c29d753"
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Refresh Token (verifyEmail / M.C509...)</label>
                  <textarea
                    rows={2}
                    required
                    value={refreshToken}
                    onChange={(e) => setRefreshToken(e.target.value)}
                    placeholder="M.C509_BAY..."
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Password (optional, saved encrypted)</label>
                  <input
                    type="text"
                    autoComplete="off"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Account password"
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
              </>
            )}

            {mode === 'vault' && (
              <>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Password (encrypted)</label>
                  <input
                    type="text"
                    autoComplete="off"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Account password"
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    2FA Secret Key (Base32, live 6-digit codes)
                  </label>
                  <input
                    type="text"
                    value={totpSecret}
                    onChange={(e) => setTotpSecret(e.target.value)}
                    placeholder="Optional 2FA key..."
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Backup Codes (optional, encrypted)
                  </label>
                  <textarea
                    rows={2}
                    value={backupCodes}
                    onChange={(e) => setBackupCodes(e.target.value)}
                    placeholder="Paste backup codes..."
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Webmail URL (optional)</label>
                  <input
                    type="url"
                    value={webUrl}
                    onChange={(e) => setWebUrl(e.target.value)}
                    placeholder={getDefaultWebmailUrl(provider)}
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
              </>
            )}

            {mode === 'imap' && !editingId && (
              <>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">App Password (IMAP/SMTP)</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="16-char Gmail/Yahoo/iCloud App Password"
                    className="nimbus-input w-full px-3 py-2 text-xs"
                  />
                </div>
                {provider === 'custom' && (
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={imapHost}
                      onChange={(e) => setImapHost(e.target.value)}
                      placeholder="imap.domain.com"
                      className="nimbus-input px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      required
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      placeholder="smtp.domain.com"
                      className="nimbus-input px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingId ? 'Save Changes' : mode === 'oauth' ? 'Connect Outlook' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Compose Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setComposeOpen(false)} />
          <form
            onSubmit={handleSendMail}
            className="relative w-full max-w-lg nimbus-card bg-bg-elevated p-5 space-y-3.5 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">New Email</h3>
            <input
              type="email"
              required
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="To: recipient@example.com"
              className="nimbus-input w-full px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
              className="nimbus-input w-full px-3 py-2 text-xs"
            />
            <textarea
              rows={8}
              required
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder="Write your message..."
              className="nimbus-input w-full px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setComposeOpen(false)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending}
                className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium flex items-center gap-1.5"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Send
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

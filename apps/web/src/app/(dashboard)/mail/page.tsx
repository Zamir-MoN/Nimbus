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
}

interface MailEnvelope {
  uid: number;
  subject: string;
  from: string;
  to: string;
  date: string | null;
  seen: boolean;
}

export default function MailPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  usePageEntrance(pageRef, []);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [folder, setFolder] = useState<'INBOX' | 'Sent'>('INBOX');
  const [selectedUid, setSelectedUid] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add Account Modal
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<'gmail' | 'outlook' | 'hotmail' | 'yahoo' | 'icloud' | 'custom'>('gmail');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [imapHost, setImapHost] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [saving, setSaving] = useState(false);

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
    if (!selectedId && accounts.length > 0) setSelectedId(accounts[0].id);
  }, [accounts, selectedId]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedId) ?? null,
    [accounts, selectedId],
  );

  const messagesQuery = useQuery({
    queryKey: ['mail', 'messages', selectedId, folder],
    queryFn: () =>
      apiFetch<{ messages: MailEnvelope[] }>(
        `/api/mail/accounts/${selectedId}/messages?folder=${encodeURIComponent(folder)}&limit=30`,
      ),
    enabled: Boolean(selectedId),
  });

  const messages = messagesQuery.data?.messages ?? [];
  const activeEnvelope = useMemo(
    () => messages.find((m) => m.uid === selectedUid) ?? null,
    [messages, selectedUid],
  );

  const bodyQuery = useQuery({
    queryKey: ['mail', 'body', selectedId, folder, selectedUid],
    queryFn: () =>
      apiFetch<{ uid: number; body: string }>(
        `/api/mail/accounts/${selectedId}/messages/${selectedUid}?folder=${encodeURIComponent(folder)}`,
      ),
    enabled: Boolean(selectedId && selectedUid),
  });

  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ account: MailAccount }>('/api/mail/accounts', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          provider,
          email: email.trim(),
          password,
          ...(provider === 'custom' ? { imapHost: imapHost.trim(), smtpHost: smtpHost.trim() } : {}),
        }),
      });
      setAddOpen(false);
      setName('');
      setEmail('');
      setPassword('');
      setSelectedId(res.account.id);
      queryClient.invalidateQueries({ queryKey: ['mail', 'accounts'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to connect mail account');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Remove this mail account?')) return;
    await apiFetch(`/api/mail/accounts/${id}`, { method: 'DELETE' });
    setSelectedUid(null);
    queryClient.invalidateQueries({ queryKey: ['mail', 'accounts'] });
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
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to send email');
    } finally {
      setSending(false);
    }
  }

  return (
    <div ref={pageRef} className="space-y-4">
      <div className="nimbus-card p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
          <div className="w-9 h-9 rounded-lg bg-accent-primary/15 border border-accent-primary/30 text-accent-primary flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>

          {accounts.map((acc) => (
            <button
              key={acc.id}
              onClick={() => {
                setSelectedId(acc.id);
                setSelectedUid(null);
              }}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border shrink-0 min-h-[40px] ${
                acc.id === selectedId
                  ? 'bg-accent-primary/15 border-accent-primary/40 text-text-primary'
                  : 'bg-bg-secondary border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  acc.status === 'connected' ? 'bg-status-success' : 'bg-status-danger'
                }`}
              />
              <span>{acc.name}</span>
              <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-bg-elevated text-text-muted">
                {acc.provider}
              </span>
            </button>
          ))}

          <button
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-bg-elevated hover:bg-white/10 text-text-primary border border-border-subtle shrink-0 min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" /> Add Mailbox
          </button>
        </div>

        {activeAccount && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-text-muted">{activeAccount.email}</span>
            <button
              onClick={() => setComposeOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium min-h-[36px]"
            >
              <PenSquare className="w-3.5 h-3.5" /> Compose
            </button>
            <button
              onClick={() => queryClient.invalidateQueries({ queryKey: ['mail', 'messages', selectedId] })}
              className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[36px]"
              title="Refresh mailbox"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => handleDelete(activeAccount.id)}
              className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-status-danger hover:bg-status-danger/10 min-h-[36px]"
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
        <div className="nimbus-card p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-accent-primary/15 border border-accent-primary/30 text-accent-primary flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6" />
          </div>
          <div className="text-sm font-medium text-text-primary">No mail accounts connected</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Connect Gmail, Outlook, Hotmail, Yahoo, iCloud, or any custom IMAP/SMTP mailbox with an App Password.
          </p>
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> Add Mailbox
          </button>
        </div>
      ) : (
        <div className="nimbus-card overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-15rem)] min-h-[500px]">
          <div
            className={`md:col-span-5 lg:col-span-4 border-r border-border-subtle flex flex-col min-h-0 ${
              selectedUid ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="p-3 border-b border-border-subtle flex items-center gap-1.5 text-xs">
              {(['INBOX', 'Sent'] as const).map((f) => (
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
                <div className="p-4 text-xs text-text-muted">Syncing mailbox...</div>
              ) : messages.length === 0 ? (
                <div className="p-6 text-center text-xs text-text-muted">No emails found.</div>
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
                      <span className="text-xs font-medium text-text-primary truncate">{m.from}</span>
                      {m.date && (
                        <span className="text-[10px] text-text-muted shrink-0">
                          {new Date(m.date).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-text-secondary truncate">{m.subject}</div>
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
                <div className="flex-1 overflow-y-auto p-4">
                  {bodyQuery.isLoading ? (
                    <div className="text-xs text-text-muted">Loading email body...</div>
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
      )}

      {/* Add Mailbox Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setAddOpen(false)} />
          <form
            onSubmit={handleAddAccount}
            className="relative w-full max-w-md nimbus-card bg-bg-elevated p-5 space-y-3.5 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">Add Mail Account</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Label Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Work Gmail"
                  className="nimbus-input w-full px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Provider</label>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as typeof provider)}
                  className="nimbus-input w-full px-3 py-2 text-xs"
                >
                  <option value="gmail">Gmail</option>
                  <option value="outlook">Outlook</option>
                  <option value="hotmail">Hotmail</option>
                  <option value="yahoo">Yahoo</option>
                  <option value="icloud">iCloud</option>
                  <option value="custom">Custom IMAP/SMTP</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="nimbus-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-text-secondary mb-1">App Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="16-char Gmail/Outlook App Password"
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
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddOpen(false)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Connect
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

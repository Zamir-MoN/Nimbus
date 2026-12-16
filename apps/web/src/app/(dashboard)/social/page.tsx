'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Trash2,
  Send,
  RefreshCw,
  ArrowLeft,
  X,
  Loader2,
  ExternalLink,
  Copy,
  Check,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';
import { FacebookLogo, InstagramLogo } from '@/components/brand/NimbusLogo';

interface SocialAccount {
  id: string;
  platform: 'instagram' | 'facebook';
  name: string;
  handle: string | null;
  pageOrIgId: string;
  status: string;
}

interface SocialConversation {
  id: string;
  name: string;
  recipientId: string | null;
  updatedAt: string | null;
}

interface SocialMessage {
  id: string;
  fromMe: boolean;
  senderName: string | null;
  body: string;
  timestamp: string;
}

export default function SocialPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  usePageEntrance(pageRef, []);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [mode, setMode] = useState<'vault' | 'graph'>('vault');
  const [platform, setPlatform] = useState<'instagram' | 'facebook'>('instagram');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [cookieNote, setCookieNote] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [backupCodes, setBackupCodes] = useState('');
  const [pageOrIgId, setPageOrIgId] = useState('');
  const [accessToken, setAccessToken] = useState('');

  // Live 2FA TOTP state for selected vault account
  const [liveTotp, setLiveTotp] = useState<{ code: string; secondsRemaining: number } | null>(null);
  const [totpUnavailable, setTotpUnavailable] = useState(false);

  const accountsQuery = useQuery({
    queryKey: ['social', 'accounts'],
    queryFn: () => apiFetch<{ accounts: SocialAccount[] }>('/api/social/accounts'),
  });

  const accounts = accountsQuery.data?.accounts ?? [];
  useEffect(() => {
    if (!selectedId && accounts.length > 0) setSelectedId(accounts[0].id);
  }, [accounts, selectedId]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedId) ?? null,
    [accounts, selectedId],
  );

  const isGraphAccount = Boolean(activeAccount && activeAccount.status !== 'vault');

  useEffect(() => {
    setLiveTotp(null);
    setTotpUnavailable(false);
    if (!activeAccount || activeAccount.status !== 'vault') return;

    let cancelled = false;
    const fetchTotp = async () => {
      try {
        const res = await apiFetch<{ code: string; secondsRemaining: number }>(
          `/api/social/accounts/${activeAccount.id}/totp`,
          { method: 'POST' },
        );
        if (!cancelled) {
          setLiveTotp(res);
          setTotpUnavailable(false);
        }
      } catch {
        if (!cancelled) {
          setLiveTotp(null);
          setTotpUnavailable(true);
        }
      }
    };

    fetchTotp();
    const timer = setInterval(() => {
      setLiveTotp((prev) => {
        if (!prev) return prev;
        if (prev.secondsRemaining <= 1) {
          fetchTotp();
          return { ...prev, secondsRemaining: 30 };
        }
        return { ...prev, secondsRemaining: prev.secondsRemaining - 1 };
      });
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeAccount]);

  const convsQuery = useQuery({
    queryKey: ['social', 'convs', selectedId],
    queryFn: () =>
      apiFetch<{ conversations: SocialConversation[] }>(
        `/api/social/accounts/${selectedId}/conversations`,
      ),
    enabled: isGraphAccount,
  });

  const conversations = convsQuery.data?.conversations ?? [];
  const activeConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) ?? null,
    [conversations, selectedConvId],
  );

  const messagesQuery = useQuery({
    queryKey: ['social', 'messages', selectedId, selectedConvId],
    queryFn: () =>
      apiFetch<{ messages: SocialMessage[] }>(
        `/api/social/accounts/${selectedId}/conversations/${encodeURIComponent(selectedConvId!)}/messages`,
      ),
    enabled: Boolean(isGraphAccount && selectedConvId),
  });

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ account: SocialAccount }>('/api/social/accounts', {
        method: 'POST',
        body: JSON.stringify(
          mode === 'vault'
            ? {
                platform,
                mode: 'vault',
                name: name.trim(),
                handle: handle.trim(),
                password,
                cookieNote: cookieNote.trim(),
                totpSecret: totpSecret.trim(),
                backupCodes: backupCodes.trim(),
              }
            : {
                platform,
                mode: 'graph',
                name: name.trim(),
                pageOrIgId: pageOrIgId.trim(),
                accessToken: accessToken.trim(),
              },
        ),
      });
      setAddOpen(false);
      setName('');
      setHandle('');
      setPassword('');
      setCookieNote('');
      setTotpSecret('');
      setBackupCodes('');
      setPageOrIgId('');
      setAccessToken('');
      setSelectedId(res.account.id);
      queryClient.invalidateQueries({ queryKey: ['social', 'accounts'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save account');
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Remove this account?')) return;
    await apiFetch(`/api/social/accounts/${id}`, { method: 'DELETE' });
    setSelectedConvId(null);
    queryClient.invalidateQueries({ queryKey: ['social', 'accounts'] });
  }

  async function copyAccountField(
    id: string,
    field: 'handle' | 'secret' | 'cookieNote' | 'backupCodes',
  ) {
    if (field === 'handle' && activeAccount?.handle) {
      await navigator.clipboard.writeText(activeAccount.handle);
      setCopiedKey(`${id}-handle`);
      setTimeout(() => setCopiedKey(null), 1500);
      return;
    }
    const res = await apiFetch<{
      handle: string | null;
      secret: string;
      cookieNote?: string;
      backupCodes?: string;
    }>(`/api/social/accounts/${id}/reveal`, { method: 'POST' });
    const value =
      field === 'handle'
        ? res.handle || ''
        : field === 'cookieNote'
          ? res.cookieNote || ''
          : field === 'backupCodes'
            ? res.backupCodes || ''
            : res.secret;
    if (!value) {
      setErrorMsg(`No ${field === 'cookieNote' ? 'cookie' : field} saved for this account`);
      return;
    }
    await navigator.clipboard.writeText(value);
    setCopiedKey(`${id}-${field}`);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId || !activeConv?.recipientId || !draftText.trim() || sending) return;
    setSending(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/social/accounts/${selectedId}/send`, {
        method: 'POST',
        body: JSON.stringify({ recipientId: activeConv.recipientId, text: draftText.trim() }),
      });
      setDraftText('');
      queryClient.invalidateQueries({ queryKey: ['social', 'messages', selectedId, selectedConvId] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to send reply');
    } finally {
      setSending(false);
    }
  }

  function getDirectUrl(p: 'instagram' | 'facebook') {
    return p === 'instagram'
      ? 'https://www.instagram.com/direct/inbox/'
      : 'https://www.facebook.com/messages/';
  }

  return (
    <div ref={pageRef} className="space-y-4">
      <div className="nimbus-card p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
          {accounts.map((acc) => (
            <button
              key={acc.id}
              onClick={() => {
                setSelectedId(acc.id);
                setSelectedConvId(null);
              }}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border shrink-0 min-h-[40px] ${
                acc.id === selectedId
                  ? 'bg-accent-primary/15 border-accent-primary/40 text-text-primary'
                  : 'bg-bg-secondary border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              {acc.platform === 'instagram' ? (
                <InstagramLogo className="w-4 h-4 text-[#E1306C]" />
              ) : (
                <FacebookLogo className="w-4 h-4 text-[#1877F2]" />
              )}
              <span>{acc.name}</span>
              {acc.handle && (
                <span className="text-[10px] font-mono text-text-muted">{acc.handle}</span>
              )}
            </button>
          ))}

          <button
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-bg-elevated hover:bg-white/10 text-text-primary border border-border-subtle shrink-0 min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" /> Add Instagram / FB
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://www.instagram.com/direct/inbox/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E1306C]/15 border border-[#E1306C]/30 text-[#E1306C] text-xs font-medium min-h-[36px]"
          >
            <InstagramLogo className="w-3.5 h-3.5" /> Open Instagram <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="https://www.facebook.com/messages/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1877F2]/15 border border-[#1877F2]/30 text-[#1877F2] text-xs font-medium min-h-[36px]"
          >
            <FacebookLogo className="w-3.5 h-3.5" /> Open Facebook <ExternalLink className="w-3 h-3" />
          </a>

          {activeAccount && (
            <>
              {isGraphAccount && (
                <button
                  onClick={() => queryClient.invalidateQueries({ queryKey: ['social', 'convs', selectedId] })}
                  className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[36px]"
                  title="Refresh conversations"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => handleDelete(activeAccount.id)}
                className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-status-danger hover:bg-status-danger/10 min-h-[36px]"
                title="Remove account"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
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
          <div className="flex items-center justify-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#E1306C]/15 border border-[#E1306C]/30 text-[#E1306C] flex items-center justify-center">
              <InstagramLogo className="w-5 h-5" />
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#1877F2]/15 border border-[#1877F2]/30 text-[#1877F2] flex items-center justify-center">
              <FacebookLogo className="w-5 h-5" />
            </div>
          </div>
          <div className="text-sm font-medium text-text-primary">No Instagram or Facebook accounts saved</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Save your personal Instagram / Facebook credentials encrypted in your NIMBUS vault for 1-click copy &amp; redirect to the official site, or link a Business account via Meta Graph API.
          </p>
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> Add Account
          </button>
        </div>
      ) : activeAccount.status === 'vault' ? (
        <div className="nimbus-card p-6 sm:p-8 max-w-lg space-y-5">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-xl border flex items-center justify-center ${
                activeAccount.platform === 'instagram'
                  ? 'bg-[#E1306C]/15 border-[#E1306C]/30 text-[#E1306C]'
                  : 'bg-[#1877F2]/15 border-[#1877F2]/30 text-[#1877F2]'
              }`}
            >
              {activeAccount.platform === 'instagram' ? (
                <InstagramLogo className="w-6 h-6" />
              ) : (
                <FacebookLogo className="w-6 h-6" />
              )}
            </div>
            <div>
              <h2 className="text-base font-semibold text-text-primary">{activeAccount.name}</h2>
              <p className="text-xs font-mono text-text-secondary">{activeAccount.handle}</p>
            </div>
          </div>

          {/* Live 2FA Authenticator */}
          {!totpUnavailable && liveTotp && (
            <div className="p-4 rounded-xl bg-bg-secondary border border-accent-primary/30 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-accent-primary/15 text-accent-primary flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[11px] text-text-secondary">Live 2FA Code</div>
                  <div className="text-2xl font-mono font-semibold tracking-[0.2em] text-text-primary">
                    {liveTotp.code.slice(0, 3)} {liveTotp.code.slice(3)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="text-xs font-mono text-accent-secondary w-8 text-right">
                  {liveTotp.secondsRemaining}s
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(liveTotp.code);
                    setCopiedKey(`${activeAccount.id}-totp`);
                    setTimeout(() => setCopiedKey(null), 1500);
                  }}
                  className="px-3 py-2 rounded-lg bg-accent-primary/15 text-accent-primary text-xs font-medium flex items-center gap-1.5"
                >
                  {copiedKey === `${activeAccount.id}-totp` ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>Copy Code</span>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'handle')}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-bg-secondary border border-border-subtle text-xs font-medium hover:bg-bg-elevated min-h-[42px]"
            >
              {copiedKey === `${activeAccount.id}-handle` ? (
                <Check className="w-3.5 h-3.5 text-status-success" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>Username</span>
            </button>

            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'secret')}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-bg-secondary border border-border-subtle text-xs font-medium hover:bg-bg-elevated min-h-[42px]"
            >
              {copiedKey === `${activeAccount.id}-secret` ? (
                <Check className="w-3.5 h-3.5 text-status-success" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              <span>Password</span>
            </button>

            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'cookieNote')}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-bg-secondary border border-border-subtle text-xs font-medium hover:bg-bg-elevated min-h-[42px]"
            >
              {copiedKey === `${activeAccount.id}-cookieNote` ? (
                <Check className="w-3.5 h-3.5 text-status-success" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>Cookie</span>
            </button>

            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'backupCodes')}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-bg-secondary border border-border-subtle text-xs font-medium hover:bg-bg-elevated min-h-[42px]"
            >
              {copiedKey === `${activeAccount.id}-backupCodes` ? (
                <Check className="w-3.5 h-3.5 text-status-success" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>Backup</span>
            </button>
          </div>

          <a
            href={getDirectUrl(activeAccount.platform)}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium hover:opacity-90 min-h-[44px]"
          >
            <span>
              Open Real {activeAccount.platform === 'instagram' ? 'Instagram' : 'Facebook'}
            </span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      ) : (
        <div className="nimbus-card overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-16rem)] min-h-[460px]">
          <div
            className={`md:col-span-4 lg:col-span-3 border-r border-border-subtle overflow-y-auto divide-y divide-border-subtle ${
              selectedConvId ? 'hidden md:block' : 'block'
            }`}
          >
            {convsQuery.isLoading ? (
              <div className="p-4 text-xs text-text-muted">Loading conversations...</div>
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-text-muted">No conversations found.</div>
            ) : (
              conversations.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedConvId(c.id)}
                  className={`w-full text-left p-3.5 text-xs ${
                    c.id === selectedConvId ? 'bg-bg-elevated' : 'hover:bg-bg-secondary/70'
                  }`}
                >
                  <div className="font-medium text-text-primary truncate">{c.name}</div>
                  {c.updatedAt && (
                    <div className="text-[10px] text-text-muted mt-0.5">
                      {new Date(c.updatedAt).toLocaleString()}
                    </div>
                  )}
                </button>
              ))
            )}
          </div>

          <div
            className={`md:col-span-8 lg:col-span-9 flex flex-col min-h-0 ${
              selectedConvId ? 'flex' : 'hidden md:flex'
            }`}
          >
            {!activeConv ? (
              <div className="flex-1 flex items-center justify-center text-xs text-text-muted">
                Select a conversation
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b border-border-subtle bg-bg-secondary/60 flex items-center gap-2.5">
                  <button onClick={() => setSelectedConvId(null)} className="md:hidden p-1 text-text-secondary">
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="text-sm font-medium text-text-primary">{activeConv.name}</div>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {(messagesQuery.data?.messages ?? []).map((m) => (
                    <div key={m.id} className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[75%] rounded-xl px-3.5 py-2 text-xs ${
                          m.fromMe
                            ? 'bg-accent-primary/20 border border-accent-primary/30 text-text-primary'
                            : 'bg-bg-elevated border border-border-subtle text-text-primary'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <div className="text-[10px] text-text-muted text-right mt-1">
                          {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={handleSend}
                  className="p-3 border-t border-border-subtle bg-bg-secondary/60 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="Reply via Meta Graph API..."
                    className="nimbus-input flex-1 px-3.5 py-2.5 text-xs min-h-[42px]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draftText.trim() || !activeConv.recipientId}
                    className="px-4 py-2.5 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 min-h-[42px]"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setAddOpen(false)} />
          <form
            onSubmit={handleAdd}
            autoComplete="off"
            className="relative w-full max-w-md nimbus-card bg-bg-elevated p-5 space-y-3.5 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">Add Instagram / Facebook</h3>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-bg-secondary border border-border-subtle text-xs">
              <button
                type="button"
                onClick={() => setMode('vault')}
                className={`py-1.5 rounded-md font-medium ${
                  mode === 'vault' ? 'bg-accent-primary text-bg-primary' : 'text-text-secondary'
                }`}
              >
                Vault &amp; Redirect
              </button>
              <button
                type="button"
                onClick={() => setMode('graph')}
                className={`py-1.5 rounded-md font-medium ${
                  mode === 'graph' ? 'bg-accent-primary text-bg-primary' : 'text-text-secondary'
                }`}
              >
                Meta Graph API
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Platform</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as 'instagram' | 'facebook')}
                  className="nimbus-input w-full px-3 py-2 text-xs"
                >
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Account Label</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Personal IG"
                  className="nimbus-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>

            {mode === 'vault' ? (
              <>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Username / Email</label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    placeholder="@yourhandle or email"
                    className="nimbus-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Password (encrypted in DB)</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Account password (optional if adding cookie)"
                    className="nimbus-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    2FA Secret Key (optional, generates live 6-digit codes)
                  </label>
                  <input
                    type="text"
                    value={totpSecret}
                    onChange={(e) => setTotpSecret(e.target.value)}
                    placeholder="e.g. ML3P E3UK FXXN I3P7 ..."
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
                  <label className="block text-xs text-text-secondary mb-1">
                    Manual Cookie / JSON (optional, encrypted)
                  </label>
                  <textarea
                    rows={2}
                    value={cookieNote}
                    onChange={(e) => setCookieNote(e.target.value)}
                    placeholder="Paste cookie JSON or session note..."
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Page ID / IG Business ID</label>
                  <input
                    type="text"
                    required
                    value={pageOrIgId}
                    onChange={(e) => setPageOrIgId(e.target.value)}
                    placeholder="17841400..."
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Meta Graph Access Token</label>
                  <input
                    type="password"
                    required
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder="EAAG..."
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddOpen(false)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

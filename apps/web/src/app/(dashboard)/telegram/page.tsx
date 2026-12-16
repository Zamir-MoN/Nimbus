'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Trash2,
  Send,
  Search,
  User,
  Users,
  ArrowLeft,
  Loader2,
  X,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import { API_BASE, apiFetch, ApiError } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';
import { TelegramLogo } from '@/components/brand/NimbusLogo';
import { CountryLabelPicker } from '@/components/whatsapp/CountryLabelPicker';

interface TelegramAccount {
  id: string;
  name: string;
  label: string;
  phoneNumber: string | null;
  username: string | null;
  status: string;
  lastError: string | null;
}

interface TelegramDialog {
  id: string;
  name: string;
  isGroup: boolean;
  isChannel: boolean;
  unreadCount: number;
  lastMessageText: string | null;
  lastMessageAt: string | null;
}

interface TelegramMessage {
  id: string;
  fromMe: boolean;
  body: string;
  hasMedia?: boolean;
  isImage?: boolean;
  isVideo?: boolean;
  isAudio?: boolean;
  timestamp: string;
}

function TelegramAvatar({
  accountId,
  peerId,
  isGroup,
  name,
}: {
  accountId: string;
  peerId: string;
  isGroup: boolean;
  name: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [accountId, peerId]);

  if (failed) {
    return (
      <div className="w-9 h-9 rounded-full bg-[#2AABEE]/15 text-[#2AABEE] flex items-center justify-center shrink-0">
        {isGroup ? <Users className="w-4 h-4" /> : <User className="w-4 h-4" />}
      </div>
    );
  }

  return (
    <img
      src={`${API_BASE}/api/telegram/accounts/${accountId}/avatar/${encodeURIComponent(peerId)}`}
      alt={name}
      onError={() => setFailed(true)}
      className="w-9 h-9 rounded-full object-cover bg-[#2AABEE]/15 shrink-0"
    />
  );
}

export default function TelegramPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  usePageEntrance(pageRef, []);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [chatSearch, setChatSearch] = useState('');
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add account modal
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLabel, setNewLabel] = useState('🇮🇳 India (+91)');

  // Login OTP modal
  const [loginAccount, setLoginAccount] = useState<TelegramAccount | null>(null);
  const [phone, setPhone] = useState('');
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [otpStep, setOtpStep] = useState<'phone' | 'code' | '2fa'>('phone');
  const [otpCode, setOtpCode] = useState('');
  const [twoFaPassword, setTwoFaPassword] = useState('');

  const accountsQuery = useQuery({
    queryKey: ['telegram', 'accounts'],
    queryFn: () => apiFetch<{ accounts: TelegramAccount[] }>('/api/telegram/accounts'),
  });

  const accounts = accountsQuery.data?.accounts ?? [];

  useEffect(() => {
    if (!selectedId && accounts.length > 0) setSelectedId(accounts[0].id);
  }, [accounts, selectedId]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedId) ?? null,
    [accounts, selectedId],
  );

  const dialogsQuery = useQuery({
    queryKey: ['telegram', 'dialogs', selectedId],
    queryFn: () => apiFetch<{ dialogs: TelegramDialog[] }>(`/api/telegram/accounts/${selectedId}/dialogs`),
    enabled: Boolean(activeAccount && activeAccount.status === 'connected'),
  });

  const dialogs = useMemo(() => {
    const list = dialogsQuery.data?.dialogs ?? [];
    const q = chatSearch.trim().toLowerCase();
    return q ? list.filter((d) => d.name.toLowerCase().includes(q)) : list;
  }, [dialogsQuery.data, chatSearch]);

  const activeDialog = useMemo(
    () => dialogs.find((d) => d.id === selectedPeerId) ?? null,
    [dialogs, selectedPeerId],
  );

  const messagesQuery = useQuery({
    queryKey: ['telegram', 'messages', selectedId, selectedPeerId],
    queryFn: () =>
      apiFetch<{ messages: TelegramMessage[] }>(
        `/api/telegram/accounts/${selectedId}/dialogs/${encodeURIComponent(selectedPeerId!)}/messages`,
      ),
    enabled: Boolean(activeAccount?.status === 'connected' && selectedPeerId),
  });

  const tgMessages = messagesQuery.data?.messages ?? [];
  const lastTgMessageId = tgMessages[tgMessages.length - 1]?.id;

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el || !selectedPeerId || tgMessages.length === 0) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [selectedPeerId, tgMessages.length, lastTgMessageId]);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ account: TelegramAccount }>('/api/telegram/accounts', {
        method: 'POST',
        body: JSON.stringify({ name: newName.trim(), label: newLabel }),
      });
      setAddOpen(false);
      setNewName('');
      setSelectedId(res.account.id);
      queryClient.invalidateQueries({ queryKey: ['telegram', 'accounts'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create account');
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Remove this Telegram account?')) return;
    await apiFetch(`/api/telegram/accounts/${id}`, { method: 'DELETE' });
    setSelectedPeerId(null);
    queryClient.invalidateQueries({ queryKey: ['telegram', 'accounts'] });
  }

  async function handleStartLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!loginAccount) return;
    setErrorMsg(null);
    try {
      await apiFetch(`/api/telegram/accounts/${loginAccount.id}/start-login`, {
        method: 'POST',
        body: JSON.stringify({
          phoneNumber: phone.trim(),
          ...(apiId ? { apiId: Number(apiId) } : {}),
          ...(apiHash ? { apiHash: apiHash.trim() } : {}),
        }),
      });
      setOtpStep('code');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to send Telegram OTP');
    }
  }

  async function handleVerifyLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!loginAccount) return;
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ ok?: boolean; requires2FA?: boolean }>(
        `/api/telegram/accounts/${loginAccount.id}/verify-login`,
        {
          method: 'POST',
          body: JSON.stringify({
            code: otpCode.trim(),
            ...(twoFaPassword ? { password: twoFaPassword } : {}),
          }),
        },
      );
      if (res.requires2FA) {
        setOtpStep('2fa');
        return;
      }
      setLoginAccount(null);
      setOtpStep('phone');
      setOtpCode('');
      setTwoFaPassword('');
      queryClient.invalidateQueries({ queryKey: ['telegram'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Verification failed');
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId || !selectedPeerId || !draftText.trim() || sending) return;
    setSending(true);
    try {
      await apiFetch(`/api/telegram/accounts/${selectedId}/send`, {
        method: 'POST',
        body: JSON.stringify({ peerId: selectedPeerId, text: draftText.trim() }),
      });
      setDraftText('');
      queryClient.invalidateQueries({ queryKey: ['telegram', 'messages', selectedId, selectedPeerId] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Send failed');
    } finally {
      setSending(false);
    }
  }

  return (
    <div ref={pageRef} className="space-y-4">
      {/* Header Account Switcher */}
      <div className="nimbus-card p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
          <div className="w-9 h-9 rounded-lg bg-[#2AABEE]/15 border border-[#2AABEE]/30 text-[#2AABEE] flex items-center justify-center shrink-0">
            <TelegramLogo className="w-5 h-5" />
          </div>

          {accounts.map((acc) => (
            <button
              key={acc.id}
              onClick={() => {
                setSelectedId(acc.id);
                setSelectedPeerId(null);
              }}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border shrink-0 min-h-[40px] ${
                acc.id === selectedId
                  ? 'bg-accent-primary/15 border-accent-primary/40 text-text-primary'
                  : 'bg-bg-secondary border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  acc.status === 'connected' ? 'bg-status-success' : 'bg-text-muted'
                }`}
              />
              <span>{acc.name}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-elevated text-text-muted">
                {acc.label}
              </span>
            </button>
          ))}

          <button
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-bg-elevated hover:bg-white/10 text-text-primary border border-border-subtle shrink-0 min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" /> Add Account
          </button>
        </div>

        {activeAccount && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-text-muted">
              {activeAccount.username ? `@${activeAccount.username}` : activeAccount.phoneNumber || activeAccount.status}
            </span>
            {activeAccount.status !== 'connected' ? (
              <button
                onClick={() => {
                  setLoginAccount(activeAccount);
                  setPhone(activeAccount.phoneNumber || '');
                  setOtpStep('phone');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent-primary text-bg-primary min-h-[36px]"
              >
                <KeyRound className="w-3.5 h-3.5" /> Connect Phone
              </button>
            ) : (
              <button
                onClick={() => queryClient.invalidateQueries({ queryKey: ['telegram', 'dialogs', selectedId] })}
                className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[36px]"
                title="Refresh chats"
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
          <div className="w-12 h-12 rounded-2xl bg-[#2AABEE]/15 border border-[#2AABEE]/30 text-[#2AABEE] flex items-center justify-center mx-auto">
            <TelegramLogo className="w-6 h-6" />
          </div>
          <div className="text-sm font-medium text-text-primary">No Telegram accounts yet</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Add your personal Telegram accounts using your phone number, OTP code, and Telegram API credentials (from my.telegram.org).
          </p>
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> Add Telegram Account
          </button>
        </div>
      ) : (
        <div className="nimbus-card overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-15rem)] min-h-[500px]">
          <div
            className={`md:col-span-4 lg:col-span-3 border-r border-border-subtle flex flex-col min-h-0 ${
              selectedPeerId ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="p-3 border-b border-border-subtle">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search Telegram chats..."
                  className="nimbus-input w-full pl-8 pr-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
              {activeAccount.status !== 'connected' ? (
                <div className="p-6 text-center text-xs text-text-muted">
                  Click <strong>Connect Phone</strong> above to sign in with OTP.
                </div>
              ) : dialogsQuery.isLoading ? (
                <div className="p-4 text-xs text-text-muted flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading dialogs...
                </div>
              ) : dialogsQuery.isError ? (
                <div className="p-4 text-xs space-y-2.5">
                  <div className="text-status-danger">
                    {dialogsQuery.error instanceof Error
                      ? dialogsQuery.error.message
                      : 'Failed to load Telegram chats'}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => dialogsQuery.refetch()}
                      className="px-2.5 py-1.5 rounded-md bg-bg-elevated border border-border-subtle text-text-primary text-[11px]"
                    >
                      Retry
                    </button>
                    <button
                      onClick={() => {
                        setLoginAccount(activeAccount);
                        setPhone(activeAccount.phoneNumber || '');
                        setOtpStep('phone');
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-accent-primary text-bg-primary text-[11px] font-medium"
                    >
                      Reconnect
                    </button>
                  </div>
                </div>
              ) : (
                dialogs.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => setSelectedPeerId(d.id)}
                    className={`w-full text-left p-3 flex items-start gap-3 min-h-[60px] ${
                      d.id === selectedPeerId ? 'bg-bg-elevated' : 'hover:bg-bg-secondary/70'
                    }`}
                  >
                    <TelegramAvatar
                      accountId={activeAccount.id}
                      peerId={d.id}
                      isGroup={d.isGroup || d.isChannel}
                      name={d.name}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-text-primary truncate">{d.name}</span>
                        {d.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#2AABEE] text-bg-primary text-[10px] font-semibold">
                            {d.unreadCount}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-text-secondary truncate mt-0.5">
                        {d.lastMessageText || 'No messages'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div
            className={`md:col-span-8 lg:col-span-9 flex flex-col min-h-0 ${
              selectedPeerId ? 'flex' : 'hidden md:flex'
            }`}
          >
            {!activeDialog ? (
              <div className="flex-1 flex items-center justify-center text-xs text-text-muted">
                Select a Telegram conversation
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b border-border-subtle bg-bg-secondary/60 flex items-center gap-2.5">
                  <button
                    onClick={() => setSelectedPeerId(null)}
                    className="md:hidden p-1.5 text-text-secondary hover:text-text-primary"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <TelegramAvatar
                    accountId={activeAccount.id}
                    peerId={activeDialog.id}
                    isGroup={activeDialog.isGroup || activeDialog.isChannel}
                    name={activeDialog.name}
                  />
                  <div className="text-sm font-medium text-text-primary truncate">{activeDialog.name}</div>
                </div>
                <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {tgMessages.map((m) => (
                    <div key={m.id} className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[75%] rounded-xl px-3.5 py-2 text-xs ${
                          m.fromMe
                            ? 'bg-[#2AABEE]/20 border border-[#2AABEE]/30 text-text-primary'
                            : 'bg-bg-elevated border border-border-subtle text-text-primary'
                        }`}
                      >
                        {m.isImage && (
                          <a
                            href={`${API_BASE}/api/telegram/accounts/${activeAccount.id}/media/${encodeURIComponent(selectedPeerId!)}/${m.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block mb-1.5"
                          >
                            <img
                              src={`${API_BASE}/api/telegram/accounts/${activeAccount.id}/media/${encodeURIComponent(selectedPeerId!)}/${m.id}`}
                              alt="Telegram media"
                              className="max-w-full max-h-64 rounded-lg object-cover border border-border-subtle"
                            />
                          </a>
                        )}
                        {m.isVideo && (
                          <video
                            controls
                            preload="metadata"
                            playsInline
                            src={`${API_BASE}/api/telegram/accounts/${activeAccount.id}/media/${encodeURIComponent(selectedPeerId!)}/${m.id}`}
                            className="max-w-full max-h-72 rounded-lg border border-border-subtle mb-1.5 bg-black"
                          />
                        )}
                        {m.isAudio && (
                          <audio
                            controls
                            preload="metadata"
                            src={`${API_BASE}/api/telegram/accounts/${activeAccount.id}/media/${encodeURIComponent(selectedPeerId!)}/${m.id}`}
                            className="max-w-full h-9 mb-1.5"
                          />
                        )}
                        {m.hasMedia && !m.isImage && !m.isVideo && !m.isAudio && (
                          <a
                            href={`${API_BASE}/api/telegram/accounts/${activeAccount.id}/media/${encodeURIComponent(selectedPeerId!)}/${m.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[11px] underline text-accent-primary mb-1"
                          >
                            Download attachment
                          </a>
                        )}
                        {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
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
                    placeholder="Write a Telegram message..."
                    className="nimbus-input flex-1 px-3.5 py-2.5 text-xs min-h-[42px]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draftText.trim()}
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

      {/* Add Account Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setAddOpen(false)} />
          <form
            onSubmit={handleCreateAccount}
            className="relative w-full max-w-sm nimbus-card bg-bg-elevated p-5 space-y-4 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">Add Telegram Account</h3>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Account Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Personal Telegram"
                className="nimbus-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Country / Label</label>
              <CountryLabelPicker value={newLabel} onChange={setNewLabel} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddOpen(false)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium">
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Connect OTP Modal */}
      {loginAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setLoginAccount(null)} />
          <form
            onSubmit={otpStep === 'phone' ? handleStartLogin : handleVerifyLogin}
            className="relative w-full max-w-sm nimbus-card bg-bg-elevated p-5 space-y-4 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">Connect {loginAccount.name}</h3>
            {otpStep === 'phone' ? (
              <>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">Phone Number (with +code)</label>
                  <input
                    type="text"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919876543210"
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Telegram API ID (optional if set in env)
                  </label>
                  <input
                    type="text"
                    value={apiId}
                    onChange={(e) => setApiId(e.target.value)}
                    placeholder="From my.telegram.org"
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-text-secondary mb-1">
                    Telegram API Hash (optional if set in env)
                  </label>
                  <input
                    type="text"
                    value={apiHash}
                    onChange={(e) => setApiHash(e.target.value)}
                    placeholder="From my.telegram.org"
                    className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
              </>
            ) : otpStep === 'code' ? (
              <div>
                <label className="block text-xs text-text-secondary mb-1">Telegram OTP Code</label>
                <input
                  type="text"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="12345"
                  className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs text-text-secondary mb-1">2FA Cloud Password</label>
                <input
                  type="password"
                  required
                  value={twoFaPassword}
                  onChange={(e) => setTwoFaPassword(e.target.value)}
                  className="nimbus-input w-full px-3 py-2 text-xs"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setLoginAccount(null)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium">
                {otpStep === 'phone' ? 'Send Code' : 'Verify'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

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
  Edit3,
  Phone,
  Cookie,
  FileKey,
  User,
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
  phoneNumber?: string;
  hasPassword?: boolean;
  hasCookie?: boolean;
  hasBackup?: boolean;
  hasTotp?: boolean;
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
  attachments?: Array<{ type: 'image' | 'video' | 'file'; url: string }>;
  timestamp: string;
}

export function SocialVaultView({ fixedPlatform }: { fixedPlatform?: 'instagram' | 'facebook' }) {
  const pageRef = useRef<HTMLDivElement>(null);
  const socialMessagesContainerRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  usePageEntrance(pageRef, []);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [mode, setMode] = useState<'vault' | 'graph'>('vault');
  const [platform, setPlatform] = useState<'instagram' | 'facebook'>(fixedPlatform ?? 'instagram');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [cookieNote, setCookieNote] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [backupCodes, setBackupCodes] = useState('');
  const [pageOrIgId, setPageOrIgId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [saving, setSaving] = useState(false);

  const [liveTotp, setLiveTotp] = useState<{ code: string; secondsRemaining: number } | null>(null);
  const [totpUnavailable, setTotpUnavailable] = useState(false);
  const [vaultPreview, setVaultPreview] = useState<{
    phoneNumber: string;
    hasPassword: boolean;
    hasCookie: boolean;
    hasBackup: boolean;
  } | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['social', 'accounts'],
    queryFn: () => apiFetch<{ accounts: SocialAccount[] }>('/api/social/accounts'),
  });

  const accounts = useMemo(() => {
    const all = accountsQuery.data?.accounts ?? [];
    return fixedPlatform ? all.filter((a) => a.platform === fixedPlatform) : all;
  }, [accountsQuery.data?.accounts, fixedPlatform]);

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

  const isGraphAccount = Boolean(activeAccount && activeAccount.status !== 'vault');

  useEffect(() => {
    setLiveTotp(null);
    setTotpUnavailable(false);
    if (!activeAccount || activeAccount.status !== 'vault') {
      setVaultPreview(null);
      return;
    }

    setVaultPreview({
      phoneNumber: activeAccount.phoneNumber || '',
      hasPassword: Boolean(activeAccount.hasPassword),
      hasCookie: Boolean(activeAccount.hasCookie),
      hasBackup: Boolean(activeAccount.hasBackup),
    });

    if (activeAccount.hasTotp === false) {
      setTotpUnavailable(true);
      return;
    }

    let cancelled = false;

    async function fetchTotp() {
      if (!activeAccount) return;
      try {
        const res = await apiFetch<{ code: string; secondsRemaining: number }>(
          `/api/social/accounts/${activeAccount.id}/totp`,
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

  const convsQuery = useQuery({
    queryKey: ['social', 'conversations', selectedId],
    queryFn: () =>
      apiFetch<{ conversations: SocialConversation[] }>(
        `/api/social/accounts/${selectedId}/conversations`,
      ),
    enabled: Boolean(isGraphAccount),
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

  const socialMessages = messagesQuery.data?.messages ?? [];
  const lastSocialMessageId = socialMessages[socialMessages.length - 1]?.id;

  useEffect(() => {
    const el = socialMessagesContainerRef.current;
    if (!el || !selectedConvId || socialMessages.length === 0) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [selectedConvId, socialMessages.length, lastSocialMessageId]);

  function openAddModal() {
    setEditingId(null);
    setMode('vault');
    setPlatform(fixedPlatform ?? 'instagram');
    setName('');
    setHandle('');
    setPhoneNumber('');
    setPassword('');
    setCookieNote('');
    setTotpSecret('');
    setBackupCodes('');
    setPageOrIgId('');
    setAccessToken('');
    setModalOpen(true);
  }

  async function openEditModal(acc: SocialAccount) {
    setErrorMsg(null);
    setEditingId(acc.id);
    setMode('vault');
    setPlatform(acc.platform);
    setName(acc.name);
    setHandle(acc.handle || '');
    try {
      const res = await apiFetch<{
        phoneNumber?: string;
        secret?: string;
        cookieNote?: string;
        totpSecret?: string;
        backupCodes?: string;
      }>(`/api/social/accounts/${acc.id}/reveal`, { method: 'POST' });
      setPhoneNumber(res.phoneNumber || '');
      setPassword(res.secret || '');
      setCookieNote(res.cookieNote || '');
      setTotpSecret(res.totpSecret || '');
      setBackupCodes(res.backupCodes || '');
    } catch {
      setPhoneNumber('');
      setPassword('');
      setCookieNote('');
      setTotpSecret('');
      setBackupCodes('');
    }
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/api/social/accounts/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            platform,
            name,
            handle,
            phoneNumber,
            password,
            cookieNote,
            totpSecret,
            backupCodes,
          }),
        });
      } else {
        const res = await apiFetch<{ account: SocialAccount }>('/api/social/accounts', {
          method: 'POST',
          body: JSON.stringify(
            mode === 'vault'
              ? {
                  mode: 'vault',
                  platform,
                  name,
                  handle,
                  phoneNumber,
                  password,
                  cookieNote,
                  totpSecret,
                  backupCodes,
                }
              : { mode: 'graph', platform, name, pageOrIgId, accessToken },
          ),
        });
        setSelectedId(res.account.id);
      }

      setModalOpen(false);
      setEditingId(null);
      setName('');
      setHandle('');
      setPhoneNumber('');
      setPassword('');
      setCookieNote('');
      setTotpSecret('');
      setBackupCodes('');
      setPageOrIgId('');
      setAccessToken('');
      await queryClient.invalidateQueries({ queryKey: ['social', 'accounts'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to save account');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/social/accounts/${id}`, { method: 'DELETE' });
    if (selectedId === id) {
      setSelectedId(null);
      setSelectedConvId(null);
    }
    queryClient.invalidateQueries({ queryKey: ['social', 'accounts'] });
  }

  async function copyAccountField(
    id: string,
    field: 'handle' | 'phoneNumber' | 'secret' | 'cookieNote' | 'backupCodes',
  ) {
    setErrorMsg(null);
    if (field === 'handle') {
      const acc = accounts.find((a) => a.id === id);
      if (!acc?.handle) return;
      await navigator.clipboard.writeText(acc.handle);
      setCopiedKey(`${id}-handle`);
      setTimeout(() => setCopiedKey(null), 1500);
      return;
    }

    const res = await apiFetch<{
      phoneNumber?: string;
      secret: string;
      cookieNote?: string;
      backupCodes?: string;
    }>(`/api/social/accounts/${id}/reveal`, { method: 'POST' });

    const value =
      field === 'phoneNumber'
        ? res.phoneNumber || ''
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

  const platformTitle =
    fixedPlatform === 'instagram'
      ? 'Instagram'
      : fixedPlatform === 'facebook'
        ? 'Facebook'
        : 'Instagram / FB';

  return (
    <div ref={pageRef} className="space-y-4">
      {/* Top Account Switcher Bar */}
      <div className="nimbus-card p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
          {accounts.map((acc) => (
            <button
              key={acc.id}
              onClick={() => {
                setSelectedId(acc.id);
                setSelectedConvId(null);
              }}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border shrink-0 min-h-[36px] ${
                acc.id === selectedId
                  ? 'bg-accent-primary/15 border-accent-primary/40 text-text-primary'
                  : 'bg-bg-secondary border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              {acc.platform === 'instagram' ? (
                <InstagramLogo className="w-3.5 h-3.5 text-[#E1306C]" />
              ) : (
                <FacebookLogo className="w-3.5 h-3.5 text-[#1877F2]" />
              )}
              <span>{acc.name}</span>
              {acc.handle && (
                <span className="text-[10px] font-mono text-text-muted">{acc.handle}</span>
              )}
            </button>
          ))}

          <button
            onClick={openAddModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-bg-elevated hover:bg-white/10 text-text-primary border border-border-subtle shrink-0 min-h-[36px]"
          >
            <Plus className="w-3.5 h-3.5" /> Add {platformTitle}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(!fixedPlatform || fixedPlatform === 'instagram') && (
            <a
              href="https://www.instagram.com/direct/inbox/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E1306C]/15 border border-[#E1306C]/30 text-[#E1306C] text-xs font-medium min-h-[34px]"
            >
              <InstagramLogo className="w-3.5 h-3.5" /> Open Instagram <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {(!fixedPlatform || fixedPlatform === 'facebook') && (
            <a
              href="https://www.facebook.com/messages/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1877F2]/15 border border-[#1877F2]/30 text-[#1877F2] text-xs font-medium min-h-[34px]"
            >
              <FacebookLogo className="w-3.5 h-3.5" /> Open Facebook <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-status-danger/30 bg-status-danger/10 px-4 py-2 text-xs text-status-danger flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!activeAccount ? (
        <div className="nimbus-card p-8 text-center space-y-3">
          <div className="flex items-center justify-center gap-3">
            {(!fixedPlatform || fixedPlatform === 'instagram') && (
              <div className="w-10 h-10 rounded-xl bg-[#E1306C]/15 border border-[#E1306C]/30 text-[#E1306C] flex items-center justify-center">
                <InstagramLogo className="w-5 h-5" />
              </div>
            )}
            {(!fixedPlatform || fixedPlatform === 'facebook') && (
              <div className="w-10 h-10 rounded-xl bg-[#1877F2]/15 border border-[#1877F2]/30 text-[#1877F2] flex items-center justify-center">
                <FacebookLogo className="w-5 h-5" />
              </div>
            )}
          </div>
          <div className="text-sm font-medium text-text-primary">No {platformTitle} accounts saved</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Store your {platformTitle} username, phone number, password, live 2FA secret key, backup codes, and cookies encrypted in NIMBUS.
          </p>
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> Add {platformTitle}
          </button>
        </div>
      ) : activeAccount.status === 'vault' ? (
        <div className="nimbus-card p-3.5 max-w-md space-y-2.5">
          {/* Compact Header */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border-subtle">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                  activeAccount.platform === 'instagram'
                    ? 'bg-[#E1306C]/15 border-[#E1306C]/30 text-[#E1306C]'
                    : 'bg-[#1877F2]/15 border-[#1877F2]/30 text-[#1877F2]'
                }`}
              >
                {activeAccount.platform === 'instagram' ? (
                  <InstagramLogo className="w-4 h-4" />
                ) : (
                  <FacebookLogo className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-text-primary truncate leading-tight">
                  {activeAccount.name}
                </h2>
                <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono text-text-secondary">
                  <span className="truncate">{activeAccount.handle}</span>
                  {vaultPreview?.phoneNumber && (
                    <span className="text-accent-secondary truncate">{vaultPreview.phoneNumber}</span>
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
                title="Remove account"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Compact Live 2FA Bar */}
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

          {/* Compact Action Grid */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'handle')}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated"
            >
              {copiedKey === `${activeAccount.id}-handle` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <User className="w-3 h-3 text-text-secondary" />
              )}
              <span>Username</span>
            </button>

            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'phoneNumber')}
              disabled={!vaultPreview?.phoneNumber}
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
              onClick={() => copyAccountField(activeAccount.id, 'secret')}
              disabled={vaultPreview ? !vaultPreview.hasPassword : false}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated disabled:opacity-40"
            >
              {copiedKey === `${activeAccount.id}-secret` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <KeyRound className="w-3 h-3 text-text-secondary" />
              )}
              <span>Password</span>
            </button>

            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'backupCodes')}
              disabled={vaultPreview ? !vaultPreview.hasBackup : false}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated disabled:opacity-40"
            >
              {copiedKey === `${activeAccount.id}-backupCodes` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <FileKey className="w-3 h-3 text-text-secondary" />
              )}
              <span>Backup</span>
            </button>

            <button
              type="button"
              onClick={() => copyAccountField(activeAccount.id, 'cookieNote')}
              disabled={vaultPreview ? !vaultPreview.hasCookie : false}
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-bg-secondary border border-border-subtle text-[11px] font-medium hover:bg-bg-elevated disabled:opacity-40"
            >
              {copiedKey === `${activeAccount.id}-cookieNote` ? (
                <Check className="w-3 h-3 text-status-success" />
              ) : (
                <Cookie className="w-3 h-3 text-text-secondary" />
              )}
              <span>Cookie</span>
            </button>

            <a
              href={getDirectUrl(activeAccount.platform)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md bg-accent-primary text-bg-primary text-[11px] font-medium hover:opacity-90"
            >
              <span>Open {activeAccount.platform === 'instagram' ? 'IG' : 'FB'}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      ) : (
        /* Meta Graph API Live Inbox */
        <div className="nimbus-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[600px]">
          <div className={`lg:col-span-4 border-r border-border-subtle flex flex-col ${selectedConvId ? 'hidden lg:flex' : 'flex'}`}>
            <div className="p-3 border-b border-border-subtle flex items-center justify-between">
              <div className="text-xs font-medium text-text-primary flex items-center gap-2">
                {activeAccount.name}
                <span className="text-[10px] font-mono text-text-muted">({activeAccount.platform})</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => convsQuery.refetch()}
                  className="p-1.5 text-text-muted hover:text-text-primary"
                  title="Refresh"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(activeAccount.id)}
                  className="p-1.5 text-text-muted hover:text-status-danger"
                  title="Remove account"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border-subtle max-h-[600px]">
              {convsQuery.isLoading ? (
                <div className="p-6 text-center text-xs text-text-muted">Loading inbox...</div>
              ) : conversations.length === 0 ? (
                <div className="p-6 text-center text-xs text-text-muted">No conversations found.</div>
              ) : (
                conversations.map((conv) => (
                  <button
                    key={conv.id}
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-2 ${
                      conv.id === selectedConvId ? 'bg-bg-elevated' : 'hover:bg-bg-secondary'
                    }`}
                  >
                    <div className="text-xs font-medium text-text-primary truncate">{conv.name}</div>
                    {conv.updatedAt && (
                      <div className="text-[10px] text-text-muted shrink-0">
                        {new Date(conv.updatedAt).toLocaleDateString()}
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>

          <div className={`lg:col-span-8 flex flex-col ${!selectedConvId ? 'hidden lg:flex' : 'flex'}`}>
            {!activeConv ? (
              <div className="flex-1 flex items-center justify-center text-xs text-text-muted p-6">
                Select a conversation to view and reply.
              </div>
            ) : (
              <>
                <div className="p-3.5 border-b border-border-subtle flex items-center gap-2.5">
                  <button
                    onClick={() => setSelectedConvId(null)}
                    className="lg:hidden p-1.5 rounded-lg bg-bg-secondary text-text-secondary"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="text-sm font-medium text-text-primary">{activeConv.name}</div>
                </div>

                <div ref={socialMessagesContainerRef} className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[480px] bg-bg-primary/40">
                  {messagesQuery.isLoading ? (
                    <div className="text-center text-xs text-text-muted py-6">Loading messages...</div>
                  ) : (
                    (messagesQuery.data?.messages ?? []).map((msg) => (
                      <div key={msg.id} className={`flex ${msg.fromMe ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-xl px-3.5 py-2 text-xs ${
                            msg.fromMe
                              ? 'bg-accent-primary text-bg-primary'
                              : 'bg-bg-elevated text-text-primary border border-border-subtle'
                          }`}
                        >
                          {!msg.fromMe && msg.senderName && (
                            <div className="text-[10px] font-medium text-accent-secondary mb-0.5">
                              {msg.senderName}
                            </div>
                          )}
                          {(msg.attachments ?? []).map((att, idx) =>
                            att.type === 'image' ? (
                              <a
                                key={idx}
                                href={att.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block mb-1.5"
                              >
                                <img
                                  src={att.url}
                                  alt="Attachment"
                                  className="max-w-full max-h-64 rounded-lg object-cover border border-border-subtle"
                                />
                              </a>
                            ) : att.type === 'video' ? (
                              <video
                                key={idx}
                                controls
                                preload="metadata"
                                playsInline
                                src={att.url}
                                className="max-w-full max-h-72 rounded-lg border border-border-subtle mb-1.5 bg-black"
                              />
                            ) : (
                              <a
                                key={idx}
                                href={att.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-block underline text-[11px] mb-1"
                              >
                                Open attachment
                              </a>
                            ),
                          )}
                          {msg.body && <div className="whitespace-pre-wrap break-words">{msg.body}</div>}
                          <div className={`text-[10px] mt-1 ${msg.fromMe ? 'text-bg-primary/70' : 'text-text-muted'}`}>
                            {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleSend} className="p-3 border-t border-border-subtle flex items-center gap-2">
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="Reply..."
                    className="nimbus-input flex-1 px-3.5 py-2 text-sm min-h-[42px]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draftText.trim() || !activeConv.recipientId}
                    className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium min-h-[42px] flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>Send</span>
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setModalOpen(false)} />
          <form
            onSubmit={handleSave}
            autoComplete="off"
            className="relative w-full max-w-md max-h-[90vh] overflow-y-auto nimbus-card bg-bg-elevated p-5 space-y-3.5 z-10"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-primary">
                {editingId ? `Edit ${platformTitle} Account` : `Add ${platformTitle}`}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-text-muted hover:text-text-primary">
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editingId && (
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
            )}

            <div className={fixedPlatform ? '' : 'grid grid-cols-2 gap-3'}>
              {!fixedPlatform && (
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
              )}
              <div>
                <label className="block text-xs text-text-secondary mb-1">Account Label</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={platform === 'facebook' ? 'Personal FB' : 'Personal IG'}
                  className="nimbus-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>

            {mode === 'vault' || editingId ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-text-secondary mb-1">Username / Email</label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={handle}
                      onChange={(e) => setHandle(e.target.value)}
                      placeholder="@yourhandle"
                      className="nimbus-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-text-secondary mb-1">Phone Number</label>
                    <input
                      type="text"
                      autoComplete="off"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+258863153302"
                      className="nimbus-input w-full px-3 py-2 text-xs font-mono"
                    />
                  </div>
                </div>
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
              <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium flex items-center gap-1.5"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingId ? 'Save Changes' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

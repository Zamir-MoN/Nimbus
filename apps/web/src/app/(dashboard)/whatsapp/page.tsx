'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  QrCode,
  RefreshCw,
  PowerOff,
  Trash2,
  Edit3,
  Search,
  Send,
  ArrowLeft,
  Info,
  Users,
  User,
  FileText,
  Image as ImageIcon,
  Mic,
  Video,
  Check,
  CheckCheck,
  X,
  Loader2,
  Paperclip,
  Smile,
  Download,
  MessageSquarePlus,
  Copy,
} from 'lucide-react';
import type {
  WhatsAppAccountDTO,
  WhatsAppChatDTO,
  WhatsAppMessageDTO,
} from '@nimbus/shared';
import { apiFetch, ApiError, formatBytes } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';
import { CountryLabelPicker } from '@/components/whatsapp/CountryLabelPicker';
import { WhatsAppLogo } from '@/components/brand/NimbusLogo';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🙏', '🔥', '✅', '👀', '🎉', '👌', '🤝', '⚡', '🚀'];

export default function WhatsAppPage() {
  const queryClient = useQueryClient();
  const pageRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  usePageEntrance(pageRef, []);

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [selectedChatJid, setSelectedChatJid] = useState<string | null>(null);
  const [showContactInfo, setShowContactInfo] = useState(false);
  const [chatFilter, setChatFilter] = useState<'all' | 'unread' | 'groups'>('all');
  const [chatSearch, setChatSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reactingId, setReactingId] = useState<string | null>(null);

  async function handleReact(m: WhatsAppMessageDTO, emoji: string) {
    if (!selectedAccountId || !selectedChatJid) return;
    const myExisting = (m.reactions ?? []).find((r) => r.fromMe && r.emoji === emoji);
    const nextEmoji = myExisting ? '' : emoji;
    setReactingId(null);
    try {
      await apiFetch(`/api/whatsapp/accounts/${selectedAccountId}/react`, {
        method: 'POST',
        body: JSON.stringify({
          chatJid: selectedChatJid,
          targetMessageId: m.messageId,
          targetFromMe: m.fromMe,
          emoji: nextEmoji,
        }),
      });
      queryClient.invalidateQueries({
        queryKey: ['whatsapp', 'messages', selectedAccountId, selectedChatJid],
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to send reaction');
    }
  }

  // Attachment state
  const [pendingAttachment, setPendingAttachment] = useState<{
    file: File;
    base64: string;
    previewUrl: string | null;
  } | null>(null);

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatName, setNewChatName] = useState('');
  const [newName, setNewName] = useState('');
  const [newLabel, setNewLabel] = useState('🇮🇳 India (+91)');
  const [editingAccount, setEditingAccount] = useState<WhatsAppAccountDTO | null>(null);
  const [qrModalAccountId, setQrModalAccountId] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['whatsapp', 'accounts'],
    queryFn: () => apiFetch<{ accounts: WhatsAppAccountDTO[] }>('/api/whatsapp/accounts'),
    refetchInterval: 6000,
  });

  const accounts = accountsQuery.data?.accounts ?? [];

  useEffect(() => {
    if (!selectedAccountId && accounts.length > 0) {
      setSelectedAccountId(accounts[0].id);
    } else if (selectedAccountId && !accounts.some((a) => a.id === selectedAccountId)) {
      setSelectedAccountId(accounts[0]?.id ?? null);
      setSelectedChatJid(null);
    }
  }, [accounts, selectedAccountId]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId],
  );

  const qrAccount = useMemo(
    () => accounts.find((a) => a.id === qrModalAccountId) ?? null,
    [accounts, qrModalAccountId],
  );

  useEffect(() => {
    if (qrAccount && qrAccount.status === 'connected') {
      setQrModalAccountId(null);
    }
  }, [qrAccount]);

  const chatsQuery = useQuery({
    queryKey: ['whatsapp', 'chats', selectedAccountId, chatSearch],
    queryFn: () =>
      apiFetch<{ chats: WhatsAppChatDTO[] }>(
        `/api/whatsapp/accounts/${selectedAccountId}/chats?q=${encodeURIComponent(chatSearch)}`,
      ),
    enabled: Boolean(selectedAccountId),
  });

  const allChats = chatsQuery.data?.chats ?? [];
  const chats = useMemo(() => {
    if (chatFilter === 'unread') return allChats.filter((c) => c.unreadCount > 0);
    if (chatFilter === 'groups') return allChats.filter((c) => c.isGroup);
    return allChats;
  }, [allChats, chatFilter]);

  const activeChat = useMemo(
    () => allChats.find((c) => c.jid === selectedChatJid) ?? null,
    [allChats, selectedChatJid],
  );

  const messagesQuery = useQuery({
    queryKey: ['whatsapp', 'messages', selectedAccountId, selectedChatJid, messageSearch],
    queryFn: () =>
      apiFetch<{ messages: WhatsAppMessageDTO[] }>(
        `/api/whatsapp/accounts/${selectedAccountId}/chats/${encodeURIComponent(
          selectedChatJid!,
        )}/messages?q=${encodeURIComponent(messageSearch)}`,
      ),
    enabled: Boolean(selectedAccountId && selectedChatJid),
  });

  const messages = messagesQuery.data?.messages ?? [];
  const lastMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el || !selectedChatJid || messages.length === 0) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [messages.length, lastMessageId, selectedChatJid]);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    try {
      const res = await apiFetch<{ account: WhatsAppAccountDTO }>('/api/whatsapp/accounts', {
        method: 'POST',
        body: JSON.stringify({ name: newName.trim(), label: newLabel.trim() }),
      });
      setAddModalOpen(false);
      setNewName('');
      setSelectedAccountId(res.account.id);
      setSelectedChatJid(null);
      queryClient.invalidateQueries({ queryKey: ['whatsapp', 'accounts'] });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to create account');
    }
  }

  async function handleUpdateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAccount) return;
    setActionError(null);
    try {
      await apiFetch(`/api/whatsapp/accounts/${editingAccount.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: newName.trim(), label: newLabel.trim() }),
      });
      setEditingAccount(null);
      queryClient.invalidateQueries({ queryKey: ['whatsapp', 'accounts'] });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to update account');
    }
  }

  async function handleDeleteAccount(id: string) {
    if (!confirm('Remove this WhatsApp account and clear its encrypted session?')) return;
    await apiFetch(`/api/whatsapp/accounts/${id}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['whatsapp', 'accounts'] });
  }

  async function handleConnect(id: string) {
    setActionError(null);
    setQrModalAccountId(id);
    try {
      await apiFetch(`/api/whatsapp/accounts/${id}/connect`, { method: 'POST' });
      queryClient.invalidateQueries({ queryKey: ['whatsapp', 'accounts'] });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to start connection');
    }
  }

  async function handleDisconnect(id: string) {
    await apiFetch(`/api/whatsapp/accounts/${id}/disconnect`, { method: 'POST' });
    queryClient.invalidateQueries({ queryKey: ['whatsapp', 'accounts'] });
  }

  async function handleReconnect(id: string) {
    setActionError(null);
    try {
      await apiFetch(`/api/whatsapp/accounts/${id}/reconnect`, { method: 'POST' });
      queryClient.invalidateQueries({ queryKey: ['whatsapp', 'accounts'] });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Reconnect failed');
    }
  }

  async function handleStartNewChat(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAccountId) return;
    setActionError(null);
    try {
      const res = await apiFetch<{ chat: WhatsAppChatDTO }>(
        `/api/whatsapp/accounts/${selectedAccountId}/chats/new`,
        {
          method: 'POST',
          body: JSON.stringify({ phone: newChatPhone.trim(), name: newChatName.trim() }),
        },
      );
      setNewChatModalOpen(false);
      setNewChatPhone('');
      setNewChatName('');
      await queryClient.invalidateQueries({ queryKey: ['whatsapp', 'chats', selectedAccountId] });
      setSelectedChatJid(res.chat.jid);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to start chat');
    }
  }

  function handleSelectAttachment(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      setActionError('Attachment must be under 6 MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      setPendingAttachment({
        file,
        base64,
        previewUrl: file.type.startsWith('image/') ? result : null,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAccountId || !selectedChatJid || sending) return;
    if (!draftText.trim() && !pendingAttachment) return;

    setSending(true);
    setActionError(null);
    setEmojiOpen(false);

    try {
      if (pendingAttachment) {
        await apiFetch(`/api/whatsapp/accounts/${selectedAccountId}/send-media`, {
          method: 'POST',
          body: JSON.stringify({
            chatJid: selectedChatJid,
            base64: pendingAttachment.base64,
            mimeType: pendingAttachment.file.type || 'application/octet-stream',
            fileName: pendingAttachment.file.name,
            caption: draftText.trim() || undefined,
          }),
        });
        setPendingAttachment(null);
        setDraftText('');
      } else {
        await apiFetch(`/api/whatsapp/accounts/${selectedAccountId}/send`, {
          method: 'POST',
          body: JSON.stringify({ chatJid: selectedChatJid, text: draftText.trim() }),
        });
        setDraftText('');
      }

      queryClient.invalidateQueries({
        queryKey: ['whatsapp', 'messages', selectedAccountId, selectedChatJid],
      });
      queryClient.invalidateQueries({
        queryKey: ['whatsapp', 'chats', selectedAccountId],
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }

  function copyText(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1200);
  }

  return (
    <div ref={pageRef} className="space-y-4">
      {/* Header Account Switcher & Controls */}
      <div className="nimbus-card p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
          <div className="w-9 h-9 rounded-lg bg-status-success/15 border border-status-success/30 text-status-success flex items-center justify-center shrink-0">
            <WhatsAppLogo className="w-5 h-5" />
          </div>
          {accounts.map((acc) => {
            const active = acc.id === selectedAccountId;
            return (
              <button
                key={acc.id}
                onClick={() => {
                  setSelectedAccountId(acc.id);
                  setSelectedChatJid(null);
                  setShowContactInfo(false);
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border shrink-0 transition-colors min-h-[40px] ${active
                  ? 'bg-accent-primary/15 border-accent-primary/40 text-text-primary'
                  : 'bg-bg-secondary border-border-subtle text-text-secondary hover:text-text-primary'
                  }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${acc.status === 'connected'
                    ? 'bg-status-success'
                    : acc.status === 'qr_ready' || acc.status === 'connecting' || acc.status === 'reconnecting'
                      ? 'bg-status-warning'
                      : acc.status === 'error' || acc.status === 'expired'
                        ? 'bg-status-danger'
                        : 'bg-text-muted'
                    }`}
                />
                <span>{acc.name}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-elevated text-text-muted">
                  {acc.label}
                </span>
              </button>
            );
          })}

          <button
            onClick={() => {
              setNewName('');
              setNewLabel('🇮🇳 India (+91)');
              setAddModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-bg-elevated hover:bg-white/10 text-text-primary border border-border-subtle shrink-0 min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" /> Add Account
          </button>
        </div>

        {activeAccount && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-text-muted mr-1">
              {activeAccount.phoneNumber ? `+${activeAccount.phoneNumber}` : activeAccount.status}
            </span>

            {activeAccount.status !== 'connected' ? (
              <button
                onClick={() => handleConnect(activeAccount.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent-primary text-bg-primary hover:opacity-90 min-h-[36px]"
              >
                <QrCode className="w-3.5 h-3.5" /> Pair QR
              </button>
            ) : (
              <button
                onClick={() => handleDisconnect(activeAccount.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[36px]"
              >
                <PowerOff className="w-3.5 h-3.5" /> Disconnect
              </button>
            )}

            <button
              onClick={() => handleReconnect(activeAccount.id)}
              className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[36px]"
              title="Reconnect"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => {
                setEditingAccount(activeAccount);
                setNewName(activeAccount.name);
                setNewLabel(activeAccount.label);
              }}
              className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[36px]"
              title="Rename / Label"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => handleDeleteAccount(activeAccount.id)}
              className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-status-danger hover:bg-status-danger/10 min-h-[36px]"
              title="Remove Account"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div className="rounded-lg border border-status-danger/30 bg-status-danger/10 px-4 py-2.5 text-xs text-status-danger flex items-center justify-between">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {activeAccount?.lastError && (
        <div className="rounded-lg border border-status-warning/30 bg-status-warning/10 px-4 py-2.5 text-xs text-status-warning flex items-center justify-between gap-2">
          <span>{activeAccount.lastError}</span>
          {activeAccount.status !== 'connected' && (
            <button
              onClick={() => handleReconnect(activeAccount.id)}
              className="px-2.5 py-1 rounded bg-status-warning/20 text-status-warning font-medium shrink-0"
            >
              Reconnect
            </button>
          )}
        </div>
      )}

      {/* Main Chat Workspace */}
      {!activeAccount ? (
        <div className="nimbus-card p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-status-success/15 border border-status-success/30 text-status-success flex items-center justify-center mx-auto">
            <WhatsAppLogo className="w-6 h-6" />
          </div>
          <div className="text-sm font-medium text-text-primary">No WhatsApp accounts yet</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Add your Personal, Work, or Business WhatsApp numbers to manage them independently with persistent cloud sessions.
          </p>
          <button
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> Add WhatsApp Account
          </button>
        </div>
      ) : (
        <div className="nimbus-card overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-15rem)] min-h-[520px]">
          {/* Left Panel: Chat List */}
          <div
            className={`md:col-span-4 lg:col-span-3 border-r border-border-subtle flex flex-col min-h-0 ${selectedChatJid ? 'hidden md:flex' : 'flex'
              }`}
          >
            <div className="p-3 border-b border-border-subtle space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    placeholder="Search chats..."
                    className="nimbus-input w-full pl-8 pr-3 py-2 text-xs"
                  />
                </div>
                <button
                  onClick={() => setNewChatModalOpen(true)}
                  disabled={activeAccount.status !== 'connected'}
                  title="New chat by phone number"
                  className="p-2 rounded-lg bg-bg-elevated border border-border-subtle text-text-primary hover:bg-white/10 disabled:opacity-40 min-h-[34px] min-w-[34px] flex items-center justify-center"
                >
                  <MessageSquarePlus className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1 text-[11px]">
                {(['all', 'unread', 'groups'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setChatFilter(f)}
                    className={`px-2.5 py-1 rounded-md capitalize transition-colors ${chatFilter === f
                      ? 'bg-accent-primary/15 text-accent-primary font-medium'
                      : 'text-text-muted hover:text-text-primary'
                      }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
              {chatsQuery.isLoading ? (
                <div className="p-4 text-xs text-text-muted">Loading chats...</div>
              ) : chats.length === 0 ? (
                <div className="p-6 text-center text-xs text-text-muted">
                  {activeAccount.status === 'connected'
                    ? 'No conversations match this filter.'
                    : 'Pair or reconnect this account to sync conversations.'}
                </div>
              ) : (
                chats.map((chat) => {
                  const selected = chat.jid === selectedChatJid;
                  return (
                    <button
                      key={chat.id}
                      onClick={() => setSelectedChatJid(chat.jid)}
                      className={`w-full text-left p-3 flex items-start gap-3 transition-colors min-h-[60px] ${selected ? 'bg-bg-elevated' : 'hover:bg-bg-secondary/70'
                        }`}
                    >
                      {chat.avatarUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={chat.avatarUrl}
                          alt={chat.name}
                          className="w-9 h-9 rounded-full object-cover shrink-0 border border-border-subtle"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-accent-primary/15 text-accent-primary flex items-center justify-center shrink-0">
                          {chat.isGroup ? <Users className="w-4 h-4" /> : <User className="w-4 h-4" />}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-text-primary truncate">
                            {chat.name}
                          </span>
                          {chat.lastMessageAt && (
                            <span className="text-[10px] text-text-muted shrink-0">
                              {new Date(chat.lastMessageAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-[11px] text-text-secondary truncate">
                            {chat.lastMessageText || 'No messages'}
                          </span>
                          {chat.unreadCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-accent-primary text-bg-primary text-[10px] font-semibold shrink-0">
                              {chat.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Middle Panel: Conversation */}
          <div
            className={`${showContactInfo ? 'md:col-span-5 lg:col-span-6' : 'md:col-span-8 lg:col-span-9'
              } flex flex-col min-h-0 ${selectedChatJid ? 'flex' : 'hidden md:flex'}`}
          >
            {!activeChat ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-text-primary">Select a conversation</p>
                  <p className="text-xs text-text-muted">
                    Active account: {activeAccount.name} ({activeAccount.label})
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Conversation Header */}
                <div className="px-4 py-2.5 border-b border-border-subtle bg-bg-secondary/60 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <button
                      onClick={() => setSelectedChatJid(null)}
                      className="md:hidden p-1.5 -ml-1.5 text-text-secondary hover:text-text-primary min-h-[40px] min-w-[40px] flex items-center justify-center"
                      aria-label="Back to chats"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    {activeChat.avatarUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={activeChat.avatarUrl}
                        alt={activeChat.name}
                        className="w-8 h-8 rounded-full object-cover shrink-0 border border-border-subtle"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-accent-primary/15 text-accent-primary flex items-center justify-center shrink-0">
                        {activeChat.isGroup ? <Users className="w-4 h-4" /> : <User className="w-4 h-4" />}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-text-primary truncate">
                        {activeChat.name}
                      </div>
                      <div className="text-[11px] font-mono text-text-muted truncate">
                        {activeChat.jid}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={messageSearch}
                      onChange={(e) => setMessageSearch(e.target.value)}
                      placeholder="Find in chat..."
                      className="nimbus-input hidden sm:block px-2.5 py-1 text-xs w-40"
                    />
                    <button
                      onClick={() => setShowContactInfo((s) => !s)}
                      className={`p-2 rounded-lg border transition-colors ${showContactInfo
                        ? 'bg-accent-primary/15 border-accent-primary/40 text-accent-primary'
                        : 'border-border-subtle text-text-secondary hover:text-text-primary'
                        }`}
                      title="Contact info"
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Messages */}
                <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-bg-primary/40">
                  {messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-xs text-text-muted">
                      No messages in this conversation yet.
                    </div>
                  ) : (
                    messages.map((m) => {
                      const groupedReactions = (m.reactions ?? []).reduce<
                        Array<{ emoji: string; count: number; fromMe: boolean }>
                      >((acc, r) => {
                        const existing = acc.find((item) => item.emoji === r.emoji);
                        if (existing) {
                          existing.count += 1;
                          if (r.fromMe) existing.fromMe = true;
                        } else {
                          acc.push({ emoji: r.emoji, count: 1, fromMe: r.fromMe });
                        }
                        return acc;
                      }, []);

                      return (
                      <div
                        key={m.id}
                        className={`group flex ${m.fromMe ? 'justify-end' : 'justify-start'} ${
                          groupedReactions.length > 0 ? 'mb-3.5' : ''
                        }`}
                      >
                        <div
                          className={`relative max-w-[85%] sm:max-w-[70%] rounded-xl px-3.5 py-2 text-xs leading-relaxed ${m.fromMe
                            ? 'bg-accent-primary/20 border border-accent-primary/30 text-text-primary'
                            : 'bg-bg-elevated border border-border-subtle text-text-primary'
                            }`}
                        >
                          {/* Hover Quick Reaction Picker */}
                          <div
                            className={`absolute -top-8 ${
                              m.fromMe ? 'right-0' : 'left-0'
                            } z-20 flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-bg-elevated border border-border-subtle shadow-lg transition-opacity ${
                              reactingId === m.id
                                ? 'opacity-100 pointer-events-auto'
                                : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
                            }`}
                          >
                            {['👍', '❤️', '😂', '😮', '😢', '🙏'].map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleReact(m, emoji)}
                                className="w-6 h-6 rounded-full hover:bg-white/10 flex items-center justify-center text-sm leading-none"
                                title={`React ${emoji}`}
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                          {!m.fromMe && activeChat.isGroup && m.senderName && (
                            <div className="text-[10px] font-semibold text-accent-secondary mb-0.5">
                              {m.senderName}
                            </div>
                          )}

                          {/* Image / Sticker Inline Preview */}
                          {(m.type === 'image' || m.type === 'sticker') && m.mediaUrl && (
                            <button
                              type="button"
                              onClick={() => setLightboxUrl(m.mediaUrl)}
                              className="block mb-1.5 rounded-lg overflow-hidden border border-border-subtle"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={m.mediaUrl}
                                alt={m.body || 'Image'}
                                className="max-h-60 w-auto object-contain"
                              />
                            </button>
                          )}

                          {/* Audio / Voice Message Player */}
                          {m.type === 'audio' && m.mediaUrl && (
                            <div className="mb-1.5">
                              <audio controls src={m.mediaUrl} className="h-8 max-w-[240px]" />
                            </div>
                          )}

                          {/* Video Player */}
                          {m.type === 'video' && m.mediaUrl && (
                            <div className="mb-1.5 rounded-lg overflow-hidden">
                              <video controls src={m.mediaUrl} className="max-h-60 w-auto" />
                            </div>
                          )}

                          {/* Document Download / Media Badge */}
                          {m.type !== 'text' && !m.mediaUrl && (
                            <div className="flex items-center gap-1.5 text-[11px] text-accent-secondary mb-1">
                              {m.type === 'image' && <ImageIcon className="w-3.5 h-3.5" />}
                              {m.type === 'document' && <FileText className="w-3.5 h-3.5" />}
                              {m.type === 'audio' && <Mic className="w-3.5 h-3.5" />}
                              {m.type === 'video' && <Video className="w-3.5 h-3.5" />}
                              <span>
                                {m.mediaFileName || m.type.toUpperCase()}
                                {m.mediaSizeBytes ? ` (${formatBytes(m.mediaSizeBytes)})` : ''}
                              </span>
                            </div>
                          )}

                          {m.type === 'document' && m.mediaUrl && (
                            <a
                              href={m.mediaUrl}
                              download={m.mediaFileName || 'document'}
                              className="flex items-center gap-2 p-2 rounded-lg bg-bg-secondary/70 border border-border-subtle text-accent-secondary hover:underline mb-1.5"
                            >
                              <FileText className="w-4 h-4 shrink-0" />
                              <span className="truncate flex-1">{m.mediaFileName || 'Download file'}</span>
                              <Download className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          )}

                          {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}

                          <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-text-muted">
                            {m.body && (
                              <button
                                type="button"
                                onClick={() => copyText(m.id, m.body!)}
                                className="opacity-0 group-hover:opacity-100 transition-opacity hover:text-text-primary"
                                title="Copy text"
                              >
                                {copiedId === m.id ? (
                                  <Check className="w-3 h-3 text-status-success" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                            <span>
                              {new Date(m.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {m.fromMe && (
                              <span
                                title={
                                  m.status === 'read'
                                    ? 'Read'
                                    : m.status === 'delivered'
                                      ? 'Delivered'
                                      : 'Sent'
                                }
                              >
                                {m.status === 'read' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
                                ) : m.status === 'delivered' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-text-secondary" />
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-text-muted" />
                                )}
                              </span>
                            )}
                          </div>

                          {/* WhatsApp-style Reaction Pill */}
                          {groupedReactions.length > 0 && (
                            <div
                              className={`absolute -bottom-3 ${
                                m.fromMe ? 'right-2' : 'left-2'
                              } flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-bg-card border border-border-subtle shadow-md text-[11px]`}
                            >
                              {groupedReactions.map((r) => (
                                <button
                                  key={r.emoji}
                                  type="button"
                                  onClick={() => handleReact(m, r.emoji)}
                                  className={`inline-flex items-center gap-0.5 rounded-full px-1 ${
                                    r.fromMe ? 'text-accent-primary' : 'text-text-primary'
                                  }`}
                                  title={r.fromMe ? 'Click to remove your reaction' : 'Click to react'}
                                >
                                  <span>{r.emoji}</span>
                                  {r.count > 1 && <span className="text-[10px]">{r.count}</span>}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Pending Attachment Preview */}
                {pendingAttachment && (
                  <div className="px-4 py-2 border-t border-border-subtle bg-bg-elevated flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {pendingAttachment.previewUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={pendingAttachment.previewUrl}
                          alt="Preview"
                          className="w-10 h-10 rounded object-cover"
                        />
                      ) : (
                        <FileText className="w-5 h-5 text-accent-primary shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-text-primary truncate">{pendingAttachment.file.name}</div>
                        <div className="text-[11px] text-text-muted">
                          {formatBytes(pendingAttachment.file.size)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingAttachment(null)}
                      className="text-text-muted hover:text-text-primary"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Composer */}
                <div className="relative">
                  {emojiOpen && (
                    <div className="absolute bottom-16 left-3 nimbus-card bg-bg-elevated p-2 flex flex-wrap gap-1 w-56 shadow-xl z-20">
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => setDraftText((t) => t + em)}
                          className="w-8 h-8 rounded hover:bg-bg-card flex items-center justify-center text-base"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={handleSendMessage}
                    className="p-3 border-t border-border-subtle bg-bg-secondary/60 flex items-center gap-2"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      onChange={handleSelectAttachment}
                    />
                    <button
                      type="button"
                      disabled={activeAccount.status !== 'connected'}
                      onClick={() => setEmojiOpen((o) => !o)}
                      className="p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-elevated disabled:opacity-40 min-h-[40px]"
                      title="Emojis"
                    >
                      <Smile className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={activeAccount.status !== 'connected'}
                      onClick={() => fileInputRef.current?.click()}
                      className="p-2 rounded-lg text-text-secondary hover:text-text-primary hover:bg-bg-elevated disabled:opacity-40 min-h-[40px]"
                      title="Attach image, document, or audio"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>

                    <input
                      type="text"
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      disabled={activeAccount.status !== 'connected'}
                      placeholder={
                        activeAccount.status === 'connected'
                          ? pendingAttachment
                            ? 'Add a caption (optional)...'
                            : 'Type a message...'
                          : 'Account disconnected — click Reconnect above to send'
                      }
                      className="nimbus-input flex-1 px-3.5 py-2.5 text-xs min-h-[42px]"
                    />
                    <button
                      type="submit"
                      disabled={
                        sending ||
                        activeAccount.status !== 'connected' ||
                        (!draftText.trim() && !pendingAttachment)
                      }
                      className="px-4 py-2.5 rounded-lg bg-accent-primary text-bg-primary font-medium text-xs flex items-center gap-1.5 disabled:opacity-50 min-h-[42px]"
                    >
                      {sending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span className="hidden sm:inline">Send</span>
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>

          {/* Optional Right Panel: Contact Info */}
          {showContactInfo && activeChat && (
            <div className="hidden md:flex md:col-span-3 border-l border-border-subtle bg-bg-secondary/40 flex-col p-4 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">Contact Info</span>
                <button
                  onClick={() => setShowContactInfo(false)}
                  className="text-text-muted hover:text-text-primary"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-col items-center text-center py-3 border-b border-border-subtle">
                {activeChat.avatarUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={activeChat.avatarUrl}
                    alt={activeChat.name}
                    className="w-14 h-14 rounded-full object-cover mb-2 border border-border-subtle"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-accent-primary/15 text-accent-primary flex items-center justify-center mb-2">
                    {activeChat.isGroup ? <Users className="w-6 h-6" /> : <User className="w-6 h-6" />}
                  </div>
                )}
                <div className="text-sm font-medium text-text-primary">{activeChat.name}</div>
                <div className="text-[11px] font-mono text-text-muted mt-0.5 break-all">
                  {activeChat.jid}
                </div>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-text-muted">Type</span>
                  <span className="text-text-primary">{activeChat.isGroup ? 'Group' : 'Direct'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Account</span>
                  <span className="text-text-primary">{activeAccount.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Loaded Messages</span>
                  <span className="text-text-primary font-mono">{messages.length}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Media Items</span>
                  <span className="text-text-primary font-mono">
                    {messages.filter((m) => m.type !== 'text' && m.type !== 'system').length}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Chat Modal */}
      {newChatModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setNewChatModalOpen(false)} />
          <form
            onSubmit={handleStartNewChat}
            className="relative w-full max-w-sm nimbus-card bg-bg-elevated p-5 space-y-4 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">New Conversation</h3>
            <div>
              <label className="block text-xs text-text-secondary mb-1">
                Phone Number (with country code)
              </label>
              <input
                type="text"
                required
                value={newChatPhone}
                onChange={(e) => setNewChatPhone(e.target.value)}
                placeholder="e.g. 919876543210"
                className="nimbus-input w-full px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Contact Name (optional)</label>
              <input
                type="text"
                value={newChatName}
                onChange={(e) => setNewChatName(e.target.value)}
                placeholder="e.g. Alex"
                className="nimbus-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewChatModalOpen(false)}
                className="px-3 py-2 rounded-lg text-xs text-text-secondary hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
              >
                Open Chat
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Account Modal */}
      {(addModalOpen || editingAccount) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => {
              setAddModalOpen(false);
              setEditingAccount(null);
            }}
          />
          <form
            onSubmit={editingAccount ? handleUpdateAccount : handleCreateAccount}
            className="relative w-full max-w-sm nimbus-card bg-bg-elevated p-5 space-y-4 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">
              {editingAccount ? 'Edit WhatsApp Account' : 'Add WhatsApp Account'}
            </h3>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Account Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Primary Phone"
                className="nimbus-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Country / Label</label>
              <CountryLabelPicker value={newLabel} onChange={setNewLabel} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setAddModalOpen(false);
                  setEditingAccount(null);
                }}
                className="px-3 py-2 rounded-lg text-xs text-text-secondary hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
              >
                {editingAccount ? 'Save' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR Pairing Modal */}
      {qrModalAccountId && qrAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60" onClick={() => setQrModalAccountId(null)} />
          <div className="relative w-full max-w-sm nimbus-card bg-bg-elevated p-6 text-center space-y-4 z-10">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-text-primary">
                Pair {qrAccount.name}
              </h3>
              <button onClick={() => setQrModalAccountId(null)} className="text-text-muted hover:text-text-primary">
                <X className="w-4 h-4" />
              </button>
            </div>

            {qrAccount.qrCodeDataUrl ? (
              <div className="bg-text-primary p-3 rounded-xl inline-block mx-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrAccount.qrCodeDataUrl}
                  alt="WhatsApp QR Code"
                  className="w-56 h-56"
                />
              </div>
            ) : (
              <div className="h-56 flex flex-col items-center justify-center gap-2 text-xs text-text-secondary">
                <Loader2 className="w-6 h-6 animate-spin text-accent-primary" />
                <span>Generating QR code ({qrAccount.status})...</span>
              </div>
            )}

            <p className="text-xs text-text-secondary">
              Open WhatsApp on your phone → Linked Devices → Link a Device, then scan this QR code.
            </p>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Full preview"
            className="max-h-[90vh] max-w-[90vw] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}

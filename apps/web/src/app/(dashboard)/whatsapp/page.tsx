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
  Smartphone,
} from 'lucide-react';
import type {
  WhatsAppAccountDTO,
  WhatsAppChatDTO,
  WhatsAppMessageDTO,
} from '@nimbus/shared';
import { apiFetch, ApiError, formatBytes } from '@/lib/api';
import { usePageEntrance } from '@/lib/gsap';

export default function WhatsAppPage() {
  const queryClient = useQueryClient();
  const pageRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  usePageEntrance(pageRef, []);

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [selectedChatJid, setSelectedChatJid] = useState<string | null>(null);
  const [showContactInfo, setShowContactInfo] = useState(false);
  const [chatSearch, setChatSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLabel, setNewLabel] = useState('Personal');
  const [editingAccount, setEditingAccount] = useState<WhatsAppAccountDTO | null>(null);
  const [qrModalAccountId, setQrModalAccountId] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['whatsapp', 'accounts'],
    queryFn: () => apiFetch<{ accounts: WhatsAppAccountDTO[] }>('/api/whatsapp/accounts'),
    refetchInterval: 8000,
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

  // Auto-close QR modal when account connects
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

  const chats = chatsQuery.data?.chats ?? [];
  const activeChat = useMemo(
    () => chats.find((c) => c.jid === selectedChatJid) ?? null,
    [chats, selectedChatJid],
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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedChatJid]);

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
    if (!confirm('Remove this WhatsApp account and clear its session?')) return;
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

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAccountId || !selectedChatJid || !draftText.trim() || sending) return;
    setSending(true);
    setActionError(null);
    try {
      await apiFetch(`/api/whatsapp/accounts/${selectedAccountId}/send`, {
        method: 'POST',
        body: JSON.stringify({ chatJid: selectedChatJid, text: draftText.trim() }),
      });
      setDraftText('');
      queryClient.invalidateQueries({
        queryKey: ['whatsapp', 'messages', selectedAccountId, selectedChatJid],
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to send message');
    } finally {
      setSending(false);
    }
  }

  return (
    <div ref={pageRef} className="space-y-4">
      {/* Header Account Switcher & Controls */}
      <div className="nimbus-card p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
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
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border shrink-0 transition-colors min-h-[40px] ${
                  active
                    ? 'bg-accent-primary/15 border-accent-primary/40 text-text-primary'
                    : 'bg-bg-secondary border-border-subtle text-text-secondary hover:text-text-primary'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    acc.status === 'connected'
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
              setNewLabel('Personal');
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
        <div className="rounded-lg border border-status-warning/30 bg-status-warning/10 px-4 py-2.5 text-xs text-status-warning">
          {activeAccount.lastError}
        </div>
      )}

      {/* Main Chat Workspace */}
      {!activeAccount ? (
        <div className="nimbus-card p-10 text-center space-y-3">
          <Smartphone className="w-8 h-8 text-text-muted mx-auto" />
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
        <div className="nimbus-card overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-15rem)] min-h-[480px]">
          {/* Left Panel: Chat List */}
          <div
            className={`md:col-span-4 lg:col-span-3 border-r border-border-subtle flex flex-col min-h-0 ${
              selectedChatJid ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="p-3 border-b border-border-subtle">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={chatSearch}
                  onChange={(e) => setChatSearch(e.target.value)}
                  placeholder="Search chats..."
                  className="nimbus-input w-full pl-8 pr-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
              {chatsQuery.isLoading ? (
                <div className="p-4 text-xs text-text-muted">Loading chats...</div>
              ) : chats.length === 0 ? (
                <div className="p-6 text-center text-xs text-text-muted">
                  {activeAccount.status === 'connected'
                    ? 'No conversations synced yet.'
                    : 'Pair this account to sync conversations.'}
                </div>
              ) : (
                chats.map((chat) => {
                  const selected = chat.jid === selectedChatJid;
                  return (
                    <button
                      key={chat.id}
                      onClick={() => setSelectedChatJid(chat.jid)}
                      className={`w-full text-left p-3 flex items-start gap-3 transition-colors min-h-[60px] ${
                        selected ? 'bg-bg-elevated' : 'hover:bg-bg-secondary/70'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-full bg-accent-primary/15 text-accent-primary flex items-center justify-center shrink-0">
                        {chat.isGroup ? <Users className="w-4 h-4" /> : <User className="w-4 h-4" />}
                      </div>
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
            className={`${
              showContactInfo ? 'md:col-span-5 lg:col-span-6' : 'md:col-span-8 lg:col-span-9'
            } flex flex-col min-h-0 ${selectedChatJid ? 'flex' : 'hidden md:flex'}`}
          >
            {!activeChat ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div>
                  <p className="text-sm font-medium text-text-primary">Select a conversation</p>
                  <p className="text-xs text-text-muted mt-1">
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
                      className={`p-2 rounded-lg border transition-colors ${
                        showContactInfo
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
                <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-bg-primary/40">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[82%] sm:max-w-[70%] rounded-xl px-3.5 py-2 text-xs leading-relaxed ${
                          m.fromMe
                            ? 'bg-accent-primary/20 border border-accent-primary/30 text-text-primary'
                            : 'bg-bg-elevated border border-border-subtle text-text-primary'
                        }`}
                      >
                        {!m.fromMe && activeChat.isGroup && m.senderName && (
                          <div className="text-[10px] font-semibold text-accent-secondary mb-0.5">
                            {m.senderName}
                          </div>
                        )}

                        {m.type !== 'text' && (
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

                        {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}

                        <div className="flex items-center justify-end gap-1 mt-1 text-[10px] text-text-muted">
                          <span>
                            {new Date(m.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {m.fromMe &&
                            (m.status === 'read' || m.status === 'delivered' ? (
                              <CheckCheck className="w-3 h-3 text-accent-secondary" />
                            ) : (
                              <Check className="w-3 h-3" />
                            ))}
                        </div>
                      </div>
                    </div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>

                {/* Composer */}
                <form
                  onSubmit={handleSendMessage}
                  className="p-3 border-t border-border-subtle bg-bg-secondary/60 flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    disabled={activeAccount.status !== 'connected'}
                    placeholder={
                      activeAccount.status === 'connected'
                        ? 'Type a message...'
                        : 'Account disconnected — reconnect to send'
                    }
                    className="nimbus-input flex-1 px-3.5 py-2.5 text-xs min-h-[42px]"
                  />
                  <button
                    type="submit"
                    disabled={sending || activeAccount.status !== 'connected' || !draftText.trim()}
                    className="px-4 py-2.5 rounded-lg bg-accent-primary text-bg-primary font-medium text-xs flex items-center gap-1.5 disabled:opacity-50 min-h-[42px]"
                  >
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </form>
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
                <div className="w-14 h-14 rounded-full bg-accent-primary/15 text-accent-primary flex items-center justify-center mb-2">
                  {activeChat.isGroup ? <Users className="w-6 h-6" /> : <User className="w-6 h-6" />}
                </div>
                <div className="text-sm font-medium text-text-primary">{activeChat.name}</div>
                <div className="text-[11px] font-mono text-text-muted mt-0.5 break-all">
                  {activeChat.jid}
                </div>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-text-muted">Type</span>
                  <span className="text-text-primary">{activeChat.isGroup ? 'Group' : 'Direct'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-text-muted">Account</span>
                  <span className="text-text-primary">{activeAccount.name}</span>
                </div>
              </div>
            </div>
          )}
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
              <label className="block text-xs text-text-secondary mb-1">Label</label>
              <select
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="nimbus-input w-full px-3 py-2 text-xs"
              >
                <option value="Personal">Personal</option>
                <option value="Work">Work</option>
                <option value="Business">Business</option>
                <option value="Additional">Additional</option>
              </select>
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
    </div>
  );
}

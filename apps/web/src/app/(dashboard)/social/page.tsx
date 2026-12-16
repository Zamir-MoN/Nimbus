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
  Info,
  Loader2,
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

  const [addOpen, setAddOpen] = useState(false);
  const [platform, setPlatform] = useState<'instagram' | 'facebook'>('instagram');
  const [name, setName] = useState('');
  const [pageOrIgId, setPageOrIgId] = useState('');
  const [accessToken, setAccessToken] = useState('');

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

  const convsQuery = useQuery({
    queryKey: ['social', 'convs', selectedId],
    queryFn: () =>
      apiFetch<{ conversations: SocialConversation[] }>(
        `/api/social/accounts/${selectedId}/conversations`,
      ),
    enabled: Boolean(selectedId),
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
    enabled: Boolean(selectedId && selectedConvId),
  });

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ account: SocialAccount }>('/api/social/accounts', {
        method: 'POST',
        body: JSON.stringify({
          platform,
          name: name.trim(),
          pageOrIgId: pageOrIgId.trim(),
          accessToken: accessToken.trim(),
        }),
      });
      setAddOpen(false);
      setName('');
      setPageOrIgId('');
      setAccessToken('');
      setSelectedId(res.account.id);
      queryClient.invalidateQueries({ queryKey: ['social', 'accounts'] });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to connect Meta account');
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Remove this account?')) return;
    await apiFetch(`/api/social/accounts/${id}`, { method: 'DELETE' });
    setSelectedConvId(null);
    queryClient.invalidateQueries({ queryKey: ['social', 'accounts'] });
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

  return (
    <div ref={pageRef} className="space-y-4">
      <div className="rounded-lg border border-accent-primary/25 bg-accent-primary/10 px-4 py-2.5 text-xs text-text-secondary flex items-center gap-2">
        <Info className="w-4 h-4 text-accent-primary shrink-0" />
        <span>
          Meta (Instagram &amp; Facebook) uses the official <strong>Meta Graph API</strong> — requires an Instagram Professional or Facebook Page ID and a Page Access Token with messaging permissions.
        </span>
      </div>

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

        {activeAccount && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => queryClient.invalidateQueries({ queryKey: ['social', 'convs', selectedId] })}
              className="p-2 rounded-lg bg-bg-secondary border border-border-subtle text-text-secondary hover:text-text-primary min-h-[36px]"
              title="Refresh conversations"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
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
          <div className="flex items-center justify-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#E1306C]/15 border border-[#E1306C]/30 text-[#E1306C] flex items-center justify-center">
              <InstagramLogo className="w-5 h-5" />
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#1877F2]/15 border border-[#1877F2]/30 text-[#1877F2] flex items-center justify-center">
              <FacebookLogo className="w-5 h-5" />
            </div>
          </div>
          <div className="text-sm font-medium text-text-primary">No Instagram or Facebook accounts linked</div>
          <p className="text-xs text-text-secondary max-w-md mx-auto">
            Connect your Instagram Professional or Facebook Page via the official Meta Graph API to read and reply to DMs.
          </p>
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> Connect Account
          </button>
        </div>
      ) : (
        <div className="nimbus-card overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-18rem)] min-h-[460px]">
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
            className="relative w-full max-w-md nimbus-card bg-bg-elevated p-5 space-y-3.5 z-10"
          >
            <h3 className="text-sm font-semibold text-text-primary">Connect Instagram / Facebook</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-text-secondary mb-1">Platform</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as 'instagram' | 'facebook')}
                  className="nimbus-input w-full px-3 py-2 text-xs"
                >
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook Page</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-text-secondary mb-1">Account Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="My Brand IG"
                  className="nimbus-input w-full px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-text-secondary mb-1">Page ID / IG Business ID</label>
              <input
                type="text"
                required
                autoComplete="off"
                name="meta_page_or_ig_id"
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
                autoComplete="new-password"
                name="meta_graph_token"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="EAAG..."
                className="nimbus-input w-full px-3 py-2 text-xs font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddOpen(false)} className="px-3 py-2 text-xs text-text-secondary">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium">
                Connect
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

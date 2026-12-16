'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Palette,
  Shield,
  Bell,
  Database,
  LogOut,
  KeyRound,
  Smartphone,
  Check,
} from 'lucide-react';
import type { AppSettingsDTO, SessionInfoDTO } from '@nimbus/shared';
import { apiFetch, ApiError } from '@/lib/api';
import { useNimbus } from '@/components/providers/Providers';
import { usePageEntrance } from '@/lib/gsap';

export default function SettingsPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, settings, refetchAuth, refetchSettings } = useNimbus();

  usePageEntrance(pageRef, []);

  const [form, setForm] = useState<AppSettingsDTO | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Password & TOTP
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [totpQr, setTotpQr] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiFetch<{ sessions: SessionInfoDTO[] }>('/api/auth/sessions'),
  });

  const healthQuery = useQuery({
    queryKey: ['settings', 'system-health'],
    queryFn: () =>
      apiFetch<{
        health: {
          database: { ok: boolean; latencyMs: number | null };
          worker: { ok: boolean };
          counts: {
            whatsappAccounts: number;
            enabledTools: number;
            activityLogs: number;
            toolExecutions: number;
          };
          appInfo: { name: string; version: string; nodeVersion: string; environment: string };
        };
      }>('/api/settings/system-health'),
  });

  async function saveSettings(patch: Partial<AppSettingsDTO>) {
    setErrorMsg(null);
    const updated = await apiFetch<{ settings: AppSettingsDTO }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    setForm(updated.settings);
    refetchSettings();
    setStatusMsg('Preferences saved');
    setTimeout(() => setStatusMsg(null), 2000);
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setStatusMsg('Password updated successfully');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to update password');
    }
  }

  async function startTotpSetup() {
    setErrorMsg(null);
    const res = await apiFetch<{ secret: string; otpauthUri: string; qrCodeDataUrl?: string }>(
      '/api/auth/totp/setup',
      { method: 'POST' },
    );
    setTotpSecret(res.secret);
    setTotpUri(res.otpauthUri);
    setTotpQr(res.qrCodeDataUrl ?? null);
  }

  async function verifyTotpSetup(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiFetch('/api/auth/totp/verify', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      setTotpSecret(null);
      setTotpUri(null);
      setTotpQr(null);
      setTotpCode('');
      await refetchAuth();
      setStatusMsg('Two-factor authentication enabled');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Invalid TOTP code');
    }
  }

  async function disableTotp(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiFetch('/api/auth/totp/disable', {
        method: 'POST',
        body: JSON.stringify({ code: totpCode }),
      });
      setTotpCode('');
      await refetchAuth();
      setStatusMsg('Two-factor authentication disabled');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Invalid TOTP code');
    }
  }

  async function logoutAllDevices() {
    await apiFetch('/api/auth/logout-all', { method: 'POST' });
    await refetchAuth();
    router.replace('/login');
  }

  async function revokeSession(id: string) {
    await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
  }

  const health = healthQuery.data?.health;

  return (
    <div ref={pageRef} className="space-y-6 max-w-4xl">
      {statusMsg && (
        <div className="rounded-lg border border-status-success/30 bg-status-success/10 px-4 py-2.5 text-xs text-status-success flex items-center gap-2">
          <Check className="w-4 h-4" /> {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-status-danger/30 bg-status-danger/10 px-4 py-2.5 text-xs text-status-danger">
          {errorMsg}
        </div>
      )}

      {/* Appearance & Animations */}
      {form && (
        <div className="nimbus-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-accent-primary" />
            <h2 className="text-sm font-semibold text-text-primary">Appearance & Motion</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-text-secondary mb-1.5">Theme</label>
              <select
                value={form.theme}
                onChange={(e) => saveSettings({ theme: e.target.value as 'dark' | 'midnight' })}
                className="nimbus-input w-full px-3 py-2"
              >
                <option value="dark">NIMBUS Dark (#0B0D12)</option>
                <option value="midnight">Midnight (#07090D)</option>
              </select>
            </div>

            <div>
              <label className="block text-text-secondary mb-1.5">Accent Colour</label>
              <select
                value={form.accentColor}
                onChange={(e) =>
                  saveSettings({
                    accentColor: e.target.value as 'indigo' | 'teal' | 'emerald' | 'amber',
                  })
                }
                className="nimbus-input w-full px-3 py-2"
              >
                <option value="indigo">Indigo (#8B9CFB)</option>
                <option value="teal">Teal (#7DD3C7)</option>
                <option value="emerald">Emerald (#55C995)</option>
                <option value="amber">Amber (#E8B66D)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-1 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.animationsEnabled}
                onChange={(e) => saveSettings({ animationsEnabled: e.target.checked })}
                className="rounded border-border-subtle bg-bg-secondary"
              />
              <span>Enable GSAP animations</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.sidebarCollapsedDefault}
                onChange={(e) => saveSettings({ sidebarCollapsedDefault: e.target.checked })}
                className="rounded border-border-subtle bg-bg-secondary"
              />
              <span>Collapse sidebar by default</span>
            </label>
          </div>
        </div>
      )}

      {/* Notification Preferences */}
      {form && (
        <div className="nimbus-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-accent-secondary" />
            <h2 className="text-sm font-semibold text-text-primary">Notification Preferences</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {[
              { key: 'notificationsEnabled', label: 'Enable notifications' },
              { key: 'notifyWhatsAppEvents', label: 'WhatsApp connection alerts' },
              { key: 'notifyServerAlerts', label: 'Server health alerts' },
              { key: 'notifyAuthEvents', label: 'Sign-in & security events' },
            ].map((item) => (
              <label key={item.key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form[item.key as keyof AppSettingsDTO])}
                  onChange={(e) => saveSettings({ [item.key]: e.target.checked })}
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Security & TOTP */}
      <div className="nimbus-card p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-status-success" />
          <h2 className="text-sm font-semibold text-text-primary">Account Security</h2>
        </div>

        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs text-text-secondary mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="nimbus-input w-full px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs text-text-secondary mb-1">New Password (12+ chars)</label>
            <input
              type="password"
              required
              minLength={12}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="nimbus-input w-full px-3 py-2 text-xs"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-bg-elevated border border-border-subtle text-xs font-medium hover:bg-white/10 min-h-[36px]"
          >
            Update Password
          </button>
        </form>

        {/* TOTP Section */}
        <div className="pt-4 border-t border-border-subtle space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-accent-primary" />
              <div>
                <div className="text-xs font-medium text-text-primary">
                  Two-Factor Authentication (TOTP)
                </div>
                <div className="text-[11px] text-text-muted">
                  Status: {user?.totpEnabled ? 'Enabled' : 'Not enabled'}
                </div>
              </div>
            </div>
            {!user?.totpEnabled && !totpSecret && (
              <button
                onClick={startTotpSetup}
                className="px-3 py-1.5 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
              >
                Enable 2FA
              </button>
            )}
          </div>

          {totpSecret && (
            <form onSubmit={verifyTotpSetup} className="p-4 rounded-lg bg-bg-secondary border border-border-subtle space-y-3 text-xs">
              {totpQr && (
                <div className="bg-text-primary p-2.5 rounded-xl inline-block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={totpQr} alt="2FA QR Code" className="w-44 h-44" />
                </div>
              )}
              <div>
                <span className="text-text-secondary">Secret Key (or scan QR with Google Authenticator / Authy): </span>
                <code className="font-mono text-accent-primary select-all">{totpSecret}</code>
              </div>
              {totpUri && (
                <div className="text-[11px] font-mono text-text-muted break-all">{totpUri}</div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit code"
                  className="nimbus-input px-3 py-2 text-xs font-mono w-36"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-lg bg-accent-primary text-bg-primary text-xs font-medium"
                >
                  Verify & Activate
                </button>
              </div>
            </form>
          )}

          {user?.totpEnabled && (
            <form onSubmit={disableTotp} className="flex items-center gap-2">
              <input
                type="text"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit code to disable"
                className="nimbus-input px-3 py-2 text-xs font-mono w-44"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-status-danger/15 text-status-danger text-xs font-medium"
              >
                Disable 2FA
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Active Sessions */}
      <div className="nimbus-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-accent-primary" />
            <h2 className="text-sm font-semibold text-text-primary">Active Sessions</h2>
          </div>
          <button
            onClick={logoutAllDevices}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-status-danger/15 text-status-danger text-xs font-medium"
          >
            <LogOut className="w-3.5 h-3.5" /> Logout All Devices
          </button>
        </div>

        <div className="divide-y divide-border-subtle">
          {(sessionsQuery.data?.sessions ?? []).map((s) => (
            <div key={s.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
              <div className="min-w-0">
                <div className="text-text-primary truncate">
                  {s.userAgent || 'Browser session'}{' '}
                  {s.isCurrent && (
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-accent-primary/15 text-accent-primary">
                      Current
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono text-text-muted">
                  IP: {s.ipAddress || 'unknown'} · Created {new Date(s.createdAt).toLocaleDateString()}
                </div>
              </div>
              {!s.isCurrent && (
                <button
                  onClick={() => revokeSession(s.id)}
                  className="text-xs text-status-danger hover:underline shrink-0"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* System & Database Health */}
      <div className="nimbus-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-accent-secondary" />
          <h2 className="text-sm font-semibold text-text-primary">Database, Storage & App Info</h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-bg-secondary border border-border-subtle">
            <div className="text-text-muted">PostgreSQL</div>
            <div className="font-mono text-text-primary mt-1">
              {health?.database.ok ? `OK (${health.database.latencyMs}ms)` : 'Offline'}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-bg-secondary border border-border-subtle">
            <div className="text-text-muted">WhatsApp Worker</div>
            <div className="font-mono text-text-primary mt-1">
              {health?.worker.ok ? 'Healthy' : 'Offline'}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-bg-secondary border border-border-subtle">
            <div className="text-text-muted">Version</div>
            <div className="font-mono text-text-primary mt-1">
              {health?.appInfo.name ?? 'NIMBUS'} v{health?.appInfo.version ?? '1.0.0'}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-bg-secondary border border-border-subtle">
            <div className="text-text-muted">Runtime</div>
            <div className="font-mono text-text-primary mt-1">
              {health?.appInfo.nodeVersion ?? 'Node 20+'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

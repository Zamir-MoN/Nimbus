'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, Mail, ShieldCheck, ArrowRight, Loader2 } from 'lucide-react';
import { apiFetch, ApiError, setCsrfToken } from '@/lib/api';
import { useNimbus } from '@/components/providers/Providers';
import { usePageEntrance } from '@/lib/gsap';
import { NimbusLogo } from '@/components/brand/NimbusLogo';

export default function LoginPage() {
  const router = useRouter();
  const { user, authLoading, refetchAuth } = useNimbus();
  const cardRef = useRef<HTMLDivElement>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  usePageEntrance(cardRef, []);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace('/');
    }
  }, [authLoading, user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await apiFetch<{ requiresTotp?: boolean; user?: unknown; csrfToken?: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim(),
            password,
            ...(requiresTotp && totpCode ? { totpCode: totpCode.trim() } : {}),
          }),
        },
      );

      if (res.requiresTotp) {
        setRequiresTotp(true);
        setSubmitting(false);
        return;
      }

      if (res.csrfToken) setCsrfToken(res.csrfToken);

      await refetchAuth();
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-bg-primary flex items-center justify-center p-4">
      <div
        ref={cardRef}
        className="w-full max-w-md nimbus-card p-6 sm:p-8 shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-6">
          <NimbusLogo className="w-10 h-10 text-accent-primary shrink-0" />
          <div>
            <h1 className="font-display text-lg font-semibold tracking-tight text-text-primary">
              NIMBUS
            </h1>
            <p className="text-xs text-text-secondary">Private Personal Control Centre</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-status-danger/30 bg-status-danger/10 px-3.5 py-2.5 text-sm text-status-danger">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!requiresTotp ? (
            <>
              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1.5">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="owner@nimbus.local"
                    className="nimbus-input w-full pl-9 pr-3 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-text-secondary mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="nimbus-input w-full pl-9 pr-3 py-2.5 text-sm"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs font-medium text-text-secondary mb-1.5">
                Two-Factor Authentication Code
              </label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-accent-primary absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="nimbus-input w-full pl-9 pr-3 py-2.5 text-sm font-mono tracking-widest"
                />
              </div>
              <p className="text-xs text-text-muted mt-1.5">
                Enter the 6-digit code from your authenticator app.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-accent-primary text-bg-primary font-medium text-sm py-2.5 px-4 hover:opacity-90 transition-opacity disabled:opacity-60 min-h-[44px]"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>{requiresTotp ? 'Verify & Sign In' : 'Sign In'}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          {requiresTotp && (
            <button
              type="button"
              onClick={() => {
                setRequiresTotp(false);
                setTotpCode('');
              }}
              className="w-full text-xs text-text-secondary hover:text-text-primary py-1"
            >
              Back to password
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppSettingsDTO, AuthUserDTO, WsEventType } from '@nimbus/shared';
import { apiFetch, setCsrfToken } from '@/lib/api';
import { useNimbusWebSocket } from '@/lib/ws';

interface NimbusContextValue {
  user: AuthUserDTO | null;
  authLoading: boolean;
  settings: AppSettingsDTO | null;
  wsConnected: boolean;
  refetchAuth: () => void;
  refetchSettings: () => void;
}

const NimbusContext = createContext<NimbusContextValue>({
  user: null,
  authLoading: true,
  settings: null,
  wsConnected: false,
  refetchAuth: () => {},
  refetchSettings: () => {},
});

export function useNimbus() {
  return useContext(NimbusContext);
}

function NimbusStateProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();

  const authQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      const res = await apiFetch<{ user: AuthUserDTO; csrfToken?: string }>('/api/auth/me');
      if (res.csrfToken) setCsrfToken(res.csrfToken);
      return res;
    },
    retry: false,
    staleTime: 60_000,
  });

  const user = authQuery.data?.user ?? null;

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: AppSettingsDTO }>('/api/settings'),
    enabled: Boolean(user),
    staleTime: 60_000,
  });

  const settings = settingsQuery.data?.settings ?? null;

  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.dataset.accent = settings.accentColor;
    root.dataset.animations = settings.animationsEnabled && !settings.reducedMotion ? 'true' : 'false';
  }, [settings]);

  const handleWsEvent = (type: WsEventType) => {
    if (type === 'whatsapp:status' || type === 'whatsapp:qr') {
      queryClient.invalidateQueries({ queryKey: ['whatsapp', 'accounts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'overview'] });
    } else if (type === 'whatsapp:message' || type === 'whatsapp:chats_updated') {
      queryClient.invalidateQueries({ queryKey: ['whatsapp', 'chats'] });
      queryClient.invalidateQueries({ queryKey: ['whatsapp', 'messages'] });
    } else if (type === 'activity:new') {
      queryClient.invalidateQueries({ queryKey: ['activity'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', 'overview'] });
    } else if (type === 'notification:new') {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } else if (type === 'server:metrics') {
      queryClient.invalidateQueries({ queryKey: ['server', 'metrics'] });
    }
  };

  const { connected: wsConnected } = useNimbusWebSocket(Boolean(user), handleWsEvent);

  // Silent background data sync (keeps all pages fresh without page reload)
  useEffect(() => {
    if (!user) return;

    const syncActive = () => {
      if (document.visibilityState !== 'visible') return;
      queryClient.invalidateQueries({
        type: 'active',
        refetchType: 'active',
      });
    };

    const interval = setInterval(syncActive, 20_000);
    document.addEventListener('visibilitychange', syncActive);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', syncActive);
    };
  }, [user, queryClient]);

  // Silent app version / deploy auto-updater
  useEffect(() => {
    let initialBuildId: string | null = null;
    let pendingReload = false;

    const isUserBusy = () => {
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT')
      ) {
        return true;
      }
      return false;
    };

    const trySilentReload = () => {
      if (!pendingReload) return;
      if (document.visibilityState === 'visible' && isUserBusy()) return;
      window.location.reload();
    };

    const checkVersion = async () => {
      try {
        const res = await fetch('/nimbus-version', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        if (!data.buildId) return;

        if (!initialBuildId) {
          initialBuildId = data.buildId;
          return;
        }

        if (data.buildId !== initialBuildId) {
          pendingReload = true;
          trySilentReload();
        }
      } catch {
        // ignore transient network errors
      }
    };

    const handleChunkError = (e: ErrorEvent) => {
      const msg = e.message || '';
      if (msg.includes('ChunkLoadError') || msg.includes('Loading chunk')) {
        window.location.reload();
      }
    };

    checkVersion();
    const versionTimer = setInterval(checkVersion, 45_000);
    const onFocusOrBlur = () => {
      if (pendingReload) trySilentReload();
      else if (document.visibilityState === 'visible') checkVersion();
    };

    document.addEventListener('visibilitychange', onFocusOrBlur);
    window.addEventListener('blur', onFocusOrBlur, true);
    window.addEventListener('error', handleChunkError);

    return () => {
      clearInterval(versionTimer);
      document.removeEventListener('visibilitychange', onFocusOrBlur);
      window.removeEventListener('blur', onFocusOrBlur, true);
      window.removeEventListener('error', handleChunkError);
    };
  }, []);

  return (
    <NimbusContext.Provider
      value={{
        user,
        authLoading: authQuery.isLoading,
        settings,
        wsConnected,
        refetchAuth: () => authQuery.refetch(),
        refetchSettings: () => settingsQuery.refetch(),
      }}
    >
      {children}
    </NimbusContext.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            staleTime: 10_000,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <NimbusStateProvider>{children}</NimbusStateProvider>
    </QueryClientProvider>
  );
}

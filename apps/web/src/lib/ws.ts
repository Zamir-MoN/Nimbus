'use client';

import { useEffect, useRef, useState } from 'react';
import type { WsEnvelope, WsEventType } from '@nimbus/shared';

function getWsUrl(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL;
  if (typeof window !== 'undefined' && window.location.hostname !== 'localhost') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  return 'ws://localhost:4000/ws';
}

type Listener = (envelope: WsEnvelope) => void;

export function useNimbusWebSocket(
  enabled: boolean,
  onEvent?: (type: WsEventType, payload: unknown) => void,
) {
  const [connected, setConnected] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      try {
        ws = new WebSocket(getWsUrl());
        ws.onopen = () => {
          attempt = 0;
          setConnected(true);
        };
        ws.onmessage = (ev) => {
          try {
            const parsed = JSON.parse(ev.data) as WsEnvelope;
            onEventRef.current?.(parsed.type, parsed.payload);
          } catch {
            // ignore malformed
          }
        };
        ws.onclose = () => {
          setConnected(false);
          if (!disposed) {
            attempt += 1;
            const delay = Math.min(15_000, 1500 * Math.pow(1.6, attempt));
            reconnectTimer = setTimeout(connect, delay);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        setConnected(false);
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [enabled]);

  return { connected };
}

export type { Listener };

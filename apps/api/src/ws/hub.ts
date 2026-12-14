import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { WsEnvelope, WsEventType } from '@nimbus/shared';
import { prisma } from '../lib/prisma.js';
import { hashToken } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

class WebSocketHub {
  private wss: WebSocketServer | null = null;

  attach(server: HttpServer) {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', async (req: IncomingMessage, socket, head) => {
      try {
        const url = new URL(req.url || '/', 'http://localhost');
        if (url.pathname !== '/ws') {
          socket.destroy();
          return;
        }

        const cookies = parseCookies(req.headers.cookie);
        const sessionToken = cookies['nimbus_session'];
        if (!sessionToken) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        const tokenHash = hashToken(sessionToken);
        const session = await prisma.session.findUnique({
          where: { tokenHash },
          select: { id: true, expiresAt: true },
        });

        if (!session || session.expiresAt < new Date()) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }

        this.wss!.handleUpgrade(req, socket, head, (ws) => {
          this.wss!.emit('connection', ws, req);
        });
      } catch (err) {
        logger.error('ws', 'WebSocket upgrade failed', { error: String(err) });
        socket.destroy();
      }
    });

    this.wss.on('connection', (ws) => {
      logger.info('ws', 'Client connected');
      const heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.ping();
        }
      }, 30_000);

      ws.on('close', () => {
        clearInterval(heartbeat);
      });
    });
  }

  broadcast<T>(type: WsEventType, payload: T) {
    if (!this.wss) return;
    const envelope: WsEnvelope<T> = {
      type,
      payload,
      timestamp: new Date().toISOString(),
    };
    const data = JSON.stringify(envelope);

    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(data);
      }
    }
  }

  close() {
    if (this.wss) {
      for (const client of this.wss.clients) {
        client.close();
      }
      this.wss.close();
    }
  }
}

export const wsHub = new WebSocketHub();

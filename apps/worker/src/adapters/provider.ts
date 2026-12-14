import type { WhatsAppConnectionStatus, WhatsAppMessageType } from '@nimbus/shared';

export interface ProviderChatPayload {
  jid: string;
  name: string;
  isGroup: boolean;
  unreadCount?: number;
  lastMessageText?: string | null;
  lastMessageAt?: string | null;
  participantCount?: number;
}

export interface ProviderMessagePayload {
  chatJid: string;
  chatName?: string;
  messageId: string;
  fromMe: boolean;
  senderName?: string | null;
  senderJid?: string | null;
  type: WhatsAppMessageType;
  body?: string | null;
  mediaMimeType?: string | null;
  mediaFileName?: string | null;
  mediaSizeBytes?: number | null;
  mediaUrl?: string | null;
  timestamp: string;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
}

export interface ProviderEventCallbacks {
  onStatus: (event: {
    status: WhatsAppConnectionStatus;
    phoneNumber?: string | null;
    qrCodeDataUrl?: string | null;
    qrExpiresAt?: string | null;
    lastError?: string | null;
  }) => Promise<void>;
  onChats: (chats: ProviderChatPayload[]) => Promise<void>;
  onMessage: (message: ProviderMessagePayload) => Promise<void>;
}

/**
 * Provider adapter interface isolating WhatsApp client implementation details
 * (such as linked-device libraries) from NIMBUS core services.
 */
export interface WhatsAppProviderAdapter {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  reconnect(): Promise<void>;
  destroySession(): Promise<void>;
  sendTextMessage(chatJid: string, text: string): Promise<{ messageId: string }>;
  getStatus(): WhatsAppConnectionStatus;
}

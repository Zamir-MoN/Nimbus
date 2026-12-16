export type WhatsAppConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'reconnecting'
  | 'expired'
  | 'error';

export type WhatsAppAccountLabel = 'Personal' | 'Work' | 'Business' | 'Additional' | string;

export interface WhatsAppAccountDTO {
  id: string;
  name: string;
  label: WhatsAppAccountLabel;
  phoneNumber: string | null;
  status: WhatsAppConnectionStatus;
  lastConnectedAt: string | null;
  lastError: string | null;
  qrCodeDataUrl: string | null;
  qrExpiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppChatDTO {
  id: string;
  accountId: string;
  jid: string;
  name: string;
  isGroup: boolean;
  unreadCount: number;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  avatarUrl: string | null;
  participantCount?: number;
}

export type WhatsAppMessageType = 'text' | 'image' | 'document' | 'audio' | 'video' | 'sticker' | 'system' | 'reaction';

export interface WhatsAppReactionDTO {
  emoji: string;
  fromMe: boolean;
  senderName: string | null;
}

export interface WhatsAppMessageDTO {
  id: string;
  accountId: string;
  chatJid: string;
  messageId: string;
  fromMe: boolean;
  senderName: string | null;
  senderJid: string | null;
  type: WhatsAppMessageType;
  body: string | null;
  mediaMimeType: string | null;
  mediaFileName: string | null;
  mediaSizeBytes: number | null;
  mediaUrl: string | null;
  timestamp: string;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  reactions?: WhatsAppReactionDTO[];
}

export type ToolCategory = 'files' | 'osint';

export interface ToolDefinitionDTO {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: ToolCategory;
  runsOn: 'client' | 'server' | 'hybrid';
  enabled: boolean;
  requiresPermissionNote?: string;
}

export interface ToolExecutionDTO {
  id: string;
  toolId: string;
  status: 'running' | 'success' | 'error';
  inputSummary: string;
  durationMs: number;
  output: unknown;
  error: string | null;
  createdAt: string;
}

export interface ServerMetricsDTO {
  serverId: string;
  name: string;
  status: 'online' | 'degraded' | 'offline';
  hostname: string;
  platform: string;
  uptimeSeconds: number;
  cpu: {
    usagePercent: number;
    cores: number;
    loadAvg: [number, number, number];
    model: string;
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePercent: number;
  };
  disk: {
    totalBytes: number;
    usedBytes: number;
    freeBytes: number;
    usagePercent: number;
    mount: string;
  };
  network: {
    rxBytesPerSec: number;
    txBytesPerSec: number;
    interfaces: Array<{
      name: string;
      address: string;
      family: string;
    }>;
  };
  services: Array<{
    name: string;
    status: 'healthy' | 'degraded' | 'down';
    latencyMs: number | null;
    detail: string;
  }>;
  timestamp: string;
}

export interface ServerLogEntryDTO {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  service: string;
  message: string;
  meta?: Record<string, unknown>;
}

export type ActivityCategory = 'whatsapp' | 'tool' | 'server' | 'auth' | 'system';
export type ActivitySeverity = 'info' | 'success' | 'warning' | 'error';

export interface ActivityLogDTO {
  id: string;
  category: ActivityCategory;
  severity: ActivitySeverity;
  action: string;
  message: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface NotificationDTO {
  id: string;
  title: string;
  message: string;
  severity: ActivitySeverity;
  category: ActivityCategory;
  read: boolean;
  createdAt: string;
}

export interface AppSettingsDTO {
  theme: 'dark' | 'midnight';
  accentColor: 'indigo' | 'teal' | 'emerald' | 'amber';
  animationsEnabled: boolean;
  reducedMotion: boolean;
  notificationsEnabled: boolean;
  notifyWhatsAppEvents: boolean;
  notifyServerAlerts: boolean;
  notifyAuthEvents: boolean;
  sidebarCollapsedDefault: boolean;
}

export interface AuthUserDTO {
  id: string;
  email: string;
  name: string;
  totpEnabled: boolean;
  lastLoginAt: string | null;
}

export interface SessionInfoDTO {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export type WsEventType =
  | 'whatsapp:qr'
  | 'whatsapp:status'
  | 'whatsapp:message'
  | 'whatsapp:chats_updated'
  | 'activity:new'
  | 'notification:new'
  | 'server:metrics';

export interface WsEnvelope<T = unknown> {
  type: WsEventType;
  payload: T;
  timestamp: string;
}

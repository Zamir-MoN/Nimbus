import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(256),
  totpCode: z.string().regex(/^\d{6}$/, 'TOTP code must be 6 digits').optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(256),
  newPassword: z.string().min(12, 'New password must be at least 12 characters').max(256),
});

export const totpVerifySchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

export const createWhatsAppAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(64),
  label: z.string().trim().min(1, 'Label is required').max(64),
});

export const updateWhatsAppAccountSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  label: z.string().trim().min(1).max(64).optional(),
});

export const sendWhatsAppMessageSchema = z.object({
  chatJid: z.string().min(3).max(128),
  text: z.string().trim().min(1, 'Message cannot be empty').max(4096),
});

export const executeToolSchema = z.object({
  toolId: z.string().min(1).max(64),
  input: z.record(z.unknown()),
});

export const updateSettingsSchema = z.object({
  theme: z.enum(['dark', 'midnight']).optional(),
  accentColor: z.enum(['indigo', 'teal', 'emerald', 'amber']).optional(),
  animationsEnabled: z.boolean().optional(),
  reducedMotion: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
  notifyWhatsAppEvents: z.boolean().optional(),
  notifyServerAlerts: z.boolean().optional(),
  notifyAuthEvents: z.boolean().optional(),
  sidebarCollapsedDefault: z.boolean().optional(),
});

export const serverActionSchema = z.object({
  action: z.enum(['clear_logs', 'ping_services', 'reconnect_worker']),
});

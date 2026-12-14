import type { ServerLogEntryDTO } from '@nimbus/shared';
import crypto from 'node:crypto';

const MAX_LOG_BUFFER = 500;
const logBuffer: ServerLogEntryDTO[] = [];

type LogLevel = 'info' | 'warn' | 'error';

function pushLog(level: LogLevel, service: string, message: string, meta?: Record<string, unknown>) {
  const entry: ServerLogEntryDTO = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    level,
    service,
    message,
    meta,
  };
  logBuffer.unshift(entry);
  if (logBuffer.length > MAX_LOG_BUFFER) {
    logBuffer.length = MAX_LOG_BUFFER;
  }

  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (service: string, message: string, meta?: Record<string, unknown>) =>
    pushLog('info', service, message, meta),
  warn: (service: string, message: string, meta?: Record<string, unknown>) =>
    pushLog('warn', service, message, meta),
  error: (service: string, message: string, meta?: Record<string, unknown>) =>
    pushLog('error', service, message, meta),
  getRecentLogs: (limit = 100): ServerLogEntryDTO[] => logBuffer.slice(0, limit),
  clearLogs: () => {
    logBuffer.length = 0;
  },
};

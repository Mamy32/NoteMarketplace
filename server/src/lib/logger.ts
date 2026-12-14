import { pino, type Logger } from 'pino';
import type { Env } from '../config/env.js';

const SEVERITY: Record<string, string> = { trace: 'DEBUG', debug: 'DEBUG', info: 'INFO', warn: 'WARNING', error: 'ERROR', fatal: 'CRITICAL' };

export function createLogger(env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>): Logger {
  return pino({
    level: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug'),
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["x-csrf-token"]',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.signature',
      ],
      censor: '[redacted]',
    },
    base: { service: 'bombanotes-api' },
    // Google Cloud Logging reads `severity`; keep pino's numeric `level` for everything else.
    formatters: { level: (label, number) => ({ severity: SEVERITY[label] ?? 'DEFAULT', level: number }) },
    // On Cloud Run (K_SERVICE is set) use `message`, which Cloud Logging shows as the log line.
    ...(process.env.K_SERVICE ? { messageKey: 'message' } : {}),
  });
}

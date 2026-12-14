import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createPrisma } from './lib/prisma.js';
import { createApp } from './app.js';
import { createEmailSender } from './services/email/index.js';
import { SupabaseStorage } from './services/storage/supabase.js';
import { LocalDiskStorage } from './services/storage/local.js';
import { DuitkuGateway } from './services/payments/duitku.js';

const env = loadEnv();
const log = createLogger(env);
const db = createPrisma(env.DATABASE_URL);

const storage =
  env.STORAGE_DRIVER === 'supabase'
    ? new SupabaseStorage(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, env.SUPABASE_BUCKET)
    : (() => {
        const dir = path.resolve(env.LOCAL_STORAGE_DIR);
        mkdirSync(dir, { recursive: true });
        return new LocalDiskStorage(dir, '', env.SESSION_SECRET);
      })();

const payments = env.paymentsConfigured ? new DuitkuGateway(env.DUITKU_MERCHANT_CODE!, env.DUITKU_API_KEY!, env.DUITKU_ENV) : null;

const app = createApp({ env, db, log, email: createEmailSender(env, log), storage, payments });

const server = app.listen(env.PORT, () => {
  log.info({ port: env.PORT, env: env.NODE_ENV, storage: storage.name, email: env.EMAIL_PROVIDER }, 'BombaNotes API listening');
  if (!payments) log.warn('Duitku is NOT configured (DUITKU_MERCHANT_CODE / DUITKU_API_KEY missing). Payment endpoints return 503.');
  if (env.EMAIL_PROVIDER === 'console') log.warn('EMAIL_PROVIDER=console: emails are printed to this log and NOT delivered.');
  if (storage.name === 'local') log.warn('STORAGE_DRIVER=local: files are stored on this machine (development only).');
  const started = Date.now();
  db.$queryRaw`SELECT 1`
    .then(() => log.info({ ms: Date.now() - started }, 'database reachable'))
    .catch((err: { code?: string }) =>
      log.error({ code: err?.code }, 'database NOT reachable - run `npm run db:check` in server/ for a diagnosis'),
    );
});

const shutdown = (signal: string) => {
  log.info({ signal }, 'shutting down');
  server.close(async () => {
    await db.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

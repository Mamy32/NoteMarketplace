import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import type { Env } from './config/env.js';
import type { Db } from './lib/prisma.js';
import type { EmailSender } from './services/email/index.js';
import type { StorageAdapter } from './services/storage/index.js';
import type { PaymentGateway } from './services/payments/duitku.js';
import { errorHandler, notFoundHandler } from './lib/errors.js';
import { loadSession } from './middleware/auth.js';
import { csrfProtection } from './middleware/csrf.js';
import { createLimiters, type Limiters } from './middleware/rateLimit.js';
import { healthRouter } from './modules/health.js';
import { authRouter } from './modules/auth.js';
import { usersRouter } from './modules/users.js';
import { catalogRouter } from './modules/catalog.js';
import { resourcesRouter } from './modules/resources.js';
import { notesRouter } from './modules/notes.js';
import { favoritesRouter } from './modules/favorites.js';
import { dashboardRouter } from './modules/dashboard.js';
import { adminRouter } from './modules/admin.js';
import { paymentsRouter } from './modules/payments.js';
import { notificationsRouter } from './modules/notifications.js';
import { devStorageRouter } from './modules/devStorage.js';
import { LocalDiskStorage } from './services/storage/local.js';

export interface AppDeps {
  env: Env;
  db: Db;
  log: Logger;
  email: EmailSender;
  storage: StorageAdapter;
  /** null when Duitku credentials are not configured: payment endpoints answer 503. */
  payments: PaymentGateway | null;
  rateLimit?: boolean;
}

export interface Ctx extends AppDeps {
  limiters: Limiters;
}

export function createApp(deps: AppDeps): Express {
  const ctx: Ctx = { ...deps, limiters: createLimiters(deps.rateLimit ?? !deps.env.isTest) };
  const { env, db } = deps;
  const app = express();

  app.disable('x-powered-by');
  // API responses are personal data: never cache them in browsers or shared proxies.
  app.set('etag', false);
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(
    pinoHttp({
      logger: deps.log,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      // Log the essentials only: never cookies, tokens or bodies.
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({ id: req.id, method: req.method, url: req.url.split('?')[0] }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin.replace(/\/$/, ''))),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
      maxAge: 600,
    }),
  );
  app.use(cookieParser());
  // Duitku posts callbacks as application/x-www-form-urlencoded.
  app.use('/api/payments/webhook', express.urlencoded({ extended: false, limit: '32kb' }));
  app.use(express.json({ limit: '100kb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', ctx.limiters.global);

  app.use('/api/health', healthRouter(ctx));
  if (deps.storage instanceof LocalDiskStorage) app.use('/api/dev-storage', devStorageRouter(ctx, deps.storage));

  app.use('/api', loadSession(db, env));
  app.use('/api', csrfProtection(env));

  app.use('/api/auth', authRouter(ctx));
  app.use('/api/users', usersRouter(ctx));
  app.use('/api', catalogRouter(ctx));
  app.use('/api/resources', resourcesRouter(ctx));
  app.use('/api/notes', notesRouter(ctx));
  app.use('/api/favorites', favoritesRouter(ctx));
  app.use('/api/dashboard', dashboardRouter(ctx));
  app.use('/api/admin', adminRouter(ctx));
  app.use('/api', paymentsRouter(ctx));
  app.use('/api/notifications', notificationsRouter(ctx));

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}

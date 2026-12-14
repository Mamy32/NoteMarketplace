import 'dotenv/config';
import { z } from 'zod';

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const csv = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean) : []));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  /** Public URL of the React app. Used in email links and payment return URLs. */
  APP_URL: z.string().url().default('http://localhost:5173'),
  /** Public URL of this API (reachable by Duitku for callbacks). */
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  /** Browser origins allowed to call the API (comma separated). */
  CORS_ORIGINS: csv,
  /** Number of proxy hops in front of the API (Vercel rewrite + Railway/Render edge). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),

  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  SESSION_IDLE_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: bool(true),

  EMAIL_PROVIDER: z.enum(['resend', 'console', 'memory']).default('console'),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('BombaNotes <no-reply@localhost>'),

  STORAGE_DRIVER: z.enum(['supabase', 'local']).default('local'),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_BUCKET: z.string().default('note-files'),
  LOCAL_STORAGE_DIR: z.string().default('.storage'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(50).default(25),

  DUITKU_MERCHANT_CODE: z.string().optional(),
  DUITKU_API_KEY: z.string().optional(),
  DUITKU_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  DUITKU_EXPIRY_MINUTES: z.coerce.number().int().positive().default(60),
  DUITKU_CALLBACK_URL: z.string().url().optional(),
  DUITKU_RETURN_URL: z.string().url().optional(),

  SEED_SAMPLE_DATA: bool(false),
});

export type Env = z.infer<typeof schema> & {
  isProd: boolean;
  isTest: boolean;
  paymentsConfigured: boolean;
};

/**
 * The storage adapter needs the SECRET key (sb_secret_... or the legacy service_role JWT).
 * The publishable/anon key is subject to Storage RLS and fails with
 * "new row violates row-level security policy", so catch that mix-up up front.
 */
export function supabaseKeyProblem(key: string): string | null {
  const k = key.trim();
  if (k.startsWith('sb_publishable_')) {
    return 'SUPABASE_SERVICE_ROLE_KEY is the publishable key (sb_publishable_...). Use the SECRET key (sb_secret_...) from Supabase > Project Settings > API Keys.';
  }
  const parts = k.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as { role?: string };
      if (payload.role && payload.role !== 'service_role') {
        return `SUPABASE_SERVICE_ROLE_KEY is the "${payload.role}" key. Use the service_role key, or the secret key (sb_secret_...).`;
      }
    } catch {
      /* not a JWT: leave it to Supabase to reject */
    }
  }
  return null;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // A blank line such as `SUPABASE_URL=` in .env means "not set", not an empty value to validate.
  const present = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = schema.safeParse(present);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const isProd = e.NODE_ENV === 'production';
  const problems: string[] = [];

  if (isProd) {
    if (e.EMAIL_PROVIDER !== 'resend') problems.push('EMAIL_PROVIDER must be "resend" in production');
    if (!e.COOKIE_SECURE) problems.push('COOKIE_SECURE cannot be false in production');
    if (e.STORAGE_DRIVER !== 'supabase') problems.push('STORAGE_DRIVER must be "supabase" in production');
    if (e.CORS_ORIGINS.length === 0) problems.push('CORS_ORIGINS must list the frontend origin(s) in production');
  }
  if (e.EMAIL_PROVIDER === 'resend' && !e.RESEND_API_KEY) problems.push('RESEND_API_KEY is required when EMAIL_PROVIDER=resend');
  if (e.STORAGE_DRIVER === 'supabase' && (!e.SUPABASE_URL || !e.SUPABASE_SERVICE_ROLE_KEY)) {
    problems.push('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when STORAGE_DRIVER=supabase');
  }
  if (e.STORAGE_DRIVER === 'supabase' && e.SUPABASE_SERVICE_ROLE_KEY) {
    const keyProblem = supabaseKeyProblem(e.SUPABASE_SERVICE_ROLE_KEY);
    if (keyProblem) problems.push(keyProblem);
  }
  if (problems.length) throw new Error(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);

  const corsOrigins = e.CORS_ORIGINS.length ? e.CORS_ORIGINS : [e.APP_URL.replace(/\/$/, '')];

  return {
    ...e,
    CORS_ORIGINS: corsOrigins,
    isProd,
    isTest: e.NODE_ENV === 'test',
    paymentsConfigured: Boolean(e.DUITKU_MERCHANT_CODE && e.DUITKU_API_KEY),
  };
}

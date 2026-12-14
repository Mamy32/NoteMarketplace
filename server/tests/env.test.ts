import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv, supabaseKeyProblem } from '../src/config/env.js';
import { isMainModule } from '../src/lib/isMain.js';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', SESSION_SECRET: 'x'.repeat(40) };

describe('environment loading', () => {
  it('treats blank values copied from .env.example as unset', () => {
    const env = loadEnv({ ...base, SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', RESEND_API_KEY: '  ', DUITKU_MERCHANT_CODE: '', DUITKU_API_KEY: '', COOKIE_SECURE: '' });
    expect(env.SUPABASE_URL).toBeUndefined();
    expect(env.STORAGE_DRIVER).toBe('local');
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.paymentsConfigured).toBe(false);
  });

  it('still rejects a malformed URL that is actually set', () => {
    expect(() => loadEnv({ ...base, SUPABASE_URL: 'not a url' })).toThrow(/SUPABASE_URL/);
  });

  it('still requires DATABASE_URL and SESSION_SECRET', () => {
    expect(() => loadEnv({ DATABASE_URL: '', SESSION_SECRET: '' })).toThrow(/DATABASE_URL[\s\S]*SESSION_SECRET/);
  });
});

describe('Supabase key check', () => {
  const jwt = (role: string) => ['e30', Buffer.from(JSON.stringify({ role, ref: 'x' })).toString('base64url'), 'sig'].join('.');
  const supa = { ...base, STORAGE_DRIVER: 'supabase', SUPABASE_URL: 'https://abc.supabase.co' };

  it('rejects the publishable key and the legacy anon key', () => {
    expect(supabaseKeyProblem('sb_publishable_abc')).toMatch(/publishable/);
    expect(supabaseKeyProblem(jwt('anon'))).toMatch(/"anon"/);
    expect(() => loadEnv({ ...supa, SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_abc' })).toThrow(/SECRET key/);
  });

  it('accepts the secret key and the legacy service_role key', () => {
    expect(supabaseKeyProblem('sb_secret_abc')).toBeNull();
    expect(supabaseKeyProblem(jwt('service_role'))).toBeNull();
    expect(loadEnv({ ...supa, SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_abc' }).STORAGE_DRIVER).toBe('supabase');
  });
});

describe('isMainModule', () => {
  const original = process.argv[1];
  afterEach(() => {
    process.argv[1] = original;
  });

  it('matches script paths containing spaces and brackets', () => {
    const file = '/home/user/Downloads/bombanotes (1)/bombanotes/server/prisma/seed.ts';
    process.argv[1] = file;
    expect(pathToFileURL(file).href).toContain('%20');
    expect(isMainModule(pathToFileURL(file).href)).toBe(true);
  });

  it('is false for a module that is not the entry script', () => {
    process.argv[1] = '/home/user/project/server/scripts/other.ts';
    expect(isMainModule(pathToFileURL('/home/user/project/server/prisma/seed.ts').href)).toBe(false);
  });
});

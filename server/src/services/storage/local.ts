import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hmacSha256, safeEqual } from '../../lib/crypto.js';
import type { SignedUpload, StorageAdapter } from './index.js';

/**
 * DEVELOPMENT/TEST ONLY. Stores files on local disk and serves them through
 * /api/dev-storage with HMAC-signed, expiring tokens (same contract as Supabase signed URLs).
 * env.ts refuses this driver when NODE_ENV=production.
 */
export class LocalDiskStorage implements StorageAdapter {
  readonly name = 'local';
  /** apiBaseUrl is usually '' so URLs stay relative and go through the same origin/proxy as the app. */
  constructor(private root: string, private apiBaseUrl: string, private secret: string) {}

  private file(key: string) {
    const resolved = path.resolve(this.root, key);
    if (!resolved.startsWith(path.resolve(this.root) + path.sep)) throw new Error('Invalid storage key');
    return resolved;
  }

  sign(op: 'upload' | 'read', key: string, expiresAt: number, downloadName = '') {
    return hmacSha256(this.secret, `${op}|${key}|${expiresAt}|${downloadName}`);
  }

  verify(op: 'upload' | 'read', key: string, expiresAt: number, sig: string, downloadName = '') {
    return Date.now() < expiresAt && safeEqual(this.sign(op, key, expiresAt, downloadName), sig);
  }

  private url(op: 'upload' | 'read', key: string, ttlSeconds: number, downloadName?: string) {
    const exp = Date.now() + ttlSeconds * 1000;
    const qs = new URLSearchParams({ key, exp: String(exp), sig: this.sign(op, key, exp, downloadName ?? '') });
    if (downloadName) qs.set('name', downloadName);
    return `${this.apiBaseUrl}/api/dev-storage/${op}?${qs.toString()}`;
  }

  async createSignedUpload(key: string): Promise<SignedUpload> {
    return { url: this.url('upload', key, 900), method: 'PUT', encoding: 'raw', headers: {}, expiresInSeconds: 900 };
  }

  async download(key: string) {
    try {
      return await readFile(this.file(key));
    } catch {
      return null;
    }
  }

  async upload(key: string, body: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
  }

  async remove(keys: string[]) {
    await Promise.all(keys.map((k) => rm(this.file(k), { force: true })));
  }

  async createSignedReadUrl(key: string, expiresInSeconds: number, downloadName?: string) {
    return this.url('read', key, expiresInSeconds, downloadName);
  }
}

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { SignedUpload, StorageAdapter } from './index.js';

/**
 * Supabase Storage with a PRIVATE bucket. The service-role key never leaves the server.
 * Browsers only ever receive short-lived signed URLs for one specific object key.
 */
export class SupabaseStorage implements StorageAdapter {
  readonly name = 'supabase';
  private client: SupabaseClient;

  constructor(url: string, serviceRoleKey: string, private bucket: string) {
    this.client = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  private get b() {
    return this.client.storage.from(this.bucket);
  }

  async createSignedUpload(key: string): Promise<SignedUpload> {
    const { data, error } = await this.b.createSignedUploadUrl(key);
    if (error || !data) throw new Error(`Supabase createSignedUploadUrl failed: ${error?.message}`);
    // Signed upload URLs are valid for 2 hours (Supabase default).
    return { url: data.signedUrl, method: 'PUT', encoding: 'supabase-form', headers: { 'x-upsert': 'false' }, expiresInSeconds: 7200 };
  }

  async download(key: string): Promise<Buffer | null> {
    const { data, error } = await this.b.download(key);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  }

  async upload(key: string, body: Buffer, contentType: string) {
    const { error } = await this.b.upload(key, body, { contentType, upsert: true });
    if (error) throw new Error(`Supabase upload failed: ${error.message}`);
  }

  async remove(keys: string[]) {
    if (keys.length === 0) return;
    const { error } = await this.b.remove(keys);
    if (error) throw new Error(`Supabase remove failed: ${error.message}`);
  }

  async createSignedReadUrl(key: string, expiresInSeconds: number, downloadName?: string) {
    const { data, error } = await this.b.createSignedUrl(key, expiresInSeconds, downloadName ? { download: downloadName } : undefined);
    if (error || !data) throw new Error(`Supabase createSignedUrl failed: ${error?.message}`);
    return data.signedUrl;
  }
}

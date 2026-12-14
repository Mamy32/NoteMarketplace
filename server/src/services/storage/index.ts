export interface SignedUpload {
  /** URL the browser uploads to. */
  url: string;
  method: 'PUT';
  /** How the body must be encoded. "supabase-form" = multipart form with fields `cacheControl` and "" (the file). */
  encoding: 'supabase-form' | 'raw';
  headers: Record<string, string>;
  expiresInSeconds: number;
}

export interface StorageAdapter {
  readonly name: string;
  createSignedUpload(key: string, contentType: string): Promise<SignedUpload>;
  /** Full object bytes, or null when it does not exist. */
  download(key: string): Promise<Buffer | null>;
  upload(key: string, body: Buffer, contentType: string): Promise<void>;
  remove(keys: string[]): Promise<void>;
  /** Short-lived URL for reading. `downloadName` forces Content-Disposition: attachment. */
  createSignedReadUrl(key: string, expiresInSeconds: number, downloadName?: string): Promise<string>;
}

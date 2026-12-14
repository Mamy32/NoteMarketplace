/**
 * Creates the PRIVATE Supabase Storage bucket with server-side size and MIME limits.
 *   npm run storage:setup
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { supabaseKeyProblem } from '../src/config/env.js';

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_BUCKET ?? 'note-files';
  const maxMb = Number(process.env.MAX_UPLOAD_MB ?? 25);
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  const keyProblem = supabaseKeyProblem(key);
  if (keyProblem) throw new Error(keyProblem);
  const client = createClient(url, key, { auth: { persistSession: false } });
  const options = {
    public: false,
    fileSizeLimit: `${maxMb}MB`,
    allowedMimeTypes: [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    ],
  };
  const { data: existing } = await client.storage.getBucket(bucket);
  const { error } = existing ? await client.storage.updateBucket(bucket, options) : await client.storage.createBucket(bucket, options);
  if (error) {
    const hint = /row-level security/i.test(error.message)
      ? '\nThe key in SUPABASE_SERVICE_ROLE_KEY is not the secret key. Copy the secret key (sb_secret_...) from Supabase > Project Settings > API Keys.'
      : '';
    throw new Error(error.message + hint);
  }
  console.log(`Bucket "${bucket}" is ready (private, max ${maxMb} MB, PDF/DOCX/PPTX only).`);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});

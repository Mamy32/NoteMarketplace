import express, { Router } from 'express';
import type { Ctx } from '../app.js';
import type { LocalDiskStorage } from '../services/storage/local.js';
import { AppError } from '../lib/errors.js';

/** DEVELOPMENT ONLY: emulates Supabase signed upload/read URLs for the local disk driver. */
export function devStorageRouter(ctx: Ctx, storage: LocalDiskStorage) {
  const r = Router();
  const limit = `${ctx.env.MAX_UPLOAD_MB + 1}mb`;

  const check = (op: 'upload' | 'read', q: Record<string, unknown>) => {
    const key = String(q.key ?? '');
    const exp = Number(q.exp);
    const sig = String(q.sig ?? '');
    const name = q.name ? String(q.name) : '';
    if (!key || !storage.verify(op, key, exp, sig, name)) throw new AppError(403, 'BAD_SIGNATURE', 'Signed URL is invalid or expired.');
    return { key, name };
  };

  r.put('/upload', express.raw({ type: () => true, limit }), async (req, res) => {
    const { key } = check('upload', req.query);
    if (await storage.download(key)) throw new AppError(409, 'ALREADY_EXISTS', 'Object already exists.');
    await storage.upload(key, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    res.json({ Key: key });
  });

  r.get('/read', async (req, res) => {
    const { key, name } = check('read', req.query);
    const body = await storage.download(key);
    if (!body) throw new AppError(404, 'NOT_FOUND', 'Object not found.');
    const type = key.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', name ? `attachment; filename="${name.replace(/[^\w.\- ]/g, '_')}"` : 'inline');
    // The dev preview iframe is same-origin through the Vite proxy.
    res.removeHeader('Content-Security-Policy');
    res.removeHeader('X-Frame-Options');
    res.send(body);
  });
  return r;
}

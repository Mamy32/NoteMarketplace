import { Router } from 'express';
import type { Ctx } from '../app.js';
import { notFound } from '../lib/errors.js';
import { ok, pageMeta, pageQuery, param, skipTake } from '../lib/http.js';
import { currentUser, requireVerified } from '../middleware/auth.js';
import { noteCard, noteCardInclude } from './dto.js';

export function favoritesRouter({ db }: Ctx) {
  const r = Router();
  r.use(requireVerified);

  r.get('/', async (req, res) => {
    const me = currentUser(req);
    const { page, pageSize } = pageQuery.parse(req.query);
    const where = { userId: me.id, note: { deletedAt: null, status: 'APPROVED' as const } };
    const [rows, total] = await Promise.all([
      db.favorite.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(page, pageSize), include: { note: { include: noteCardInclude } } }),
      db.favorite.count({ where }),
    ]);
    res.json(ok(rows.map((f) => ({ savedAt: f.createdAt, note: { ...noteCard(f.note), isFavorite: true } })), pageMeta(page, pageSize, total)));
  });

  r.post('/:noteId', async (req, res) => {
    const me = currentUser(req);
    const note = await db.note.findUnique({ where: { id: param(req, 'noteId') } });
    if (!note || note.deletedAt || note.status !== 'APPROVED') throw notFound('Note');
    await db.favorite.upsert({ where: { userId_noteId: { userId: me.id, noteId: note.id } }, create: { userId: me.id, noteId: note.id }, update: {} });
    res.status(201).json(ok({ noteId: note.id, isFavorite: true }));
  });

  r.delete('/:noteId', async (req, res) => {
    const me = currentUser(req);
    await db.favorite.deleteMany({ where: { userId: me.id, noteId: param(req, 'noteId') } });
    res.json(ok({ noteId: param(req, 'noteId'), isFavorite: false }));
  });

  return r;
}

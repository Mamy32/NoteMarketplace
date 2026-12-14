import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { ok, pageMeta, pageQuery, param, skipTake } from '../lib/http.js';
import { currentUser, requireAuth } from '../middleware/auth.js';

export function notificationsRouter({ db }: Ctx) {
  const r = Router();
  r.use(requireAuth);

  r.get('/', async (req, res) => {
    const me = currentUser(req);
    const q = pageQuery.extend({ unread: z.enum(['true', 'false']).optional() }).parse(req.query);
    const where = { userId: me.id, ...(q.unread === 'true' ? { readAt: null } : {}) };
    const [rows, total, unread] = await Promise.all([
      db.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize) }),
      db.notification.count({ where }),
      db.notification.count({ where: { userId: me.id, readAt: null } }),
    ]);
    res.json(ok(rows, { ...pageMeta(q.page, q.pageSize, total), unread }));
  });

  r.post('/:id/read', async (req, res) => {
    await db.notification.updateMany({ where: { id: param(req, 'id'), userId: currentUser(req).id, readAt: null }, data: { readAt: new Date() } });
    res.json(ok({ read: true }));
  });

  r.post('/read-all', async (req, res) => {
    const result = await db.notification.updateMany({ where: { userId: currentUser(req).id, readAt: null }, data: { readAt: new Date() } });
    res.json(ok({ updated: result.count }));
  });

  return r;
}

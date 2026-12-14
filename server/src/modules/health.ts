import { Router } from 'express';
import type { Ctx } from '../app.js';

/** Liveness + database reachability. Reveals no versions, hosts or configuration. */
export function healthRouter({ db }: Ctx) {
  const r = Router();
  r.get('/', async (_req, res) => {
    let database = 'ok';
    try {
      await db.$queryRaw`SELECT 1`;
    } catch {
      database = 'unavailable';
    }
    res.status(database === 'ok' ? 200 : 503).json({ status: database === 'ok' ? 'ok' : 'degraded', database, time: new Date().toISOString() });
  });
  return r;
}

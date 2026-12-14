import type { Request } from 'express';
import type { Db } from './prisma.js';
import type { Prisma } from '../generated/prisma/client.js';

type Tx = Pick<Db, 'auditLog'>;

export async function audit(
  db: Tx,
  req: Request | null,
  entry: { action: string; entityType: string; entityId?: string | null; metadata?: Prisma.InputJsonValue; actorId?: string | null },
) {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId ?? req?.auth?.user.id ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata,
      ip: req?.ip ?? null,
    },
  });
}

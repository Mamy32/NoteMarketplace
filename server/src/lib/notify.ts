import type { Db } from './prisma.js';
import type { NotificationType } from '../generated/prisma/client.js';

export async function notify(
  db: Pick<Db, 'notification'>,
  userId: string,
  n: { type: NotificationType; title: string; body: string; link?: string },
) {
  await db.notification.create({ data: { userId, ...n } });
}

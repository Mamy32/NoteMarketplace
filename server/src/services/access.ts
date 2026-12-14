import type { Db } from '../lib/prisma.js';
import type { DownloadBasis, Role } from '../generated/prisma/client.js';

export interface AccessUser {
  id: string;
  role: Role;
}

export interface NoteForAccess {
  id: string;
  authorId: string;
  status: string;
  accessType: 'FREE' | 'PREMIUM';
  deletedAt: Date | null;
}

export async function activeSubscription(db: Pick<Db, 'subscription'>, userId: string, now = new Date()) {
  return db.subscription.findFirst({
    where: { userId, status: 'ACTIVE', currentPeriodStart: { lte: now }, currentPeriodEnd: { gt: now } },
    orderBy: { currentPeriodEnd: 'desc' },
  });
}

/** Latest end date across current and already-paid future periods (used for renewals). */
export async function subscriptionPaidThrough(db: Pick<Db, 'subscription'>, userId: string, now = new Date()) {
  const s = await db.subscription.findFirst({ where: { userId, status: 'ACTIVE', currentPeriodEnd: { gt: now } }, orderBy: { currentPeriodEnd: 'desc' } });
  return s?.currentPeriodEnd ?? null;
}

/**
 * Single source of truth for "may this user read/download this note's full file?".
 * Returns the basis of access, or null. Always evaluated on the server.
 */
export async function noteAccess(db: Pick<Db, 'purchase' | 'subscription'>, user: AccessUser, note: NoteForAccess): Promise<DownloadBasis | null> {
  if (user.role === 'ADMIN') return 'ADMIN';
  if (note.authorId === user.id) return 'OWNER';
  const purchase = note.accessType === 'PREMIUM' ? await db.purchase.findUnique({ where: { userId_noteId: { userId: user.id, noteId: note.id } } }) : null;
  const purchased = purchase?.status === 'COMPLETED';
  // Removed or unpublished notes stay available only to people who bought them.
  if (note.deletedAt || note.status !== 'APPROVED') return purchased ? 'PURCHASE' : null;
  if (note.accessType === 'FREE') return 'FREE';
  if (purchased) return 'PURCHASE';
  if (await activeSubscription(db, user.id)) return 'SUBSCRIPTION';
  return null;
}

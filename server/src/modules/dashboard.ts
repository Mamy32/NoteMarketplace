import { Router } from 'express';
import type { Ctx } from '../app.js';
import { ok } from '../lib/http.js';
import { currentUser, requireRole, requireVerified } from '../middleware/auth.js';
import { activeSubscription, subscriptionPaidThrough } from '../services/access.js';
import { noteCard, noteCardInclude, resourceDto, resourceInclude } from './dto.js';

const DAY = 86_400_000;

/** Every number on every dashboard comes from a database query. Nothing is estimated or hard-coded. */
export function dashboardRouter({ db }: Ctx) {
  const r = Router();
  r.use(requireVerified);

  r.get('/student', async (req, res) => {
    const me = currentUser(req);
    const enrollments = await db.enrollment.findMany({
      where: { userId: me.id },
      include: { course: { include: { university: { select: { id: true, name: true, shortName: true } }, subjects: { select: { subjectId: true } } } } },
    });
    const courseIds = enrollments.map((e) => e.courseId);
    const subjectIds = [...new Set(enrollments.flatMap((e) => e.course.subjects.map((s) => s.subjectId)))];

    const [recommendedNotes, recommendedResources, recent, favorites, downloads, purchases, sub, notifications, unread] = await Promise.all([
      courseIds.length
        ? db.note.findMany({
            where: { status: 'APPROVED', deletedAt: null, authorId: { not: me.id }, OR: [{ courseId: { in: courseIds } }, { subjectId: { in: subjectIds } }] },
            orderBy: [{ downloadCount: 'desc' }, { publishedAt: 'desc' }],
            take: 8,
            include: noteCardInclude,
          })
        : [],
      subjectIds.length
        ? db.resource.findMany({ where: { status: 'VERIFIED', OR: [{ courseId: { in: courseIds } }, { subjectId: { in: subjectIds } }] }, take: 6, include: resourceInclude, orderBy: { title: 'asc' } })
        : [],
      db.noteView.findMany({ where: { userId: me.id, note: { status: 'APPROVED', deletedAt: null } }, orderBy: { viewedAt: 'desc' }, take: 6, include: { note: { include: noteCardInclude } } }),
      db.favorite.findMany({ where: { userId: me.id, note: { status: 'APPROVED', deletedAt: null } }, orderBy: { createdAt: 'desc' }, take: 6, include: { note: { include: noteCardInclude } } }),
      db.download.findMany({ where: { userId: me.id }, orderBy: { createdAt: 'desc' }, take: 6, include: { note: { include: noteCardInclude } } }),
      db.purchase.findMany({ where: { userId: me.id }, orderBy: { createdAt: 'desc' }, take: 6, include: { note: { include: noteCardInclude } } }),
      activeSubscription(db, me.id),
      db.notification.findMany({ where: { userId: me.id }, orderBy: { createdAt: 'desc' }, take: 5 }),
      db.notification.count({ where: { userId: me.id, readAt: null } }),
    ]);
    const profile = await db.profile.findUnique({ where: { userId: me.id }, select: { fullName: true } });

    res.json(
      ok({
        fullName: profile?.fullName ?? '',
        enrollments: enrollments.map((e) => ({ id: e.course.id, code: e.course.code, name: e.course.name, university: e.course.university })),
        recommendedNotes: recommendedNotes.map(noteCard),
        recommendedResources: recommendedResources.map(resourceDto),
        recentlyViewed: recent.map((v) => ({ viewedAt: v.viewedAt, note: noteCard(v.note) })),
        favorites: favorites.map((f) => ({ savedAt: f.createdAt, note: noteCard(f.note) })),
        downloads: downloads.map((d) => ({ downloadedAt: d.createdAt, basis: d.basis, note: noteCard(d.note) })),
        purchases: purchases.map((p) => ({ purchasedAt: p.createdAt, amount: p.amount, note: noteCard(p.note) })),
        subscription: { active: Boolean(sub), currentPeriodEnd: sub ? await subscriptionPaidThrough(db, me.id) : null },
        notifications,
        unreadNotifications: unread,
      }),
    );
  });

  r.get('/contributor', requireRole('CONTRIBUTOR', 'ADMIN'), async (req, res) => {
    const me = currentUser(req);
    const since30 = new Date(Date.now() - 30 * DAY);
    const mine = { authorId: me.id };
    const [byStatus, notes, downloadsTotal, downloads30, sales, recentDownloads, recentPurchases, recentReviews] = await Promise.all([
      db.note.groupBy({ by: ['status'], where: { ...mine, deletedAt: null }, _count: { _all: true } }),
      db.note.findMany({ where: { ...mine, deletedAt: null }, orderBy: { updatedAt: 'desc' }, include: { ...noteCardInclude, _count: { select: { purchases: true, favorites: true } } } }),
      db.download.count({ where: { note: mine, userId: { not: me.id } } }),
      db.download.count({ where: { note: mine, userId: { not: me.id }, createdAt: { gte: since30 } } }),
      db.purchase.aggregate({ where: { note: mine, status: 'COMPLETED' }, _count: { _all: true }, _sum: { amount: true, creatorEarning: true } }),
      db.download.findMany({ where: { note: mine, userId: { not: me.id } }, orderBy: { createdAt: 'desc' }, take: 10, select: { createdAt: true, basis: true, note: { select: { id: true, title: true } } } }),
      db.purchase.findMany({ where: { note: mine }, orderBy: { createdAt: 'desc' }, take: 10, select: { createdAt: true, creatorEarning: true, note: { select: { id: true, title: true } } } }),
      db.review.findMany({ where: { note: mine }, orderBy: { createdAt: 'desc' }, take: 10, select: { createdAt: true, rating: true, note: { select: { id: true, title: true } } } }),
    ]);
    const counts = Object.fromEntries(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'].map((s) => [s, byStatus.find((b) => b.status === s)?._count._all ?? 0]));
    // Buyer identities are never exposed to sellers.
    const activity = [
      ...recentDownloads.map((d) => ({ type: 'download' as const, at: d.createdAt, note: d.note, detail: d.basis })),
      ...recentPurchases.map((p) => ({ type: 'purchase' as const, at: p.createdAt, note: p.note, detail: p.creatorEarning })),
      ...recentReviews.map((rv) => ({ type: 'review' as const, at: rv.createdAt, note: rv.note, detail: rv.rating })),
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, 12);

    res.json(
      ok({
        counts: { total: notes.length, published: counts.APPROVED, pending: counts.PENDING, rejected: counts.REJECTED, drafts: counts.DRAFT },
        downloads: { total: downloadsTotal, last30Days: downloads30 },
        sales: { count: sales._count._all, gross: sales._sum.amount ?? 0, earnings: sales._sum.creatorEarning ?? 0 },
        notes: notes.map((n) => ({ ...noteCard(n), rejectionReason: n.rejectionReason, submittedAt: n.submittedAt, salesCount: n._count.purchases, favoriteCount: n._count.favorites })),
        activity,
      }),
    );
  });

  r.get('/admin', requireRole('ADMIN'), async (_req, res) => {
    const now = new Date();
    const [users, contributors, published, pending, openReports, purchases, revenue, activeSubs, recentAudit, verifiedResources] = await Promise.all([
      db.user.count({ where: { deletedAt: null } }),
      db.user.count({ where: { deletedAt: null, role: 'CONTRIBUTOR' } }),
      db.note.count({ where: { status: 'APPROVED', deletedAt: null } }),
      db.note.count({ where: { status: 'PENDING', deletedAt: null } }),
      db.report.count({ where: { status: 'OPEN' } }),
      db.purchase.count({ where: { status: 'COMPLETED' } }),
      db.payment.aggregate({ where: { status: 'PAID' }, _sum: { amount: true }, _count: { _all: true } }),
      db.subscription.count({ where: { status: 'ACTIVE', currentPeriodStart: { lte: now }, currentPeriodEnd: { gt: now } } }),
      db.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 15, include: { actor: { select: { email: true, profile: { select: { fullName: true } } } } } }),
      db.resource.count({ where: { status: 'VERIFIED' } }),
    ]);
    res.json(
      ok({
        users,
        contributors,
        publishedNotes: published,
        pendingModeration: pending,
        openReports,
        purchases,
        paidPayments: revenue._count._all,
        revenue: revenue._sum.amount ?? 0,
        activeSubscriptions: activeSubs,
        verifiedResources,
        recentActivity: recentAudit.map((a) => ({
          id: a.id,
          action: a.action,
          entityType: a.entityType,
          entityId: a.entityId,
          createdAt: a.createdAt,
          actor: a.actor ? a.actor.profile?.fullName ?? a.actor.email : 'system',
        })),
      }),
    );
  });

  return r;
}

import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { ok, pageMeta, pageQuery, skipTake } from '../lib/http.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { audit } from '../lib/audit.js';
import { clearSessionCookie, currentUser, requireAuth, requireVerified } from '../middleware/auth.js';
import { activeSubscription, subscriptionPaidThrough } from '../services/access.js';
import { passwordChangedMessage } from '../services/email/templates.js';
import { passwordSchema } from './auth.js';
import { noteCard, noteCardInclude } from './dto.js';

export async function loadMe(ctx: Ctx, userId: string) {
  const user = await ctx.db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { profile: { include: { university: { select: { id: true, name: true } }, faculty: { select: { id: true, name: true } } } } },
  });
  const sub = await activeSubscription(ctx.db, userId);
  const paidThrough = sub ? await subscriptionPaidThrough(ctx.db, userId) : null;
  const unread = await ctx.db.notification.count({ where: { userId, readAt: null } });
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    emailVerified: Boolean(user.emailVerifiedAt),
    createdAt: user.createdAt,
    profile: user.profile
      ? {
          fullName: user.profile.fullName,
          university: user.profile.university,
          faculty: user.profile.faculty,
          major: user.profile.major,
          studentId: user.profile.studentId,
          bio: user.profile.bio,
        }
      : null,
    subscription: { active: Boolean(sub), currentPeriodEnd: paidThrough },
    unreadNotifications: unread,
  };
}

const profileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(80),
    universityId: z.string().min(1),
    facultyId: z.string().min(1),
    major: z.string().trim().min(2).max(80),
    studentId: z.string().trim().max(30).regex(/^[A-Za-z0-9-]*$/).nullable(),
    bio: z.string().trim().max(400).nullable(),
  })
  .partial()
  .strict();

export function usersRouter(ctx: Ctx) {
  const { db, env } = ctx;
  const r = Router();
  r.use(requireAuth);

  r.get('/me', async (req, res) => res.json(ok(await loadMe(ctx, currentUser(req).id))));

  r.patch('/me', async (req, res) => {
    const me = currentUser(req);
    const body = profileSchema.parse(req.body);
    const current = await db.profile.findUniqueOrThrow({ where: { userId: me.id } });
    const universityId = body.universityId ?? current.universityId;
    const facultyId = body.facultyId ?? current.facultyId;
    if (facultyId) {
      const f = await db.faculty.findUnique({ where: { id: facultyId } });
      if (!f || f.universityId !== universityId) throw badRequest('Some fields are invalid.', [{ path: 'facultyId', message: 'Choose a faculty from your university.' }]);
    }
    await db.profile.update({ where: { userId: me.id }, data: body });
    res.json(ok(await loadMe(ctx, me.id)));
  });

  r.patch('/me/password', async (req, res) => {
    const me = currentUser(req);
    const body = z
      .object({ currentPassword: z.string().min(1), newPassword: passwordSchema })
      .refine((d) => d.currentPassword !== d.newPassword, { path: ['newPassword'], message: 'Choose a different password.' })
      .parse(req.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verifyPassword(user.passwordHash, body.currentPassword))) {
      throw new AppError(400, 'WRONG_PASSWORD', 'Your current password is incorrect.', [{ path: 'currentPassword', message: 'Incorrect password.' }]);
    }
    await db.user.update({ where: { id: me.id }, data: { passwordHash: await hashPassword(body.newPassword) } });
    // Sign out every other device.
    await db.session.updateMany({ where: { userId: me.id, revokedAt: null, id: { not: req.auth!.sessionId } }, data: { revokedAt: new Date() } });
    await ctx.email.send(passwordChangedMessage(user.email));
    await audit(db, req, { action: 'auth.password_changed', entityType: 'User', entityId: me.id });
    res.json(ok({ changed: true }));
  });

  r.post('/me/become-contributor', requireVerified, async (req, res) => {
    const me = currentUser(req);
    z.object({ acceptTerms: z.literal(true, { message: 'Accept the contributor terms to continue.' }) }).parse(req.body);
    if (me.role === 'STUDENT') {
      await db.user.update({ where: { id: me.id }, data: { role: 'CONTRIBUTOR' } });
      await audit(db, req, { action: 'user.became_contributor', entityType: 'User', entityId: me.id });
    }
    res.json(ok(await loadMe(ctx, me.id)));
  });

  // Soft delete: personal data is removed, financial history is kept (legal/accounting requirement).
  r.delete('/me', async (req, res) => {
    const me = currentUser(req);
    const { password } = z.object({ password: z.string().min(1) }).parse(req.body);
    const user = await db.user.findUniqueOrThrow({ where: { id: me.id } });
    if (!(await verifyPassword(user.passwordHash, password))) throw new AppError(400, 'WRONG_PASSWORD', 'Password is incorrect.');
    await db.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: me.id },
        data: { email: `deleted+${me.id}@deleted.invalid`, passwordHash: 'deleted', deletedAt: new Date(), status: 'SUSPENDED' },
      });
      await tx.profile.update({ where: { userId: me.id }, data: { fullName: 'Deleted user', studentId: null, bio: null, major: null } });
      await tx.session.updateMany({ where: { userId: me.id }, data: { revokedAt: new Date() } });
      await tx.note.updateMany({ where: { authorId: me.id, deletedAt: null }, data: { deletedAt: new Date(), status: 'ARCHIVED' } });
      await tx.favorite.deleteMany({ where: { userId: me.id } });
      await tx.noteView.deleteMany({ where: { userId: me.id } });
      await tx.enrollment.deleteMany({ where: { userId: me.id } });
    });
    await audit(db, req, { action: 'user.deleted_self', entityType: 'User', entityId: me.id });
    clearSessionCookie(env, res);
    res.json(ok({ deleted: true }));
  });

  // ---- enrollments ----
  r.get('/me/enrollments', async (req, res) => {
    const rows = await db.enrollment.findMany({
      where: { userId: currentUser(req).id },
      include: { course: { include: { university: { select: { id: true, name: true, shortName: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    res.json(ok(rows.map((e) => ({ id: e.id, course: e.course, createdAt: e.createdAt }))));
  });

  r.put('/me/enrollments', async (req, res) => {
    const me = currentUser(req);
    const { courseIds } = z.object({ courseIds: z.array(z.string().min(1)).max(40) }).parse(req.body);
    const unique = [...new Set(courseIds)];
    const found = await db.course.count({ where: { id: { in: unique } } });
    if (found !== unique.length) throw badRequest('One or more courses do not exist.');
    await db.$transaction([
      db.enrollment.deleteMany({ where: { userId: me.id, courseId: { notIn: unique } } }),
      db.enrollment.createMany({ data: unique.map((courseId) => ({ userId: me.id, courseId })), skipDuplicates: true }),
    ]);
    res.json(ok({ courseIds: unique }));
  });

  // ---- personal history ----
  r.get('/me/downloads', async (req, res) => {
    const me = currentUser(req);
    const { page, pageSize } = pageQuery.parse(req.query);
    const [rows, total] = await Promise.all([
      db.download.findMany({ where: { userId: me.id }, orderBy: { createdAt: 'desc' }, ...skipTake(page, pageSize), include: { note: { include: noteCardInclude } } }),
      db.download.count({ where: { userId: me.id } }),
    ]);
    res.json(ok(rows.map((d) => ({ id: d.id, createdAt: d.createdAt, basis: d.basis, note: noteCard(d.note) })), pageMeta(page, pageSize, total)));
  });

  r.get('/me/purchases', async (req, res) => {
    const me = currentUser(req);
    const { page, pageSize } = pageQuery.parse(req.query);
    const [rows, total] = await Promise.all([
      db.purchase.findMany({
        where: { userId: me.id },
        orderBy: { createdAt: 'desc' },
        ...skipTake(page, pageSize),
        include: { note: { include: noteCardInclude }, payment: { select: { merchantOrderId: true, paidAt: true } } },
      }),
      db.purchase.count({ where: { userId: me.id } }),
    ]);
    res.json(
      ok(
        rows.map((p) => ({ id: p.id, amount: p.amount, status: p.status, createdAt: p.createdAt, orderId: p.payment.merchantOrderId, note: noteCard(p.note) })),
        pageMeta(page, pageSize, total),
      ),
    );
  });

  r.get('/me/history', async (req, res) => {
    const me = currentUser(req);
    const { page, pageSize } = pageQuery.parse(req.query);
    const where = { userId: me.id, note: { deletedAt: null, status: 'APPROVED' as const } };
    const [rows, total] = await Promise.all([
      db.noteView.findMany({ where, orderBy: { viewedAt: 'desc' }, ...skipTake(page, pageSize), include: { note: { include: noteCardInclude } } }),
      db.noteView.count({ where }),
    ]);
    res.json(ok(rows.map((v) => ({ viewedAt: v.viewedAt, note: noteCard(v.note) })), pageMeta(page, pageSize, total)));
  });

  r.get('/:id/public', requireVerified, async (req, res) => {
    const u = await db.user.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      select: { id: true, role: true, createdAt: true, profile: { select: { fullName: true, major: true, bio: true, university: { select: { id: true, name: true } } } } },
    });
    if (!u) throw notFound('User');
    const published = await db.note.count({ where: { authorId: u.id, status: 'APPROVED', deletedAt: null } });
    res.json(ok({ ...u, publishedNotes: published }));
  });

  return r;
}

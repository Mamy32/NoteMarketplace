import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { ok, pageMeta, pageQuery, param, skipTake } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { notify } from '../lib/notify.js';
import { slugify } from '../lib/slug.js';
import { currentUser, requireRole } from '../middleware/auth.js';
import { DEFAULT_SETTINGS, getSettings } from '../services/settings.js';
import { noteCard, noteCardInclude, resourceDto, resourceInclude } from './dto.js';
import type { Prisma } from '../generated/prisma/client.js';

const id = z.string().min(1);

export function adminRouter(ctx: Ctx) {
  const { db, storage } = ctx;
  const r = Router();
  r.use(requireRole('ADMIN'));

  // ---------------- deployment check ----------------
  // Shows how the API sees the caller's IP, to confirm TRUST_PROXY after a deploy:
  // `ip` must equal your own public IP when you open it through the website.
  r.get('/debug/client-ip', (req, res) => {
    res.json(ok({ ip: req.ip, chain: req.ips, forwardedFor: req.get('x-forwarded-for') ?? null, trustProxy: ctx.env.TRUST_PROXY }));
  });

  // ---------------- users ----------------
  r.get('/users', async (req, res) => {
    const q = pageQuery
      .extend({ q: z.string().trim().max(100).optional(), role: z.enum(['STUDENT', 'CONTRIBUTOR', 'ADMIN']).optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() })
      .parse(req.query);
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(q.role ? { role: q.role } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ email: { contains: q.q, mode: 'insensitive' } }, { profile: { fullName: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      db.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q.page, q.pageSize),
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          emailVerifiedAt: true,
          lastLoginAt: true,
          createdAt: true,
          profile: { select: { fullName: true, university: { select: { name: true } } } },
          _count: { select: { notes: true, purchases: true } },
        },
      }),
      db.user.count({ where }),
    ]);
    res.json(ok(rows, pageMeta(q.page, q.pageSize, total)));
  });

  r.patch('/users/:id', async (req, res) => {
    const me = currentUser(req);
    const body = z.object({ role: z.enum(['STUDENT', 'CONTRIBUTOR', 'ADMIN']).optional(), status: z.enum(['ACTIVE', 'SUSPENDED']).optional() }).strict().parse(req.body);
    const target = await db.user.findUnique({ where: { id: param(req, 'id') } });
    if (!target || target.deletedAt) throw notFound('User');
    if (target.id === me.id) throw forbidden('You cannot change your own role or status.');
    const updated = await db.user.update({ where: { id: target.id }, data: body, select: { id: true, email: true, role: true, status: true } });
    if (body.status === 'SUSPENDED') await db.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(db, req, { action: 'admin.user_updated', entityType: 'User', entityId: target.id, metadata: { before: { role: target.role, status: target.status }, after: body } });
    res.json(ok(updated));
  });

  // ---------------- moderation ----------------
  const listNotes = async (req: Request, status: 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'ARCHIVED') => {
    const { page, pageSize } = pageQuery.parse(req.query);
    const where = { status, ...(status === 'ARCHIVED' ? {} : { deletedAt: null }) };
    const [rows, total] = await Promise.all([
      db.note.findMany({ where, orderBy: { submittedAt: 'asc' }, ...skipTake(page, pageSize), include: { ...noteCardInclude, _count: { select: { reports: { where: { status: 'OPEN' } } } } } }),
      db.note.count({ where }),
    ]);
    return { rows: rows.map((n) => ({ ...noteCard(n), submittedAt: n.submittedAt, openReports: n._count.reports })), meta: pageMeta(page, pageSize, total) };
  };

  r.get('/notes/pending', async (req, res) => {
    const { rows, meta } = await listNotes(req, 'PENDING');
    res.json(ok(rows, meta));
  });

  r.get('/notes', async (req, res) => {
    const status = z.enum(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED']).default('PENDING').parse(req.query.status);
    const { rows, meta } = await listNotes(req, status);
    res.json(ok(rows, meta));
  });

  r.get('/notes/:id', async (req, res) => {
    const note = await db.note.findUnique({
      where: { id: param(req, 'id') },
      include: {
        ...noteCardInclude,
        files: { orderBy: { createdAt: 'desc' } },
        author: { select: { id: true, email: true, createdAt: true, profile: { select: { fullName: true, studentId: true, university: { select: { name: true } } } } } },
        reports: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!note) throw notFound('Note');
    const original = note.files.find((f) => f.kind === 'ORIGINAL' && f.status === 'VERIFIED');
    res.setHeader('Cache-Control', 'no-store');
    res.json(
      ok({
        ...noteCard({ ...note, files: original ? [{ mimeType: original.mimeType }] : [] } as Parameters<typeof noteCard>[0]),
        status: note.status,
        rejectionReason: note.rejectionReason,
        submittedAt: note.submittedAt,
        authorDetail: note.author,
        files: note.files.map((f) => ({ id: f.id, kind: f.kind, status: f.status, originalName: f.originalName, mimeType: f.mimeType, sizeBytes: f.sizeBytes, pageCount: f.pageCount, sha256: f.sha256, rejectReason: f.rejectReason })),
        reviewUrl: original ? await storage.createSignedReadUrl(original.storageKey, 600, original.mimeType === 'application/pdf' ? undefined : original.originalName) : null,
        reports: note.reports,
      }),
    );
  });

  r.post('/notes/:id/approve', async (req, res) => {
    const me = currentUser(req);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') }, include: { files: { where: { kind: 'ORIGINAL', status: 'VERIFIED' }, take: 1 } } });
    if (!note || note.deletedAt) throw notFound('Note');
    if (note.status !== 'PENDING') throw conflict('INVALID_STATUS', 'Only pending notes can be approved.');
    if (!note.files[0]) throw conflict('FILE_REQUIRED', 'This note has no verified file.');
    await db.$transaction(async (tx) => {
      const changed = await tx.note.updateMany({
        where: { id: note.id, status: 'PENDING' },
        data: { status: 'APPROVED', reviewedAt: new Date(), reviewedById: me.id, rejectionReason: null, publishedAt: note.publishedAt ?? new Date() },
      });
      if (changed.count === 0) throw conflict('INVALID_STATUS', 'This note was already reviewed.');
      await notify(tx, note.authorId, { type: 'NOTE_APPROVED', title: 'Your note is live', body: `“${note.title}” was approved and is now in the marketplace.`, link: `/note/${note.id}` });
      await audit(tx, req, { action: 'admin.note_approved', entityType: 'Note', entityId: note.id });
    });
    res.json(ok({ id: note.id, status: 'APPROVED' }));
  });

  r.post('/notes/:id/reject', async (req, res) => {
    const me = currentUser(req);
    const { reason } = z.object({ reason: z.string().trim().min(10, 'Explain the reason in at least 10 characters.').max(1000) }).parse(req.body);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') } });
    if (!note || note.deletedAt) throw notFound('Note');
    if (note.status !== 'PENDING') throw conflict('INVALID_STATUS', 'Only pending notes can be rejected.');
    await db.$transaction(async (tx) => {
      await tx.note.update({ where: { id: note.id }, data: { status: 'REJECTED', rejectionReason: reason, reviewedAt: new Date(), reviewedById: me.id } });
      await notify(tx, note.authorId, { type: 'NOTE_REJECTED', title: 'Changes needed', body: `“${note.title}” was not approved: ${reason}`, link: `/upload/${note.id}` });
      await audit(tx, req, { action: 'admin.note_rejected', entityType: 'Note', entityId: note.id, metadata: { reason } });
    });
    res.json(ok({ id: note.id, status: 'REJECTED' }));
  });

  r.post('/notes/:id/archive', async (req, res) => {
    const { reason } = z.object({ reason: z.string().trim().min(10).max(1000) }).parse(req.body);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') } });
    if (!note) throw notFound('Note');
    await db.$transaction(async (tx) => {
      await tx.note.update({ where: { id: note.id }, data: { status: 'ARCHIVED', rejectionReason: reason } });
      await notify(tx, note.authorId, { type: 'SYSTEM', title: 'Note removed from the marketplace', body: `“${note.title}” was removed: ${reason}` });
      await audit(tx, req, { action: 'admin.note_archived', entityType: 'Note', entityId: note.id, metadata: { reason } });
    });
    res.json(ok({ id: note.id, status: 'ARCHIVED' }));
  });

  // ---------------- reports ----------------
  r.get('/reports', async (req, res) => {
    const q = pageQuery.extend({ status: z.enum(['OPEN', 'RESOLVED', 'DISMISSED']).default('OPEN') }).parse(req.query);
    const where = { status: q.status };
    const [rows, total] = await Promise.all([
      db.report.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        ...skipTake(q.page, q.pageSize),
        include: {
          note: { select: { id: true, title: true, status: true, authorId: true } },
          resource: { select: { id: true, title: true, url: true } },
          reporter: { select: { id: true, email: true, profile: { select: { fullName: true } } } },
        },
      }),
      db.report.count({ where }),
    ]);
    res.json(ok(rows, pageMeta(q.page, q.pageSize, total)));
  });

  r.post('/reports/:id/resolve', async (req, res) => {
    const me = currentUser(req);
    const body = z.object({ action: z.enum(['DISMISS', 'RESOLVE', 'RESOLVE_AND_ARCHIVE']), resolution: z.string().trim().min(5).max(1000) }).parse(req.body);
    const report = await db.report.findUnique({ where: { id: param(req, 'id') }, include: { note: true } });
    if (!report) throw notFound('Report');
    if (report.status !== 'OPEN') throw conflict('ALREADY_RESOLVED', 'This report was already handled.');
    await db.$transaction(async (tx) => {
      await tx.report.update({
        where: { id: report.id },
        data: { status: body.action === 'DISMISS' ? 'DISMISSED' : 'RESOLVED', resolution: body.resolution, resolvedById: me.id, resolvedAt: new Date() },
      });
      if (body.action === 'RESOLVE_AND_ARCHIVE' && report.note) {
        await tx.note.update({ where: { id: report.note.id }, data: { status: 'ARCHIVED', rejectionReason: body.resolution } });
        await notify(tx, report.note.authorId, { type: 'SYSTEM', title: 'Note removed after a report', body: `“${report.note.title}” was removed: ${body.resolution}` });
      }
      await notify(tx, report.reporterId, { type: 'REPORT_RESOLVED', title: 'Thanks for your report', body: `We reviewed your report and took action: ${body.action === 'DISMISS' ? 'no violation found' : 'resolved'}.` });
      await audit(tx, req, { action: `admin.report_${body.action.toLowerCase()}`, entityType: 'Report', entityId: report.id, metadata: { noteId: report.noteId } });
    });
    res.json(ok({ id: report.id }));
  });

  // ---------------- reference data (catalog) ----------------
  const uniSchema = z.object({ name: z.string().trim().min(2).max(120), shortName: z.string().trim().max(20).optional().nullable(), website: z.string().url().optional().nullable() });
  r.post('/universities', async (req, res) => {
    const b = uniSchema.parse(req.body);
    const row = await db.university.create({ data: { ...b, slug: slugify(b.name) } });
    await audit(db, req, { action: 'admin.university_created', entityType: 'University', entityId: row.id });
    res.status(201).json(ok(row));
  });
  r.patch('/universities/:id', async (req, res) => {
    const b = uniSchema.partial().parse(req.body);
    const row = await db.university.update({ where: { id: param(req, 'id') }, data: { ...b, ...(b.name ? { slug: slugify(b.name) } : {}) } });
    await audit(db, req, { action: 'admin.university_updated', entityType: 'University', entityId: row.id });
    res.json(ok(row));
  });
  r.delete('/universities/:id', async (req, res) => {
    await db.university.delete({ where: { id: param(req, 'id') } });
    await audit(db, req, { action: 'admin.university_deleted', entityType: 'University', entityId: param(req, 'id') });
    res.json(ok({ deleted: true }));
  });

  const facultySchema = z.object({ universityId: id, name: z.string().trim().min(2).max(120) });
  r.post('/faculties', async (req, res) => {
    const b = facultySchema.parse(req.body);
    const row = await db.faculty.create({ data: { ...b, slug: slugify(b.name) } });
    await audit(db, req, { action: 'admin.faculty_created', entityType: 'Faculty', entityId: row.id });
    res.status(201).json(ok(row));
  });
  r.patch('/faculties/:id', async (req, res) => {
    const b = facultySchema.omit({ universityId: true }).parse(req.body);
    const row = await db.faculty.update({ where: { id: param(req, 'id') }, data: { name: b.name, slug: slugify(b.name) } });
    await audit(db, req, { action: 'admin.faculty_updated', entityType: 'Faculty', entityId: row.id });
    res.json(ok(row));
  });
  r.delete('/faculties/:id', async (req, res) => {
    if (await db.course.count({ where: { facultyId: param(req, 'id') } })) throw conflict('IN_USE', 'Move or delete this faculty’s courses first.');
    await db.faculty.delete({ where: { id: param(req, 'id') } });
    await audit(db, req, { action: 'admin.faculty_deleted', entityType: 'Faculty', entityId: param(req, 'id') });
    res.json(ok({ deleted: true }));
  });

  const categorySchema = z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(300).optional().nullable(), sortOrder: z.coerce.number().int().min(0).max(1000).optional() });
  r.post('/categories', async (req, res) => {
    const b = categorySchema.parse(req.body);
    const row = await db.category.create({ data: { ...b, slug: slugify(b.name) } });
    await audit(db, req, { action: 'admin.category_created', entityType: 'Category', entityId: row.id });
    res.status(201).json(ok(row));
  });
  r.patch('/categories/:id', async (req, res) => {
    const b = categorySchema.partial().parse(req.body);
    const row = await db.category.update({ where: { id: param(req, 'id') }, data: { ...b, ...(b.name ? { slug: slugify(b.name) } : {}) } });
    await audit(db, req, { action: 'admin.category_updated', entityType: 'Category', entityId: row.id });
    res.json(ok(row));
  });
  r.delete('/categories/:id', async (req, res) => {
    if (await db.subject.count({ where: { categoryId: param(req, 'id') } })) throw conflict('IN_USE', 'Move or delete this category’s subjects first.');
    await db.category.delete({ where: { id: param(req, 'id') } });
    await audit(db, req, { action: 'admin.category_deleted', entityType: 'Category', entityId: param(req, 'id') });
    res.json(ok({ deleted: true }));
  });

  const subjectSchema = z.object({ categoryId: id, name: z.string().trim().min(2).max(100), description: z.string().trim().max(500).optional().nullable() });
  r.post('/subjects', async (req, res) => {
    const b = subjectSchema.parse(req.body);
    const row = await db.subject.create({ data: { ...b, slug: slugify(b.name) } });
    await audit(db, req, { action: 'admin.subject_created', entityType: 'Subject', entityId: row.id });
    res.status(201).json(ok(row));
  });
  r.patch('/subjects/:id', async (req, res) => {
    const b = subjectSchema.partial().parse(req.body);
    const row = await db.subject.update({ where: { id: param(req, 'id') }, data: { ...b, ...(b.name ? { slug: slugify(b.name) } : {}) } });
    await audit(db, req, { action: 'admin.subject_updated', entityType: 'Subject', entityId: row.id });
    res.json(ok(row));
  });
  r.delete('/subjects/:id', async (req, res) => {
    const sid = param(req, 'id');
    if ((await db.note.count({ where: { subjectId: sid } })) || (await db.resource.count({ where: { subjectId: sid } }))) throw conflict('IN_USE', 'Notes or resources still use this subject.');
    await db.subject.delete({ where: { id: sid } });
    await audit(db, req, { action: 'admin.subject_deleted', entityType: 'Subject', entityId: sid });
    res.json(ok({ deleted: true }));
  });

  const courseSchema = z.object({
    universityId: id,
    facultyId: id.optional().nullable(),
    code: z.string().trim().toUpperCase().regex(/^[A-Z]{2,6}\d{2,6}$/, 'Use a code like COMP6047.'),
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(1000).optional().nullable(),
    suggestedSemester: z.coerce.number().int().min(1).max(14).optional().nullable(),
    subjectIds: z.array(id).min(1, 'Link at least one subject.').max(10),
  });
  r.post('/courses', async (req, res) => {
    const { subjectIds, ...b } = courseSchema.parse(req.body);
    if (b.facultyId) {
      const f = await db.faculty.findUnique({ where: { id: b.facultyId } });
      if (!f || f.universityId !== b.universityId) throw badRequest('Faculty does not belong to that university.');
    }
    const row = await db.course.create({ data: { ...b, subjects: { create: subjectIds.map((subjectId) => ({ subjectId })) } } });
    await audit(db, req, { action: 'admin.course_created', entityType: 'Course', entityId: row.id });
    res.status(201).json(ok(row));
  });
  r.patch('/courses/:id', async (req, res) => {
    const { subjectIds, ...b } = courseSchema.partial().parse(req.body);
    const cid = param(req, 'id');
    const row = await db.$transaction(async (tx) => {
      if (subjectIds) {
        await tx.courseSubject.deleteMany({ where: { courseId: cid } });
        await tx.courseSubject.createMany({ data: subjectIds.map((subjectId) => ({ courseId: cid, subjectId })) });
      }
      return tx.course.update({ where: { id: cid }, data: b });
    });
    await audit(db, req, { action: 'admin.course_updated', entityType: 'Course', entityId: row.id });
    res.json(ok(row));
  });
  r.delete('/courses/:id', async (req, res) => {
    const cid = param(req, 'id');
    if (await db.note.count({ where: { courseId: cid } })) throw conflict('IN_USE', 'Notes still use this course.');
    await db.course.delete({ where: { id: cid } });
    await audit(db, req, { action: 'admin.course_deleted', entityType: 'Course', entityId: cid });
    res.json(ok({ deleted: true }));
  });

  // ---------------- resources ----------------
  r.get('/resources', async (req, res) => {
    const q = pageQuery.extend({ status: z.enum(['VERIFIED', 'UNVERIFIED', 'BROKEN']).optional() }).parse(req.query);
    const where = q.status ? { status: q.status } : {};
    const [rows, total] = await Promise.all([
      db.resource.findMany({ where, include: resourceInclude, orderBy: { title: 'asc' }, ...skipTake(q.page, q.pageSize) }),
      db.resource.count({ where }),
    ]);
    res.json(ok(rows.map((x) => ({ ...resourceDto(x), lastCheckedAt: x.lastCheckedAt, lastHttpStatus: x.lastHttpStatus })), pageMeta(q.page, q.pageSize, total)));
  });

  // ---------------- payments ----------------
  r.get('/payments', async (req, res) => {
    const q = pageQuery.extend({ status: z.enum(['PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELED']).optional() }).parse(req.query);
    const where = q.status ? { status: q.status } : {};
    const [rows, total] = await Promise.all([
      db.payment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q.page, q.pageSize),
        include: { user: { select: { email: true } }, note: { select: { id: true, title: true } } },
      }),
      db.payment.count({ where }),
    ]);
    res.json(
      ok(
        rows.map((p) => ({
          id: p.id,
          merchantOrderId: p.merchantOrderId,
          purpose: p.purpose,
          amount: p.amount,
          status: p.status,
          paymentMethod: p.paymentMethod,
          failureReason: p.failureReason,
          createdAt: p.createdAt,
          paidAt: p.paidAt,
          user: p.user.email,
          note: p.note,
        })),
        pageMeta(q.page, q.pageSize, total),
      ),
    );
  });

  // ---------------- settings & audit ----------------
  r.get('/settings', async (_req, res) => res.json(ok(await getSettings(db))));

  r.patch('/settings', async (req, res) => {
    const me = currentUser(req);
    const body = z
      .object({
        subscriptionPrice: z.coerce.number().int().min(1_000).max(1_000_000),
        subscriptionDays: z.coerce.number().int().min(1).max(366),
        commissionRate: z.coerce.number().min(0).max(0.9),
        minNotePrice: z.coerce.number().int().min(1_000).max(1_000_000),
        maxNotePrice: z.coerce.number().int().min(1_000).max(10_000_000),
      })
      .partial()
      .strict()
      .parse(req.body);
    const before = await getSettings(db);
    const next = { ...before, ...body };
    if (next.minNotePrice > next.maxNotePrice) throw badRequest('Minimum note price must not exceed the maximum.');
    await db.$transaction(
      Object.entries(body).map(([key, value]) =>
        db.platformSetting.upsert({ where: { key }, create: { key, value: value as number, updatedById: me.id }, update: { value: value as number, updatedById: me.id } }),
      ),
    );
    await audit(db, req, { action: 'admin.settings_updated', entityType: 'PlatformSetting', metadata: { before: { ...before } as Record<string, number>, after: { ...next } as Record<string, number> } });
    res.json(ok({ ...DEFAULT_SETTINGS, ...next }));
  });

  r.get('/audit-logs', async (req, res) => {
    const q = pageQuery.extend({ entityType: z.string().max(40).optional(), action: z.string().max(80).optional() }).parse(req.query);
    const where = { ...(q.entityType ? { entityType: q.entityType } : {}), ...(q.action ? { action: { startsWith: q.action } } : {}) };
    const [rows, total] = await Promise.all([
      db.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q.page, q.pageSize), include: { actor: { select: { email: true } } } }),
      db.auditLog.count({ where }),
    ]);
    res.json(ok(rows, pageMeta(q.page, q.pageSize, total)));
  });

  return r;
}

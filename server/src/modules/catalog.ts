import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { notFound } from '../lib/errors.js';
import { ok, pageMeta, pageQuery, param, skipTake } from '../lib/http.js';
import type { Prisma } from '../generated/prisma/client.js';
import { getSettings } from '../services/settings.js';

const publishedNotes = { where: { status: 'APPROVED' as const, deletedAt: null } };
const verifiedResources = { where: { status: 'VERIFIED' as const } };

/** Reference data. Read-only and public (the registration form needs universities and faculties). */
export function catalogRouter(ctx: Ctx) {
  const { db } = ctx;
  const r = Router();

  /** Public, real numbers for the landing page. */
  r.get('/catalog/summary', async (_req, res) => {
    const [publishedNotes, verifiedResources, courses, settings] = await Promise.all([
      db.note.count({ where: { status: 'APPROVED', deletedAt: null } }),
      db.resource.count({ where: { status: 'VERIFIED' } }),
      db.course.count(),
      getSettings(db),
    ]);
    res.json(ok({ publishedNotes, verifiedResources, courses, subscriptionPrice: settings.subscriptionPrice, subscriptionDays: settings.subscriptionDays, paymentsEnabled: Boolean(ctx.payments) }));
  });

  r.get('/universities', async (_req, res) => {
    const rows = await db.university.findMany({ orderBy: { name: 'asc' }, include: { faculties: { orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true } } } });
    res.json(ok(rows.map(({ createdAt: _c, updatedAt: _u, ...u }) => u)));
  });

  r.get('/universities/:id/faculties', async (req, res) => {
    const rows = await db.faculty.findMany({ where: { universityId: param(req, 'id') }, orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true } });
    res.json(ok(rows));
  });

  r.get('/categories', async (_req, res) => {
    const rows = await db.category.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { subjects: { orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true, _count: { select: { notes: publishedNotes, resources: verifiedResources } } } } },
    });
    res.json(
      ok(
        rows.map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.slug,
          description: c.description,
          subjects: c.subjects.map((s) => ({ id: s.id, name: s.name, slug: s.slug, noteCount: s._count.notes, resourceCount: s._count.resources })),
        })),
      ),
    );
  });

  r.get('/subjects', async (req, res) => {
    const q = z.object({ categoryId: z.string().optional(), category: z.string().optional() }).parse(req.query);
    const rows = await db.subject.findMany({
      where: { ...(q.categoryId ? { categoryId: q.categoryId } : {}), ...(q.category ? { category: { slug: q.category } } : {}) },
      orderBy: { name: 'asc' },
      include: { category: { select: { id: true, name: true, slug: true } } },
    });
    res.json(ok(rows.map((s) => ({ id: s.id, name: s.name, slug: s.slug, description: s.description, category: s.category }))));
  });

  r.get('/subjects/:slug', async (req, res) => {
    const s = await db.subject.findFirst({
      where: { OR: [{ slug: param(req, 'slug') }, { id: param(req, 'slug') }] },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        courses: { include: { course: { include: { university: { select: { id: true, name: true, shortName: true } }, _count: { select: { notes: publishedNotes } } } } } },
        _count: { select: { notes: publishedNotes, resources: verifiedResources } },
      },
    });
    if (!s) throw notFound('Subject');
    res.json(
      ok({
        id: s.id,
        name: s.name,
        slug: s.slug,
        description: s.description,
        category: s.category,
        noteCount: s._count.notes,
        resourceCount: s._count.resources,
        courses: s.courses
          .map(({ course: c }) => ({ id: c.id, code: c.code, name: c.name, suggestedSemester: c.suggestedSemester, university: c.university, noteCount: c._count.notes }))
          .sort((a, b) => a.code.localeCompare(b.code)),
      }),
    );
  });

  r.get('/courses', async (req, res) => {
    const q = pageQuery
      .extend({
        q: z.string().trim().max(100).optional(),
        universityId: z.string().optional(),
        subjectId: z.string().optional(),
        categoryId: z.string().optional(),
        pageSize: z.coerce.number().int().min(1).max(200).default(50),
      })
      .parse(req.query);
    const where: Prisma.CourseWhereInput = {
      ...(q.universityId ? { universityId: q.universityId } : {}),
      ...(q.subjectId ? { subjects: { some: { subjectId: q.subjectId } } } : {}),
      ...(q.categoryId ? { subjects: { some: { subject: { categoryId: q.categoryId } } } } : {}),
      ...(q.q ? { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      db.course.findMany({
        where,
        orderBy: [{ suggestedSemester: 'asc' }, { code: 'asc' }],
        ...skipTake(q.page, q.pageSize),
        include: {
          university: { select: { id: true, name: true, shortName: true } },
          subjects: { select: { subject: { select: { id: true, name: true, slug: true } } } },
          _count: { select: { notes: publishedNotes, resources: verifiedResources } },
        },
      }),
      db.course.count({ where }),
    ]);
    res.json(
      ok(
        rows.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          suggestedSemester: c.suggestedSemester,
          university: c.university,
          subjects: c.subjects.map((s) => s.subject),
          noteCount: c._count.notes,
          resourceCount: c._count.resources,
        })),
        pageMeta(q.page, q.pageSize, total),
      ),
    );
  });

  r.get('/courses/:id', async (req, res) => {
    const c = await db.course.findUnique({
      where: { id: param(req, 'id') },
      include: {
        university: { select: { id: true, name: true, shortName: true } },
        faculty: { select: { id: true, name: true } },
        subjects: { select: { subject: { select: { id: true, name: true, slug: true, category: { select: { id: true, name: true, slug: true } } } } } },
        _count: { select: { notes: publishedNotes, resources: verifiedResources, enrollments: true } },
      },
    });
    if (!c) throw notFound('Course');
    res.json(
      ok({
        id: c.id,
        code: c.code,
        name: c.name,
        description: c.description,
        suggestedSemester: c.suggestedSemester,
        university: c.university,
        faculty: c.faculty,
        subjects: c.subjects.map((s) => s.subject),
        noteCount: c._count.notes,
        resourceCount: c._count.resources,
        enrolledCount: c._count.enrollments,
      }),
    );
  });

  r.get('/courses/:id/subjects', async (req, res) => {
    const c = await db.course.findUnique({
      where: { id: param(req, 'id') },
      include: { subjects: { select: { subject: { select: { id: true, name: true, slug: true, description: true, category: { select: { id: true, name: true, slug: true } } } } } } },
    });
    if (!c) throw notFound('Course');
    res.json(ok(c.subjects.map((s) => s.subject)));
  });

  return r;
}

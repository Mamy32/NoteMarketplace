import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { notFound } from '../lib/errors.js';
import { ok, pageMeta, pageQuery, param, skipTake } from '../lib/http.js';
import { requireVerified } from '../middleware/auth.js';
import { resourceDto, resourceInclude } from './dto.js';
import type { Prisma } from '../generated/prisma/client.js';

/** Externally hosted, openly licensed resources. Only VERIFIED entries are ever shown. */
export function resourcesRouter({ db }: Ctx) {
  const r = Router();
  r.use(requireVerified);

  r.get('/', async (req, res) => {
    const q = pageQuery
      .extend({
        q: z.string().trim().max(100).optional(),
        subjectId: z.string().optional(),
        subject: z.string().optional(),
        categoryId: z.string().optional(),
        category: z.string().optional(),
        courseId: z.string().optional(),
        type: z.enum(['TEXTBOOK', 'COURSE', 'LECTURE_NOTES', 'VIDEO_LECTURES', 'PROBLEM_SET', 'DOCUMENTATION', 'INTERACTIVE']).optional(),
      })
      .parse(req.query);
    const where: Prisma.ResourceWhereInput = {
      status: 'VERIFIED',
      ...(q.subjectId ? { subjectId: q.subjectId } : {}),
      ...(q.subject ? { subject: { slug: q.subject } } : {}),
      ...(q.categoryId ? { subject: { categoryId: q.categoryId } } : {}),
      ...(q.category ? { subject: { category: { slug: q.category } } } : {}),
      ...(q.courseId ? { OR: [{ courseId: q.courseId }, { subject: { courses: { some: { courseId: q.courseId } } } }] } : {}),
      ...(q.type ? { resourceType: q.type } : {}),
      ...(q.q
        ? {
            AND: [
              {
                OR: [
                  { title: { contains: q.q, mode: 'insensitive' } },
                  { description: { contains: q.q, mode: 'insensitive' } },
                  { authors: { contains: q.q, mode: 'insensitive' } },
                  { subject: { name: { contains: q.q, mode: 'insensitive' } } },
                ],
              },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.resource.findMany({ where, include: resourceInclude, orderBy: [{ subject: { name: 'asc' } }, { title: 'asc' }], ...skipTake(q.page, q.pageSize) }),
      db.resource.count({ where }),
    ]);
    res.json(ok(rows.map(resourceDto), pageMeta(q.page, q.pageSize, total)));
  });

  r.get('/:id', async (req, res) => {
    const row = await db.resource.findFirst({ where: { id: param(req, 'id'), status: 'VERIFIED' }, include: resourceInclude });
    if (!row) throw notFound('Resource');
    res.json(ok(resourceDto(row)));
  });

  return r;
}

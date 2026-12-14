import { Router, type Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Ctx } from '../app.js';
import { AppError, badRequest, conflict, forbidden, notFound, unprocessable } from '../lib/errors.js';
import { ok, pageMeta, pageQuery, param } from '../lib/http.js';
import { slugify } from '../lib/slug.js';
import { audit } from '../lib/audit.js';
import { currentUser, requireRole, requireVerified } from '../middleware/auth.js';
import { activeSubscription, noteAccess } from '../services/access.js';
import { getSettings } from '../services/settings.js';
import { ALLOWED_TYPES, buildPdfPreview, inspectFile, kindFromDeclared, previewPageCount, type FileKind } from '../services/files.js';
import { noteCard, noteCardInclude } from './dto.js';
import { Prisma, type Note } from '../generated/prisma/client.js';
import type { AuthUser } from '../types/express.js';

export const LANGUAGES = ['id', 'en', 'id-en'] as const;
const academicYear = z
  .string()
  .regex(/^\d{4}\/\d{4}$/, 'Use the format 2025/2026.')
  .refine((v) => Number(v.slice(5)) === Number(v.slice(0, 4)) + 1, 'The second year must follow the first.');

const noteFields = z.object({
  title: z.string().trim().min(8, 'Use at least 8 characters.').max(120),
  description: z.string().trim().min(40, 'Describe the note in at least 40 characters.').max(2000),
  courseId: z.string().min(1, 'Choose a course.'),
  subjectId: z.string().min(1, 'Choose a subject.'),
  semester: z.coerce.number().int().min(1).max(14),
  academicYear,
  language: z.enum(LANGUAGES),
  tags: z
    .array(z.string().trim().toLowerCase().min(2).max(30).regex(/^[\p{L}\p{N} +#.\-]+$/u, 'Tags can contain letters, numbers, spaces and + # . -'))
    .max(10)
    .default([]),
  accessType: z.enum(['FREE', 'PREMIUM']),
  price: z.coerce.number().int().min(0).default(0),
  coverPalette: z.coerce.number().int().min(0).max(4).default(0),
});

const searchSchema = pageQuery.extend({
  q: z.string().trim().max(120).optional(),
  category: z.string().max(80).optional(),
  categoryId: z.string().max(40).optional(),
  subject: z.string().max(80).optional(),
  subjectId: z.string().max(40).optional(),
  courseId: z.string().max(40).optional(),
  universityId: z.string().max(40).optional(),
  authorId: z.string().max(40).optional(),
  semester: z.coerce.number().int().min(1).max(14).optional(),
  language: z.enum(LANGUAGES).optional(),
  access: z.enum(['free', 'premium']).optional(),
  sort: z.enum(['relevance', 'newest', 'popular', 'rating']).optional(),
  pageSize: z.coerce.number().int().min(1).max(48).default(24),
});

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Marketplace search: filtering, relevance ranking and pagination in one SQL statement (parameterised). */
async function searchNotes(ctx: Ctx, f: z.infer<typeof searchSchema>) {
  const conds: Prisma.Sql[] = [Prisma.sql`n."status" = 'APPROVED'`, Prisma.sql`n."deletedAt" IS NULL`];
  const q = f.q?.trim();
  const like = q ? `%${likeEscape(q)}%` : '';
  const doc = Prisma.sql`to_tsvector('simple', n."title" || ' ' || n."description" || ' ' || c."code" || ' ' || c."name" || ' ' || s."name" || ' ' ||
    coalesce((SELECT string_agg(t."name", ' ') FROM "NoteTag" nt JOIN "Tag" t ON t."id" = nt."tagId" WHERE nt."noteId" = n."id"), ''))`;
  if (q) {
    conds.push(
      Prisma.sql`(${doc} @@ websearch_to_tsquery('simple', ${q}) OR n."title" ILIKE ${like} OR c."code" ILIKE ${like} OR c."name" ILIKE ${like} OR s."name" ILIKE ${like})`,
    );
  }
  if (f.categoryId) conds.push(Prisma.sql`s."categoryId" = ${f.categoryId}`);
  if (f.category) conds.push(Prisma.sql`s."categoryId" = (SELECT "id" FROM "Category" WHERE "slug" = ${f.category})`);
  if (f.subjectId) conds.push(Prisma.sql`n."subjectId" = ${f.subjectId}`);
  if (f.subject) conds.push(Prisma.sql`s."slug" = ${f.subject}`);
  if (f.courseId) conds.push(Prisma.sql`n."courseId" = ${f.courseId}`);
  if (f.universityId) conds.push(Prisma.sql`c."universityId" = ${f.universityId}`);
  if (f.authorId) conds.push(Prisma.sql`n."authorId" = ${f.authorId}`);
  if (f.semester) conds.push(Prisma.sql`n."semester" = ${f.semester}`);
  if (f.language) conds.push(Prisma.sql`n."language" = ${f.language}`);
  if (f.access) conds.push(Prisma.sql`n."accessType"::text = ${f.access === 'free' ? 'FREE' : 'PREMIUM'}`);

  const where = Prisma.join(conds, ' AND ');
  const from = Prisma.sql`FROM "Note" n JOIN "Course" c ON c."id" = n."courseId" JOIN "Subject" s ON s."id" = n."subjectId"`;
  const sort = f.sort ?? (q ? 'relevance' : 'newest');
  const score = q
    ? Prisma.sql`(ts_rank_cd(${doc}, websearch_to_tsquery('simple', ${q})) + CASE WHEN n."title" ILIKE ${like} THEN 1 ELSE 0 END + CASE WHEN c."code" ILIKE ${like} THEN 2 ELSE 0 END)`
    : Prisma.sql`0`;
  const order =
    sort === 'relevance'
      ? Prisma.sql`score DESC, n."downloadCount" DESC, n."publishedAt" DESC`
      : sort === 'popular'
        ? Prisma.sql`n."downloadCount" DESC, n."ratingCount" DESC, n."publishedAt" DESC`
        : sort === 'rating'
          ? Prisma.sql`n."ratingAvg" DESC, n."ratingCount" DESC, n."publishedAt" DESC`
          : Prisma.sql`n."publishedAt" DESC NULLS LAST, n."id" DESC`;

  const offset = (f.page - 1) * f.pageSize;
  const [ids, count] = await Promise.all([
    ctx.db.$queryRaw<{ id: string }[]>`SELECT n."id", ${score} AS score ${from} WHERE ${where} ORDER BY ${order} LIMIT ${f.pageSize} OFFSET ${offset}`,
    ctx.db.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total ${from} WHERE ${where}`,
  ]);
  const rows = await ctx.db.note.findMany({ where: { id: { in: ids.map((r) => r.id) } }, include: noteCardInclude });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return { notes: ids.map((r) => byId.get(r.id)!).filter(Boolean), total: count[0]?.total ?? 0, sort };
}

async function loadOwnNote(ctx: Ctx, req: Request, allowAdmin = false) {
  const me = currentUser(req);
  const note = await ctx.db.note.findUnique({ where: { id: param(req, 'id') } });
  if (!note || note.deletedAt) throw notFound('Note');
  if (note.authorId !== me.id && !(allowAdmin && me.role === 'ADMIN')) throw forbidden('Only the author can change this note.');
  return note;
}

async function validateNoteRefs(ctx: Ctx, data: { courseId: string; subjectId: string; accessType: 'FREE' | 'PREMIUM'; price: number }) {
  const course = await ctx.db.course.findUnique({ where: { id: data.courseId }, include: { subjects: true } });
  if (!course) throw badRequest('Some fields are invalid.', [{ path: 'courseId', message: 'Choose a course from the list.' }]);
  if (!course.subjects.some((s) => s.subjectId === data.subjectId)) {
    throw badRequest('Some fields are invalid.', [{ path: 'subjectId', message: 'Choose a subject that belongs to this course.' }]);
  }
  const settings = await getSettings(ctx.db);
  if (data.accessType === 'FREE') return 0;
  if (data.price < settings.minNotePrice || data.price > settings.maxNotePrice || data.price % 1000 !== 0) {
    throw badRequest('Some fields are invalid.', [
      { path: 'price', message: `Premium notes cost between Rp${settings.minNotePrice.toLocaleString('id-ID')} and Rp${settings.maxNotePrice.toLocaleString('id-ID')}, in steps of Rp1.000.` },
    ]);
  }
  return data.price;
}

const tagConnect = (tags: string[]) =>
  [...new Set(tags)].map((name) => ({ tag: { connectOrCreate: { where: { name }, create: { name } } } }));

const viewerIsPrivileged = (me: AuthUser, note: Pick<Note, 'authorId'>) => me.role === 'ADMIN' || note.authorId === me.id;

export function notesRouter(ctx: Ctx) {
  const { db, storage, env, limiters } = ctx;
  const maxBytes = Math.round(env.MAX_UPLOAD_MB * 1024 * 1024);
  const r = Router();
  r.use(requireVerified);

  // ---------- marketplace ----------
  r.get('/', async (req, res) => {
    const f = searchSchema.parse(req.query);
    const me = currentUser(req);
    const { notes, total, sort } = await searchNotes(ctx, f);
    const ids = notes.map((n) => n.id);
    const [favs, purchases] = await Promise.all([
      db.favorite.findMany({ where: { userId: me.id, noteId: { in: ids } }, select: { noteId: true } }),
      db.purchase.findMany({ where: { userId: me.id, noteId: { in: ids }, status: 'COMPLETED' }, select: { noteId: true } }),
    ]);
    const fav = new Set(favs.map((x) => x.noteId));
    const bought = new Set(purchases.map((x) => x.noteId));
    res.json(
      ok(
        notes.map((n) => ({ ...noteCard(n), isFavorite: fav.has(n.id), purchased: bought.has(n.id), isMine: n.authorId === me.id })),
        { ...pageMeta(f.page, f.pageSize, total), sort },
      ),
    );
  });

  r.get('/mine', async (req, res) => {
    const me = currentUser(req);
    const q = pageQuery.extend({ status: z.enum(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED']).optional(), pageSize: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
    const where = { authorId: me.id, deletedAt: null, ...(q.status ? { status: q.status } : {}) };
    const [rows, total] = await Promise.all([
      db.note.findMany({ where, include: noteCardInclude, orderBy: { updatedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      db.note.count({ where }),
    ]);
    res.json(ok(rows.map((n) => ({ ...noteCard(n), rejectionReason: n.rejectionReason, submittedAt: n.submittedAt })), pageMeta(q.page, q.pageSize, total)));
  });

  r.get('/:id', async (req, res) => {
    const me = currentUser(req);
    const note = await db.note.findUnique({
      where: { id: param(req, 'id') },
      include: {
        ...noteCardInclude,
        author: { select: { id: true, profile: { select: { fullName: true, major: true, university: { select: { name: true } } } } } },
        course: { select: { id: true, code: true, name: true, university: { select: { id: true, name: true, shortName: true } }, faculty: { select: { id: true, name: true } } } },
        files: { where: { status: 'VERIFIED' }, select: { id: true, kind: true, mimeType: true, sizeBytes: true, pageCount: true, originalName: true } },
      },
    });
    if (!note) throw notFound('Note');
    const privileged = viewerIsPrivileged(me, note);
    const access = await noteAccess(db, me, note);
    const visible = (!note.deletedAt && note.status === 'APPROVED') || privileged || access === 'PURCHASE';
    if (!visible) throw notFound('Note');

    const [favorite, purchase, myReview, downloaded, sub] = await Promise.all([
      db.favorite.findUnique({ where: { userId_noteId: { userId: me.id, noteId: note.id } } }),
      db.purchase.findUnique({ where: { userId_noteId: { userId: me.id, noteId: note.id } } }),
      db.review.findUnique({ where: { userId_noteId: { userId: me.id, noteId: note.id } } }),
      db.download.findFirst({ where: { userId: me.id, noteId: note.id }, select: { id: true } }),
      activeSubscription(db, me.id),
    ]);
    if (note.status === 'APPROVED' && !note.deletedAt && note.authorId !== me.id) {
      await db.noteView.upsert({ where: { userId_noteId: { userId: me.id, noteId: note.id } }, create: { userId: me.id, noteId: note.id }, update: { viewedAt: new Date() } });
    }
    const original = note.files.find((f) => f.kind === 'ORIGINAL');
    const preview = note.files.find((f) => f.kind === 'PREVIEW');
    const card = noteCard({ ...note, files: original ? [{ mimeType: original.mimeType }] : [] } as Parameters<typeof noteCard>[0]);
    res.json(
      ok({
        ...card,
        faculty: note.course.faculty,
        author: {
          id: note.author.id,
          fullName: note.author.profile?.fullName ?? 'BombaNotes member',
          major: note.author.profile?.major ?? null,
          university: note.author.profile?.university?.name ?? null,
        },
        deleted: Boolean(note.deletedAt),
        submittedAt: note.submittedAt,
        reviewedAt: note.reviewedAt,
        rejectionReason: privileged ? note.rejectionReason : null,
        file: original ? { fileType: card.fileType, sizeBytes: original.sizeBytes, pageCount: original.pageCount, originalName: privileged ? original.originalName : null } : null,
        preview: { available: Boolean(preview), pages: preview?.pageCount ?? 0 },
        viewer: {
          access,
          isAuthor: note.authorId === me.id,
          isAdmin: me.role === 'ADMIN',
          isFavorite: Boolean(favorite),
          purchased: purchase?.status === 'COMPLETED',
          subscriptionActive: Boolean(sub),
          canReview: note.authorId !== me.id && Boolean(downloaded || purchase),
          myReview: myReview ? { rating: myReview.rating, comment: myReview.comment, updatedAt: myReview.updatedAt } : null,
        },
      }),
    );
  });

  // ---------- authoring ----------
  r.post('/', requireRole('CONTRIBUTOR', 'ADMIN'), async (req, res) => {
    const me = currentUser(req);
    const body = noteFields.parse(req.body);
    const price = await validateNoteRefs(ctx, body);
    const note = await db.note.create({
      data: {
        authorId: me.id,
        title: body.title,
        description: body.description,
        courseId: body.courseId,
        subjectId: body.subjectId,
        semester: body.semester,
        academicYear: body.academicYear,
        language: body.language,
        accessType: body.accessType,
        price,
        coverPalette: body.coverPalette,
        status: 'DRAFT',
        tags: { create: tagConnect(body.tags) },
      },
      include: noteCardInclude,
    });
    res.status(201).json(ok(noteCard(note)));
  });

  r.patch('/:id', async (req, res) => {
    const note = await loadOwnNote(ctx, req);
    if (note.status === 'ARCHIVED') throw conflict('NOTE_ARCHIVED', 'Archived notes cannot be edited.');
    const body = noteFields.partial().strict().parse(req.body);
    const merged = { courseId: body.courseId ?? note.courseId, subjectId: body.subjectId ?? note.subjectId, accessType: body.accessType ?? note.accessType, price: body.price ?? note.price };
    const price = await validateNoteRefs(ctx, merged);
    // Changing a published note sends it back to moderation.
    const status = note.status === 'APPROVED' ? 'PENDING' : note.status;
    const updated = await db.$transaction(async (tx) => {
      if (body.tags) await tx.noteTag.deleteMany({ where: { noteId: note.id } });
      return tx.note.update({
        where: { id: note.id },
        data: {
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.semester !== undefined ? { semester: body.semester } : {}),
          ...(body.academicYear !== undefined ? { academicYear: body.academicYear } : {}),
          ...(body.language !== undefined ? { language: body.language } : {}),
          ...(body.coverPalette !== undefined ? { coverPalette: body.coverPalette } : {}),
          courseId: merged.courseId,
          subjectId: merged.subjectId,
          accessType: merged.accessType,
          price,
          status,
          ...(status === 'PENDING' && note.status === 'APPROVED' ? { submittedAt: new Date() } : {}),
          ...(body.tags ? { tags: { create: tagConnect(body.tags) } } : {}),
        },
        include: noteCardInclude,
      });
    });
    res.json(ok({ ...noteCard(updated), requeuedForReview: note.status === 'APPROVED' }));
  });

  r.delete('/:id', async (req, res) => {
    const note = await loadOwnNote(ctx, req, true);
    // Soft delete: purchases, payments and download history stay intact; buyers keep access.
    await db.note.update({ where: { id: note.id }, data: { deletedAt: new Date(), status: 'ARCHIVED' } });
    await audit(db, req, { action: 'note.deleted', entityType: 'Note', entityId: note.id, metadata: { byAuthor: note.authorId === currentUser(req).id } });
    res.json(ok({ deleted: true }));
  });

  r.post('/:id/submit', async (req, res) => {
    const note = await loadOwnNote(ctx, req);
    z.object({ confirmRights: z.literal(true, { message: 'Confirm that you wrote these notes and have the right to share them.' }) }).parse(req.body);
    if (!['DRAFT', 'REJECTED'].includes(note.status)) throw conflict('INVALID_STATUS', `A ${note.status.toLowerCase()} note cannot be submitted.`);
    const file = await db.noteFile.findFirst({ where: { noteId: note.id, kind: 'ORIGINAL', status: 'VERIFIED' } });
    if (!file) throw unprocessable('FILE_REQUIRED', 'Upload the note file before submitting.');
    await db.note.update({ where: { id: note.id }, data: { status: 'PENDING', submittedAt: new Date(), rejectionReason: null } });
    await audit(db, req, { action: 'note.submitted', entityType: 'Note', entityId: note.id });
    res.json(ok({ status: 'PENDING' }));
  });

  // ---------- files ----------
  r.post('/:id/files', limiters.upload, async (req, res) => {
    const note = await loadOwnNote(ctx, req);
    if (note.status === 'ARCHIVED') throw conflict('NOTE_ARCHIVED', 'Archived notes cannot be changed.');
    const body = z.object({ fileName: z.string().trim().min(1).max(200), mimeType: z.string().max(120), sizeBytes: z.coerce.number().int().positive() }).parse(req.body);
    const kind = kindFromDeclared(body.fileName, body.mimeType);
    if (!kind) throw unprocessable('UNSUPPORTED_FILE_TYPE', 'Only PDF, DOCX and PPTX files are accepted.');
    if (body.sizeBytes > maxBytes) throw unprocessable('FILE_TOO_LARGE', `Files can be at most ${env.MAX_UPLOAD_MB} MB.`);

    // Clean up abandoned upload slots for this note.
    const stale = await db.noteFile.findMany({ where: { noteId: note.id, status: 'AWAITING_UPLOAD' } });
    if (stale.length) {
      await storage.remove(stale.map((s) => s.storageKey)).catch(() => undefined);
      await db.noteFile.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
    }
    // The storage key is generated here; the client never chooses where files go.
    const key = `notes/${note.id}/${randomUUID()}.${ALLOWED_TYPES[kind].ext}`;
    const file = await db.noteFile.create({
      data: { noteId: note.id, kind: 'ORIGINAL', status: 'AWAITING_UPLOAD', storageKey: key, originalName: body.fileName, mimeType: ALLOWED_TYPES[kind].mime },
    });
    const upload = await storage.createSignedUpload(key, ALLOWED_TYPES[kind].mime);
    res.status(201).json(ok({ fileId: file.id, upload, maxBytes }));
  });

  r.post('/:id/files/:fileId/complete', async (req, res) => {
    const note = await loadOwnNote(ctx, req);
    const file = await db.noteFile.findUnique({ where: { id: param(req, 'fileId') } });
    if (!file || file.noteId !== note.id) throw notFound('File');
    if (file.status !== 'AWAITING_UPLOAD') throw conflict('ALREADY_PROCESSED', 'This upload was already processed.');
    const bytes = await storage.download(file.storageKey);
    if (!bytes) throw conflict('UPLOAD_NOT_FOUND', 'We could not find the uploaded file. Please upload it again.');

    const kind = file.originalName.toLowerCase().split('.').pop() as FileKind;
    const result = await inspectFile(bytes, kind, maxBytes);
    const duplicate = result.ok
      ? await db.noteFile.findFirst({ where: { sha256: result.sha256, status: 'VERIFIED', kind: 'ORIGINAL', note: { authorId: { not: note.authorId } } } })
      : null;
    if (!result.ok || duplicate) {
      const reason = duplicate ? 'This exact file is already listed by another member.' : result.reason!;
      await db.noteFile.update({ where: { id: file.id }, data: { status: 'REJECTED', rejectReason: reason, sizeBytes: bytes.length, sha256: result.sha256 } });
      await storage.remove([file.storageKey]).catch(() => undefined);
      throw unprocessable('FILE_REJECTED', reason);
    }

    let previewKey: string | null = null;
    let previewPages = 0;
    if (kind === 'pdf' && result.pageCount) {
      previewPages = previewPageCount(result.pageCount);
      if (previewPages > 0) {
        previewKey = `previews/${note.id}/${randomUUID()}.pdf`;
        await storage.upload(previewKey, await buildPdfPreview(bytes, previewPages), 'application/pdf');
      }
    }

    const old = await db.noteFile.findMany({ where: { noteId: note.id, id: { not: file.id }, status: { in: ['VERIFIED', 'REJECTED'] } } });
    await db.$transaction(async (tx) => {
      await tx.noteFile.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
      await tx.noteFile.update({
        where: { id: file.id },
        data: { status: 'VERIFIED', sizeBytes: result.sizeBytes, sha256: result.sha256, pageCount: result.pageCount ?? null, verifiedAt: new Date() },
      });
      if (previewKey) {
        await tx.noteFile.create({
          data: {
            noteId: note.id,
            kind: 'PREVIEW',
            status: 'VERIFIED',
            storageKey: previewKey,
            originalName: 'preview.pdf',
            mimeType: 'application/pdf',
            pageCount: previewPages,
            verifiedAt: new Date(),
          },
        });
      }
      await tx.note.update({
        where: { id: note.id },
        data: { pageCount: result.pageCount ?? null, ...(note.status === 'APPROVED' ? { status: 'PENDING', submittedAt: new Date() } : {}) },
      });
    });
    await storage.remove(old.filter((o) => o.status === 'VERIFIED').map((o) => o.storageKey)).catch((err) => req.log.warn({ err }, 'old file cleanup failed'));
    res.json(ok({ fileId: file.id, status: 'VERIFIED', sizeBytes: result.sizeBytes, pageCount: result.pageCount ?? null, previewPages, requeuedForReview: note.status === 'APPROVED' }));
  });

  // ---------- reading ----------
  r.get('/:id/preview', async (req, res) => {
    const me = currentUser(req);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') }, include: { files: { where: { kind: 'PREVIEW', status: 'VERIFIED' }, take: 1 } } });
    if (!note || ((note.deletedAt || note.status !== 'APPROVED') && !viewerIsPrivileged(me, note))) throw notFound('Note');
    const preview = note.files[0];
    if (!preview) throw new AppError(404, 'NO_PREVIEW', 'No preview is available for this note.');
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok({ url: await storage.createSignedReadUrl(preview.storageKey, 300), pages: preview.pageCount, expiresInSeconds: 300 }));
  });

  r.get('/:id/read', async (req, res) => {
    const me = currentUser(req);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') }, include: { files: { where: { kind: 'ORIGINAL', status: 'VERIFIED' }, take: 1 } } });
    if (!note) throw notFound('Note');
    const basis = await noteAccess(db, me, note);
    if (!basis) throw new AppError(403, 'ACCESS_REQUIRED', note.accessType === 'PREMIUM' ? 'Buy this note or get a Student Pass to read it.' : 'You cannot open this note.');
    const file = note.files[0];
    if (!file) throw new AppError(404, 'NO_FILE', 'This note has no file yet.');
    if (file.mimeType !== 'application/pdf') throw new AppError(409, 'READ_NOT_SUPPORTED', 'This file type cannot be read in the browser. Download it instead.');
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok({ url: await storage.createSignedReadUrl(file.storageKey, 300), expiresInSeconds: 300, basis }));
  });

  r.post('/:id/download', async (req, res) => {
    const me = currentUser(req);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') }, include: { files: { where: { kind: 'ORIGINAL', status: 'VERIFIED' }, take: 1 } } });
    if (!note) throw notFound('Note');
    const basis = await noteAccess(db, me, note);
    if (!basis) throw new AppError(403, 'ACCESS_REQUIRED', note.accessType === 'PREMIUM' ? 'Buy this note or get a Student Pass to download it.' : 'You cannot download this note.');
    const file = note.files[0];
    if (!file) throw new AppError(404, 'NO_FILE', 'This note has no file yet.');

    await db.$transaction(async (tx) => {
      const counted = basis !== 'OWNER' && basis !== 'ADMIN' && !(await tx.download.findFirst({ where: { userId: me.id, noteId: note.id }, select: { id: true } }));
      await tx.download.create({ data: { userId: me.id, noteId: note.id, basis } });
      // Popularity counts unique downloaders, so repeat downloads cannot inflate it.
      if (counted) await tx.note.update({ where: { id: note.id }, data: { downloadCount: { increment: 1 } } });
    });
    const ext = file.originalName.split('.').pop() ?? 'pdf';
    const name = `${slugify(note.title) || 'bombanotes-note'}.${ext}`;
    res.setHeader('Cache-Control', 'no-store');
    res.json(ok({ url: await storage.createSignedReadUrl(file.storageKey, 60, name), fileName: name, expiresInSeconds: 60, basis }));
  });

  // ---------- reviews ----------
  r.get('/:id/reviews', async (req, res) => {
    const { page, pageSize } = pageQuery.parse(req.query);
    const where = { noteId: param(req, 'id') };
    const [rows, total] = await Promise.all([
      db.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { user: { select: { profile: { select: { fullName: true } } } } } }),
      db.review.count({ where }),
    ]);
    res.json(
      ok(
        rows.map((rv) => ({ id: rv.id, rating: rv.rating, comment: rv.comment, createdAt: rv.createdAt, updatedAt: rv.updatedAt, author: rv.user.profile?.fullName ?? 'BombaNotes member', verified: true })),
        pageMeta(page, pageSize, total),
      ),
    );
  });

  const recomputeRating = async (tx: Prisma.TransactionClient, noteId: string) => {
    const agg = await tx.review.aggregate({ where: { noteId }, _avg: { rating: true }, _count: { _all: true } });
    await tx.note.update({ where: { id: noteId }, data: { ratingAvg: agg._avg.rating ?? 0, ratingCount: agg._count._all } });
  };

  r.put('/:id/reviews', async (req, res) => {
    const me = currentUser(req);
    const body = z.object({ rating: z.coerce.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional().nullable() }).parse(req.body);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') } });
    if (!note || note.deletedAt || note.status !== 'APPROVED') throw notFound('Note');
    if (note.authorId === me.id) throw forbidden('You cannot review your own note.');
    // Verified reviews: only people who downloaded or bought the note.
    const [downloaded, purchased] = await Promise.all([
      db.download.findFirst({ where: { userId: me.id, noteId: note.id }, select: { id: true } }),
      db.purchase.findUnique({ where: { userId_noteId: { userId: me.id, noteId: note.id } } }),
    ]);
    if (!downloaded && !purchased) throw new AppError(403, 'REVIEW_NOT_ALLOWED', 'Download or buy this note before reviewing it.');
    const review = await db.$transaction(async (tx) => {
      const rv = await tx.review.upsert({
        where: { userId_noteId: { userId: me.id, noteId: note.id } },
        create: { userId: me.id, noteId: note.id, rating: body.rating, comment: body.comment || null },
        update: { rating: body.rating, comment: body.comment || null },
      });
      await recomputeRating(tx, note.id);
      return rv;
    });
    res.json(ok({ id: review.id, rating: review.rating, comment: review.comment }));
  });

  r.delete('/:id/reviews', async (req, res) => {
    const me = currentUser(req);
    const noteId = param(req, 'id');
    await db.$transaction(async (tx) => {
      const deleted = await tx.review.deleteMany({ where: { userId: me.id, noteId } });
      if (deleted.count === 0) throw notFound('Review');
      await recomputeRating(tx, noteId);
    });
    res.json(ok({ deleted: true }));
  });

  // ---------- reports ----------
  r.post('/:id/reports', async (req, res) => {
    const me = currentUser(req);
    const body = z.object({ reason: z.enum(['COPYRIGHT', 'PLAGIARISM', 'INAPPROPRIATE', 'INACCURATE', 'SPAM', 'OTHER']), details: z.string().trim().max(1000).optional() }).parse(req.body);
    const note = await db.note.findUnique({ where: { id: param(req, 'id') } });
    if (!note || note.deletedAt || note.status !== 'APPROVED') throw notFound('Note');
    if (await db.report.findFirst({ where: { reporterId: me.id, noteId: note.id, status: 'OPEN' } })) throw conflict('ALREADY_REPORTED', 'You already reported this note. Our team will review it.');
    const report = await db.report.create({ data: { reporterId: me.id, noteId: note.id, reason: body.reason, details: body.details } });
    res.status(201).json(ok({ id: report.id, status: report.status }));
  });

  return r;
}

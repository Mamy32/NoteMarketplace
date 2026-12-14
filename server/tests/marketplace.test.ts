import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approve, createNoteWithFile, createTestContext, registerUser, resetDb, type TestCtx } from './helpers.js';

let ctx: TestCtx;
let student: Awaited<ReturnType<typeof registerUser>>;
const ids: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext();
  await resetDb(ctx.db);
  const c = await registerUser(ctx, { role: 'CONTRIBUTOR' });
  ids.sql = await createNoteWithFile(ctx, c.client, { title: 'SQL Joins and Normalization Cheatsheet', courseCode: 'COMP6799', tags: ['sql', 'joins'] });
  ids.calc = await createNoteWithFile(ctx, c.client, { title: 'Calculus Limits and Derivatives Summary', courseCode: 'MATH6031', accessType: 'PREMIUM', price: 20000, tags: ['limits'] });
  ids.dsa = await createNoteWithFile(ctx, c.client, { title: 'Binary Search Trees Exam Revision', courseCode: 'COMP6048', tags: ['bst', 'trees'] });
  for (const id of Object.values(ids)) await approve(ctx, id, c.client);
  ids.draft = await createNoteWithFile(ctx, c.client, { title: 'Unpublished SQL draft notes here', courseCode: 'COMP6799' });
  student = await registerUser(ctx);
});
afterAll(async () => ctx.db.$disconnect());

const titles = (body: { data: { title: string }[] }) => body.data.map((n) => n.title);

describe('marketplace search and filters', () => {
  it('lists only approved notes, with pagination metadata', async () => {
    const res = await student.client.get('/api/notes?pageSize=2&page=1');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    const page2 = await student.client.get('/api/notes?pageSize=2&page=2');
    expect(page2.body.data).toHaveLength(1);
    expect(titles(res.body).concat(titles(page2.body))).not.toContain('Unpublished SQL draft notes here');
  });

  it('searches by title words, tags and course code', async () => {
    expect(titles((await student.client.get('/api/notes?q=normalization')).body)).toEqual(['SQL Joins and Normalization Cheatsheet']);
    expect(titles((await student.client.get('/api/notes?q=COMP6048')).body)).toEqual(['Binary Search Trees Exam Revision']);
    expect(titles((await student.client.get('/api/notes?q=bst')).body)).toEqual(['Binary Search Trees Exam Revision']);
    expect((await student.client.get('/api/notes?q=quantum%20physics')).body.data).toEqual([]);
  });

  it('treats search input as data (no SQL injection)', async () => {
    const res = await student.client.get(`/api/notes?q=${encodeURIComponent("'; DROP TABLE \"Note\"; --")}`);
    expect(res.status).toBe(200);
    expect(await ctx.db.note.count()).toBe(4);
  });

  it('filters by category, course, access and semester', async () => {
    expect(titles((await student.client.get('/api/notes?category=mathematics')).body)).toEqual(['Calculus Limits and Derivatives Summary']);
    expect(titles((await student.client.get('/api/notes?access=premium')).body)).toEqual(['Calculus Limits and Derivatives Summary']);
    expect((await student.client.get('/api/notes?access=free')).body.data).toHaveLength(2);
    const course = await ctx.db.course.findFirstOrThrow({ where: { code: 'COMP6048' } });
    expect(titles((await student.client.get(`/api/notes?courseId=${course.id}`)).body)).toEqual(['Binary Search Trees Exam Revision']);
    expect((await student.client.get('/api/notes?semester=7')).body.data).toEqual([]);
  });

  it('sorts by real popularity (unique downloaders)', async () => {
    const other = await registerUser(ctx);
    await student.client.post(`/api/notes/${ids.dsa}/download`);
    await student.client.post(`/api/notes/${ids.dsa}/download`); // repeat download does not inflate
    await other.client.post(`/api/notes/${ids.dsa}/download`);
    await other.client.post(`/api/notes/${ids.sql}/download`);
    const res = await student.client.get('/api/notes?sort=popular');
    expect(res.body.data[0].id).toBe(ids.dsa);
    expect(res.body.data[0].downloadCount).toBe(2);
    expect(await ctx.db.download.count({ where: { noteId: ids.dsa } })).toBe(3);
  });

  it('returns note details with viewer-specific access info and records the view', async () => {
    const res = await student.client.get(`/api/notes/${ids.calc}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ title: 'Calculus Limits and Derivatives Summary', accessType: 'PREMIUM', price: 20000, fileType: 'PDF' });
    expect(res.body.data.viewer).toMatchObject({ access: null, isAuthor: false, purchased: false });
    expect(res.body.data.preview.available).toBe(true);
    const preview = await student.client.get(`/api/notes/${ids.calc}/preview`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.url).toContain('/api/dev-storage/read');
    const history = await student.client.get('/api/users/me/history');
    expect(history.body.data.map((h: { note: { id: string } }) => h.note.id)).toContain(ids.calc);
  });

  it('adds, lists and removes favorites idempotently', async () => {
    expect((await student.client.post(`/api/favorites/${ids.sql}`)).status).toBe(201);
    expect((await student.client.post(`/api/favorites/${ids.sql}`)).status).toBe(201);
    const list = await student.client.get('/api/favorites');
    expect(list.body.data).toHaveLength(1);
    expect((await student.client.get(`/api/notes/${ids.sql}`)).body.data.viewer.isFavorite).toBe(true);
    await student.client.delete(`/api/favorites/${ids.sql}`);
    expect((await student.client.get('/api/favorites')).body.data).toHaveLength(0);
    expect((await student.client.post(`/api/favorites/${ids.draft}`)).status).toBe(404);
  });

  it('allows verified reviews only after a download, and keeps the rating average real', async () => {
    const fresh = await registerUser(ctx);
    expect((await fresh.client.put(`/api/notes/${ids.sql}/reviews`, { rating: 5 })).status).toBe(403);
    await fresh.client.post(`/api/notes/${ids.sql}/download`);
    expect((await fresh.client.put(`/api/notes/${ids.sql}/reviews`, { rating: 4, comment: 'Clear joins section.' })).status).toBe(200);
    const note = await ctx.db.note.findUniqueOrThrow({ where: { id: ids.sql } });
    expect(note).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
  });

  it('serves catalog data with live counts', async () => {
    const cats = await student.client.get('/api/categories');
    const cs = cats.body.data.find((c: { slug: string }) => c.slug === 'computer-science');
    expect(cs.subjects.find((s: { slug: string }) => s.slug === 'database-systems').noteCount).toBe(1);
    const course = await ctx.db.course.findFirstOrThrow({ where: { code: 'COMP6799' } });
    expect((await student.client.get(`/api/courses/${course.id}`)).body.data.noteCount).toBe(1);
    expect((await student.client.get(`/api/courses/${course.id}/subjects`)).body.data[0].slug).toBe('database-systems');
  });
});

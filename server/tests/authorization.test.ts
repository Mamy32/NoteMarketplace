import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { approve, createNoteWithFile, createTestContext, registerUser, resetDb, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestContext();
  await resetDb(ctx.db);
});
afterAll(async () => ctx.db.$disconnect());

describe('role-based authorization (enforced on the server)', () => {
  it('students cannot reach admin routes', async () => {
    const s = await registerUser(ctx);
    for (const url of ['/api/admin/users', '/api/admin/notes/pending', '/api/admin/reports', '/api/dashboard/admin', '/api/admin/settings']) {
      const res = await s.client.get(url);
      expect(res.status, url).toBe(403);
    }
    expect((await s.client.patch(`/api/admin/users/${s.id}`, { role: 'ADMIN' })).status).toBe(403);
  });

  it('students cannot create notes until they become contributors', async () => {
    const s = await registerUser(ctx);
    const course = await ctx.db.course.findFirstOrThrow({ include: { subjects: true } });
    const body = { title: 'Some useful notes title', description: 'x'.repeat(50), courseId: course.id, subjectId: course.subjects[0]!.subjectId, semester: 1, academicYear: '2025/2026', language: 'en', accessType: 'FREE' };
    expect((await s.client.post('/api/notes', body)).status).toBe(403);
    expect((await s.client.post('/api/users/me/become-contributor', { acceptTerms: true })).body.data.role).toBe('CONTRIBUTOR');
    expect((await s.client.post('/api/notes', body)).status).toBe(201);
  });

  it('contributors cannot approve notes', async () => {
    const c = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const noteId = await createNoteWithFile(ctx, c.client);
    await c.client.post(`/api/notes/${noteId}/submit`, { confirmRights: true });
    const res = await c.client.post(`/api/admin/notes/${noteId}/approve`);
    expect(res.status).toBe(403);
    expect((await ctx.db.note.findUniqueOrThrow({ where: { id: noteId } })).status).toBe('PENDING');
  });

  it("users cannot edit, delete or upload to another user's notes", async () => {
    const owner = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const intruder = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const noteId = await createNoteWithFile(ctx, owner.client);
    expect((await intruder.client.patch(`/api/notes/${noteId}`, { title: 'Hijacked title here' })).status).toBe(403);
    expect((await intruder.client.delete(`/api/notes/${noteId}`)).status).toBe(403);
    expect((await intruder.client.post(`/api/notes/${noteId}/files`, { fileName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 100 })).status).toBe(403);
    expect((await intruder.client.post(`/api/notes/${noteId}/submit`, { confirmRights: true })).status).toBe(403);
  });

  it('users cannot download premium files without a purchase or Student Pass', async () => {
    const owner = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const noteId = await createNoteWithFile(ctx, owner.client, { accessType: 'PREMIUM', price: 15000 });
    await approve(ctx, noteId, owner.client);
    const buyer = await registerUser(ctx);
    const dl = await buyer.client.post(`/api/notes/${noteId}/download`);
    expect(dl.status).toBe(403);
    expect(dl.body.error.code).toBe('ACCESS_REQUIRED');
    expect((await buyer.client.get(`/api/notes/${noteId}/read`)).status).toBe(403);
    // Owner always can.
    expect((await owner.client.post(`/api/notes/${noteId}/download`)).status).toBe(200);
  });

  it('pending and draft notes are invisible to other users', async () => {
    const owner = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const noteId = await createNoteWithFile(ctx, owner.client);
    const other = await registerUser(ctx);
    expect((await other.client.get(`/api/notes/${noteId}`)).status).toBe(404);
    expect((await owner.client.get(`/api/notes/${noteId}`)).status).toBe(200);
  });

  it('users cannot read other users’ private records', async () => {
    const a = await registerUser(ctx);
    const b = await registerUser(ctx);
    const sessions = await ctx.db.session.findMany({ where: { userId: b.id } });
    expect((await a.client.delete(`/api/auth/sessions/${sessions[0]!.id}`)).status).toBe(404);
    expect((await b.client.get('/api/auth/me')).status).toBe(200);
    const pay = await ctx.db.payment.create({ data: { userId: b.id, purpose: 'SUBSCRIPTION', merchantOrderId: `T${Date.now()}`, amount: 25000 } });
    expect((await a.client.get(`/api/payments/order/${pay.merchantOrderId}`)).status).toBe(404);
  });

  it('profile updates cannot change role or email', async () => {
    const s = await registerUser(ctx);
    const res = await s.client.patch('/api/users/me', { role: 'ADMIN' });
    expect(res.status).toBe(400);
    expect((await ctx.db.user.findUniqueOrThrow({ where: { id: s.id } })).role).toBe('STUDENT');
  });

  it('admins can approve and the action is audit-logged', async () => {
    const owner = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const noteId = await createNoteWithFile(ctx, owner.client);
    await approve(ctx, noteId, owner.client);
    const log = await ctx.db.auditLog.findFirst({ where: { action: 'admin.note_approved', entityId: noteId } });
    expect(log).not.toBeNull();
    const n = await ctx.db.notification.findFirst({ where: { userId: owner.id, type: 'NOTE_APPROVED' } });
    expect(n).not.toBeNull();
  });
});

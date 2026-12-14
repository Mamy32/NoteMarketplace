import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importResources, permitsCommercialRedistribution } from '../scripts/import-resources.js';
import { approve, createNoteWithFile, createTestContext, registerUser, resetDb, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => {
  ctx = await createTestContext();
  await resetDb(ctx.db);
});
afterAll(async () => ctx.db.$disconnect());

describe('open resource importer', () => {
  it('publishes only resources whose URL answers, with license and attribution', async () => {
    const data = JSON.parse(await readFile(path.resolve(import.meta.dirname, '../data/resources.json'), 'utf8'));
    const broken = data.resources[0].url;
    const fakeFetch: typeof fetch = async (url) => new Response('', { status: String(url) === broken ? 404 : 200 });
    const summary = await importResources(ctx.db, data, { verify: true, dryRun: false, fetchImpl: fakeFetch, log: () => {} });
    expect(summary).toEqual({ verified: data.resources.length - 1, broken: 1, unverified: 0, skipped: 0 });

    const student = await registerUser(ctx);
    const list = await student.client.get('/api/resources?pageSize=50');
    expect(list.body.meta.total).toBe(data.resources.length - 1);
    expect(list.body.data.map((r: { url: string }) => r.url)).not.toContain(broken);
    const python = list.body.data.find((r: { title: string }) => r.title === 'Introduction to Python Programming');
    expect(python).toMatchObject({ licenseName: 'CC BY 4.0', redistributionAllowed: true, linkOnly: true });
    expect(python.attribution).toContain('OpenStax');
    const calculus = list.body.data.find((r: { title: string }) => r.title === 'Calculus Volume 1');
    expect(calculus.redistributionAllowed).toBe(false); // CC BY-NC-SA: link only for a commercial platform
    const bySubject = await student.client.get('/api/resources?subject=calculus');
    expect(bySubject.body.data.every((r: { subject: { slug: string } }) => r.subject.slug === 'calculus')).toBe(true);
  });

  it('never imports when verification is skipped (stored hidden as UNVERIFIED)', async () => {
    const data = { sources: [{ slug: 'x', name: 'X', institution: 'X', homepageUrl: 'https://example.org', licenseName: 'CC BY 4.0', licenseUrl: null }],
      resources: [{ source: 'x', subject: 'calculus', courseCode: null, type: 'TEXTBOOK' as const, title: 'Unchecked book', authors: 'Someone', description: 'An unchecked resource for testing only.', url: 'https://example.org/unchecked', license: 'CC BY 4.0', licenseUrl: null }] };
    await importResources(ctx.db, data, { verify: false, dryRun: false, log: () => {} });
    expect((await ctx.db.resource.findUniqueOrThrow({ where: { url: 'https://example.org/unchecked' } })).status).toBe('UNVERIFIED');
  });

  it('classifies licenses conservatively', () => {
    expect(permitsCommercialRedistribution('CC BY 4.0')).toBe(true);
    expect(permitsCommercialRedistribution('CC BY-NC-SA 4.0')).toBe(false);
    expect(permitsCommercialRedistribution('CC BY-NC-SA')).toBe(false);
    expect(permitsCommercialRedistribution('All rights reserved')).toBe(false);
  });
});

describe('moderation, reports and dashboards', () => {
  it('admin can reject with a reason; the author can fix and resubmit', async () => {
    const author = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const noteId = await createNoteWithFile(ctx, author.client, { title: 'Discrete maths proofs collection' , courseCode: 'MATH6025' });
    await author.client.post(`/api/notes/${noteId}/submit`, { confirmRights: true });
    expect((await admin.client.get('/api/admin/notes/pending')).body.data.map((n: { id: string }) => n.id)).toContain(noteId);
    expect((await admin.client.post(`/api/admin/notes/${noteId}/reject`, { reason: 'x' })).status).toBe(400);
    expect((await admin.client.post(`/api/admin/notes/${noteId}/reject`, { reason: 'Please add the missing proof for chapter 3.' })).status).toBe(200);
    const mine = await author.client.get(`/api/notes/${noteId}`);
    expect(mine.body.data).toMatchObject({ status: 'REJECTED', rejectionReason: 'Please add the missing proof for chapter 3.' });
    expect((await author.client.post(`/api/notes/${noteId}/submit`, { confirmRights: true })).body.data.status).toBe('PENDING');
  });

  it('reports flow to the admin queue and can take a note down', async () => {
    const author = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const noteId = await createNoteWithFile(ctx, author.client, { title: 'Linear algebra copied slides', courseCode: 'MATH6030' });
    await approve(ctx, noteId, author.client);
    const reporter = await registerUser(ctx);
    expect((await reporter.client.post(`/api/notes/${noteId}/reports`, { reason: 'COPYRIGHT', details: 'These are the lecturer slides.' })).status).toBe(201);
    expect((await reporter.client.post(`/api/notes/${noteId}/reports`, { reason: 'COPYRIGHT' })).status).toBe(409);
    const reports = await admin.client.get('/api/admin/reports');
    const report = reports.body.data.find((r: { noteId: string }) => r.noteId === noteId);
    expect((await admin.client.post(`/api/admin/reports/${report.id}/resolve`, { action: 'RESOLVE_AND_ARCHIVE', resolution: 'Confirmed copyrighted lecturer material.' })).status).toBe(200);
    expect((await reporter.client.get(`/api/notes/${noteId}`)).status).toBe(404);
  });

  it('admin dashboard numbers are database counts', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    const d = (await admin.client.get('/api/dashboard/admin')).body.data;
    expect(d.users).toBe(await ctx.db.user.count({ where: { deletedAt: null } }));
    expect(d.publishedNotes).toBe(await ctx.db.note.count({ where: { status: 'APPROVED', deletedAt: null } }));
    expect(d.pendingModeration).toBe(await ctx.db.note.count({ where: { status: 'PENDING', deletedAt: null } }));
    expect(d.revenue).toBe(0);
    expect(d.recentActivity.length).toBeGreaterThan(0);
  });

  it('student dashboard recommends notes from enrolled courses', async () => {
    const author = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    const noteId = await createNoteWithFile(ctx, author.client, { title: 'Computer networks subnetting drills', courseCode: 'CPEN6247' });
    await approve(ctx, noteId, author.client);
    const s = await registerUser(ctx);
    const course = await ctx.db.course.findFirstOrThrow({ where: { code: 'CPEN6247' } });
    expect((await s.client.get('/api/dashboard/student')).body.data.recommendedNotes).toEqual([]);
    await s.client.put('/api/users/me/enrollments', { courseIds: [course.id] });
    const d = (await s.client.get('/api/dashboard/student')).body.data;
    expect(d.recommendedNotes.map((n: { id: string }) => n.id)).toContain(noteId);
    expect(d.enrollments[0].code).toBe('CPEN6247');
  });

  it('admin settings changes are validated and audit-logged', async () => {
    const admin = await registerUser(ctx, { role: 'ADMIN' });
    expect((await admin.client.patch('/api/admin/settings', { commissionRate: 2 })).status).toBe(400);
    const ok = await admin.client.patch('/api/admin/settings', { subscriptionPrice: 30000 });
    expect(ok.body.data.subscriptionPrice).toBe(30000);
    expect(await ctx.db.auditLog.count({ where: { action: 'admin.settings_updated' } })).toBe(1);
    await admin.client.patch('/api/admin/settings', { subscriptionPrice: 25000 });
  });

  it('deleting an account keeps financial history', async () => {
    const u = await registerUser(ctx);
    const pay = await ctx.db.payment.create({ data: { userId: u.id, purpose: 'SUBSCRIPTION', merchantOrderId: `KEEP${Date.now()}`, amount: 25000, status: 'PAID' } });
    expect((await u.client.delete('/api/users/me', { password: u.password })).status).toBe(200);
    expect(await ctx.db.payment.findUnique({ where: { id: pay.id } })).not.toBeNull();
    const row = await ctx.db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.deletedAt).not.toBeNull();
    expect(row.email).not.toBe(u.email);
  });
});

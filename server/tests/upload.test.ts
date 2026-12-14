import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOCX_MIME, PDF_MIME, createTestContext, makePdf, makeZip, registerUser, resetDb, uploadFile, type TestCtx } from './helpers.js';

let ctx: TestCtx;
let author: Awaited<ReturnType<typeof registerUser>>;

beforeAll(async () => {
  ctx = await createTestContext();
  await resetDb(ctx.db);
  author = await registerUser(ctx, { role: 'CONTRIBUTOR' });
});
afterAll(async () => ctx.db.$disconnect());

async function newNote(title = 'Upload test notes for networks') {
  const course = await ctx.db.course.findFirstOrThrow({ where: { code: 'CPEN6247' }, include: { subjects: true } });
  const res = await author.client.post('/api/notes', {
    title,
    description: 'Subnetting, routing tables and TCP congestion control with diagrams and exercises.',
    courseId: course.id,
    subjectId: course.subjects[0]!.subjectId,
    semester: 3,
    academicYear: '2025/2026',
    language: 'id',
    accessType: 'PREMIUM',
    price: 15000,
  });
  expect(res.status).toBe(201);
  return res.body.data.id as string;
}

describe('note file uploads', () => {
  it('accepts a valid PDF, counts pages, builds a watermarked preview and stores only metadata in Postgres', async () => {
    const id = await newNote();
    const done = await uploadFile(author.client, id, await makePdf(10), 'networks.pdf', PDF_MIME);
    expect(done.body.data).toMatchObject({ status: 'VERIFIED', pageCount: 10, previewPages: 2 });
    const files = await ctx.db.noteFile.findMany({ where: { noteId: id }, orderBy: { kind: 'asc' } });
    expect(files.map((f) => [f.kind, f.status])).toEqual([
      ['ORIGINAL', 'VERIFIED'],
      ['PREVIEW', 'VERIFIED'],
    ]);
    expect(files[0]!.storageKey).toMatch(new RegExp(`^notes/${id}/[0-9a-f-]+\\.pdf$`));
    expect(files[0]!.sha256).toHaveLength(64);
    expect((await ctx.db.note.findUniqueOrThrow({ where: { id } })).pageCount).toBe(10);
  });

  it('accepts a valid DOCX and rejects one containing macros', async () => {
    const id = await newNote('Upload test notes in Word format');
    const docx = makeZip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>' });
    expect((await uploadFile(author.client, id, docx, 'notes.docx', DOCX_MIME)).body.data.status).toBe('VERIFIED');
    const macro = makeZip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>', 'word/vbaProject.bin': 'x' });
    const res = await uploadFile(author.client, id, macro, 'notes.docx', DOCX_MIME, 0);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/macros/);
  });

  it('rejects file types outside PDF/DOCX/PPTX before any upload slot is created', async () => {
    const id = await newNote('Upload test with wrong types');
    for (const [fileName, mimeType] of [
      ['virus.exe', 'application/x-msdownload'],
      ['notes.pdf', 'text/plain'],
      ['notes.txt', 'application/pdf'],
    ]) {
      const res = await author.client.post(`/api/notes/${id}/files`, { fileName, mimeType, sizeBytes: 1000 });
      expect(res.status, fileName).toBe(422);
      expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    }
  });

  it('verifies the real content (MIME sniffing): a text file renamed to .pdf is rejected and deleted', async () => {
    const id = await newNote('Upload test with spoofed content');
    const res = await uploadFile(author.client, id, Buffer.from('this is not really a pdf file at all'), 'fake.pdf', PDF_MIME, 0);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('FILE_REJECTED');
    const f = await ctx.db.noteFile.findFirstOrThrow({ where: { noteId: id } });
    expect(f.status).toBe('REJECTED');
  });

  it('rejects oversized files (declared size and actual bytes)', async () => {
    const id = await newNote('Upload test with oversized file');
    const declared = await author.client.post(`/api/notes/${id}/files`, { fileName: 'big.pdf', mimeType: PDF_MIME, sizeBytes: 5 * 1024 * 1024 });
    expect(declared.status).toBe(422);
    expect(declared.body.error.code).toBe('FILE_TOO_LARGE');
    // Lie about the size, then upload more than the 1 MB test limit.
    const slot = await author.client.post(`/api/notes/${id}/files`, { fileName: 'big.pdf', mimeType: PDF_MIME, sizeBytes: 1000 });
    const pdf = await makePdf(1);
    const big = Buffer.concat([pdf, Buffer.alloc(1024 * 1024 + 10, 32)]);
    await author.client.agent.put(slot.body.data.upload.url).set('Content-Type', 'application/octet-stream').send(big);
    const done = await author.client.post(`/api/notes/${id}/files/${slot.body.data.fileId}/complete`);
    expect(done.status).toBe(422);
    expect(done.body.error.message).toMatch(/1 MB/);
  });

  it('refuses uploads from users who are not the author, and from students', async () => {
    const id = await newNote('Upload test for ownership rules');
    const other = await registerUser(ctx, { role: 'CONTRIBUTOR' });
    expect((await other.client.post(`/api/notes/${id}/files`, { fileName: 'a.pdf', mimeType: PDF_MIME, sizeBytes: 10 })).status).toBe(403);
    const student = await registerUser(ctx);
    expect((await student.client.post(`/api/notes/${id}/files`, { fileName: 'a.pdf', mimeType: PDF_MIME, sizeBytes: 10 })).status).toBe(403);
  });

  it('signed storage URLs cannot be tampered with to write elsewhere', async () => {
    const id = await newNote('Upload test for signed URLs');
    const slot = await author.client.post(`/api/notes/${id}/files`, { fileName: 'a.pdf', mimeType: PDF_MIME, sizeBytes: 10 });
    const tampered = slot.body.data.upload.url.replace(/key=[^&]+/, 'key=notes%2Fother%2Fevil.pdf');
    expect((await author.client.agent.put(tampered).send(Buffer.from('%PDF-1.4'))).status).toBe(403);
  });

  it('cannot submit for review without a verified file, and requires the rights confirmation', async () => {
    const id = await newNote('Upload test without any file');
    expect((await author.client.post(`/api/notes/${id}/submit`, { confirmRights: true })).body.error.code).toBe('FILE_REQUIRED');
    await uploadFile(author.client, id, await makePdf(3), 'n.pdf', PDF_MIME);
    expect((await author.client.post(`/api/notes/${id}/submit`, {})).status).toBe(400);
    expect((await author.client.post(`/api/notes/${id}/submit`, { confirmRights: true })).body.data.status).toBe('PENDING');
  });
});

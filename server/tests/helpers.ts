import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import supertest from 'supertest';
import type { Express } from 'express';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { createPrisma, type Db } from '../src/lib/prisma.js';
import { MemoryEmailSender } from '../src/services/email/index.js';
import { LocalDiskStorage } from '../src/services/storage/local.js';
import { DuitkuGateway } from '../src/services/payments/duitku.js';
import { seedReferenceData } from '../prisma/seed.js';

export const MERCHANT = 'DTEST1';
export const API_KEY = 'test-duitku-api-key';
const md5 = (s: string) => createHash('md5').update(s).digest('hex');

/** Fake Duitku HTTP API. It checks request signatures exactly like the real one would. */
export class FakeDuitku {
  status = new Map<string, { statusCode: string; amount?: number }>();
  inquiries: Record<string, unknown>[] = [];
  fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}'));
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('/paymentmethod/getpaymentmethod')) {
      const expected = createHash('sha256').update(`${body.merchantcode}${body.amount}${body.datetime}${API_KEY}`).digest('hex');
      if (expected !== body.signature) return json({ responseCode: '01', responseMessage: 'bad signature' }, 401);
      return json({ responseCode: '00', responseMessage: 'SUCCESS', paymentFee: [{ paymentMethod: 'SP', paymentName: 'ShopeePay QRIS', paymentImage: '', totalFee: '0' }] });
    }
    if (url.endsWith('/v2/inquiry')) {
      if (md5(`${body.merchantCode}${body.merchantOrderId}${body.paymentAmount}${API_KEY}`) !== body.signature) return json({ statusCode: '01', statusMessage: 'Wrong signature' }, 401);
      this.inquiries.push(body);
      return json({ merchantCode: body.merchantCode, reference: `DREF-${body.merchantOrderId}`, paymentUrl: `https://sandbox.duitku.com/pay/${body.merchantOrderId}`, statusCode: '00', statusMessage: 'SUCCESS' });
    }
    if (url.endsWith('/transactionStatus')) {
      if (md5(`${body.merchantCode}${body.merchantOrderId}${API_KEY}`) !== body.signature) return json({ statusCode: '01', statusMessage: 'Wrong signature' }, 401);
      const inq = this.inquiries.find((i) => i.merchantOrderId === body.merchantOrderId);
      const s = this.status.get(body.merchantOrderId) ?? { statusCode: '00' };
      return json({ merchantOrderId: body.merchantOrderId, reference: `DREF-${body.merchantOrderId}`, amount: String(s.amount ?? inq?.paymentAmount ?? 0), statusCode: s.statusCode, statusMessage: 'x' });
    }
    return json({ error: 'unknown' }, 404);
  };
  /** Builds a callback body exactly as Duitku would send it. */
  callback(merchantOrderId: string, amount: number, resultCode = '00', opts: { signatureKey?: string; merchantCode?: string } = {}) {
    const merchantCode = opts.merchantCode ?? MERCHANT;
    return {
      merchantCode,
      amount: String(amount),
      merchantOrderId,
      productDetail: 'BombaNotes',
      additionalParam: '',
      paymentCode: 'SP',
      resultCode,
      merchantUserId: '',
      reference: `DREF-${merchantOrderId}`,
      signature: md5(`${merchantCode}${amount}${merchantOrderId}${opts.signatureKey ?? API_KEY}`),
    };
  }
}

export interface TestCtx {
  app: Express;
  db: Db;
  email: MemoryEmailSender;
  duitku: FakeDuitku;
}

export async function createTestContext(opts: { payments?: boolean; rateLimit?: boolean; env?: Record<string, string> } = {}): Promise<TestCtx> {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5432/bombanotes_test',
    SESSION_SECRET: 'test-session-secret-that-is-long-enough-123',
    COOKIE_SECURE: 'false',
    EMAIL_PROVIDER: 'memory',
    STORAGE_DRIVER: 'local',
    MAX_UPLOAD_MB: '1',
    APP_URL: 'http://localhost:5173',
    API_PUBLIC_URL: 'http://localhost:4000',
    CORS_ORIGINS: 'http://localhost:5173',
    DUITKU_MERCHANT_CODE: MERCHANT,
    DUITKU_API_KEY: API_KEY,
    ...opts.env,
  });
  const db = createPrisma(env.DATABASE_URL, 5);
  const email = new MemoryEmailSender();
  const duitku = new FakeDuitku();
  const storage = new LocalDiskStorage(mkdtempSync(path.join(tmpdir(), 'bn-storage-')), '', env.SESSION_SECRET);
  const payments = opts.payments === false ? null : new DuitkuGateway(MERCHANT, API_KEY, 'sandbox', duitku.fetch);
  const app = createApp({ env, db, log: createLogger(env), email, storage, payments, rateLimit: opts.rateLimit ?? false });
  return { app, db, email, duitku };
}

export async function resetDb(db: Db) {
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  return seedReferenceData(db);
}

/** A browser-like client: keeps cookies and sends the CSRF header on unsafe requests. */
export class Client {
  agent: ReturnType<typeof supertest.agent>;
  csrf = '';
  constructor(app: Express) {
    this.agent = supertest.agent(app);
  }
  async init() {
    const r = await this.agent.get('/api/auth/csrf');
    this.csrf = r.body.data.csrfToken;
    return this;
  }
  get(url: string) {
    return this.agent.get(url);
  }
  post(url: string, body?: object) {
    return this.agent.post(url).set('X-CSRF-Token', this.csrf).send(body ?? {});
  }
  put(url: string, body?: object) {
    return this.agent.put(url).set('X-CSRF-Token', this.csrf).send(body ?? {});
  }
  patch(url: string, body?: object) {
    return this.agent.patch(url).set('X-CSRF-Token', this.csrf).send(body ?? {});
  }
  delete(url: string, body?: object) {
    return this.agent.delete(url).set('X-CSRF-Token', this.csrf).send(body ?? {});
  }
}

let counter = 0;
export const uniqueEmail = (prefix = 'user') => `${prefix}${Date.now()}${counter++}@bombanotes.test`;

export async function registerUser(ctx: TestCtx, opts: { role?: 'STUDENT' | 'CONTRIBUTOR' | 'ADMIN'; verified?: boolean; email?: string; password?: string } = {}) {
  const client = await new Client(ctx.app).init();
  const uni = await ctx.db.university.findFirstOrThrow();
  const faculty = await ctx.db.faculty.findFirstOrThrow({ where: { universityId: uni.id } });
  const email = opts.email ?? uniqueEmail();
  const password = opts.password ?? 'CorrectHorse42';
  const res = await client.post('/api/auth/register', {
    fullName: 'Test Person',
    email,
    universityId: uni.id,
    facultyId: faculty.id,
    major: 'Computer Science',
    password,
    confirmPassword: password,
  });
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  const id = res.body.data.id as string;
  if (opts.verified !== false) await ctx.db.user.update({ where: { id }, data: { emailVerifiedAt: new Date() } });
  if (opts.role && opts.role !== 'STUDENT') await ctx.db.user.update({ where: { id }, data: { role: opts.role } });
  return { client, id, email, password };
}

export async function makePdf(pages = 5, text = `BombaNotes test document ${Math.random().toString(36).slice(2)}`) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) doc.addPage([400, 500]).drawText(`${text} - page ${i + 1}`, { x: 40, y: 450, size: 14, font });
  return Buffer.from(await doc.save());
}

/** Minimal ZIP (stored entries) for DOCX/PPTX fixtures. */
export function makeZip(files: Record<string, string>) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

export const PDF_MIME = 'application/pdf';
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Creates a note through the API and uploads + verifies a file. Returns the note id. */
export async function createNoteWithFile(ctx: TestCtx, client: Client, opts: { title?: string; accessType?: 'FREE' | 'PREMIUM'; price?: number; courseCode?: string; file?: Buffer; tags?: string[] } = {}) {
  const course = await ctx.db.course.findFirstOrThrow({ where: { code: opts.courseCode ?? 'COMP6799' }, include: { subjects: true } });
  const res = await client.post('/api/notes', {
    title: opts.title ?? 'Database Technology SQL and Normalization Guide',
    description: `Study notes covering: ${opts.title ?? 'Database Technology SQL and Normalization Guide'}. Includes worked examples and practice questions.`,
    courseId: course.id,
    subjectId: course.subjects[0]!.subjectId,
    semester: 3,
    academicYear: '2025/2026',
    language: 'en',
    tags: opts.tags ?? ['sql', 'normalization'],
    accessType: opts.accessType ?? 'FREE',
    price: opts.price ?? 0,
  });
  if (res.status !== 201) throw new Error(`create note failed ${res.status} ${JSON.stringify(res.body)}`);
  const noteId = res.body.data.id as string;
  await uploadFile(client, noteId, opts.file ?? (await makePdf(6)), 'notes.pdf', PDF_MIME);
  return noteId;
}

export async function uploadFile(client: Client, noteId: string, bytes: Buffer, fileName: string, mimeType: string, expectComplete = 200) {
  const slot = await client.post(`/api/notes/${noteId}/files`, { fileName, mimeType, sizeBytes: bytes.length });
  if (slot.status !== 201) return slot;
  const put = await client.agent.put(slot.body.data.upload.url).set('Content-Type', 'application/octet-stream').send(bytes);
  if (put.status !== 200) throw new Error(`upload PUT failed ${put.status}`);
  const done = await client.post(`/api/notes/${noteId}/files/${slot.body.data.fileId}/complete`);
  if (expectComplete && done.status !== expectComplete) throw new Error(`complete failed ${done.status} ${JSON.stringify(done.body)}`);
  return done;
}

export async function approve(ctx: TestCtx, noteId: string, client: Client) {
  const submit = await client.post(`/api/notes/${noteId}/submit`, { confirmRights: true });
  if (submit.status !== 200) throw new Error(`submit failed ${submit.status} ${JSON.stringify(submit.body)}`);
  const admin = await registerUser(ctx, { role: 'ADMIN' });
  const res = await admin.client.post(`/api/admin/notes/${noteId}/approve`);
  if (res.status !== 200) throw new Error(`approve failed ${res.status} ${JSON.stringify(res.body)}`);
}

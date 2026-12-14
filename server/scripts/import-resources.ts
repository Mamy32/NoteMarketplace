/**
 * Imports the open-resource catalog (data/resources.json) into the database.
 *
 *   npm run resources:import               # verify every URL live, then upsert
 *   npm run resources:import -- --dry-run  # verify only, write nothing
 *   npm run resources:recheck              # re-verify URLs already in the database
 *
 * Only resources whose URL answers with HTTP 2xx/3xx are marked VERIFIED (and shown to students).
 * Anything else is stored as BROKEN or UNVERIFIED and stays hidden.
 * Redistribution is never assumed: BombaNotes links to the original. `redistributionAllowed`
 * is true only for licenses that permit commercial redistribution (CC BY / CC BY-SA).
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createPrisma, type Db } from '../src/lib/prisma.js';
import { isMainModule } from '../src/lib/isMain.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const fileSchema = z.object({
  sources: z.array(z.object({ slug: z.string(), name: z.string(), institution: z.string(), homepageUrl: z.string().url(), licenseName: z.string(), licenseUrl: z.string().url().nullable() })),
  resources: z.array(
    z.object({
      source: z.string(),
      subject: z.string(),
      courseCode: z.string().nullable(),
      type: z.enum(['TEXTBOOK', 'COURSE', 'LECTURE_NOTES', 'VIDEO_LECTURES', 'PROBLEM_SET', 'DOCUMENTATION', 'INTERACTIVE']),
      title: z.string().min(3),
      authors: z.string().min(2),
      description: z.string().min(20),
      url: z.string().url(),
      license: z.string(),
      licenseUrl: z.string().url().nullable(),
    }),
  ),
});

export const permitsCommercialRedistribution = (license: string) => license.startsWith('CC BY') && !/NC|ND/.test(license);

export async function checkUrl(url: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; status: number | null }> {
  for (const method of ['HEAD', 'GET'] as const) {
    try {
      const res = await fetchImpl(url, { method, redirect: 'follow', signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'BombaNotesLinkChecker/1.0 (+resource verification)' } });
      if (res.ok) return { ok: true, status: res.status };
      if (method === 'GET' || ![403, 405, 501].includes(res.status)) return { ok: false, status: res.status };
    } catch {
      if (method === 'GET') return { ok: false, status: null };
    }
  }
  return { ok: false, status: null };
}

export async function importResources(db: Db, data: z.infer<typeof fileSchema>, opts: { verify: boolean; dryRun: boolean; fetchImpl?: typeof fetch; log?: (s: string) => void }) {
  const log = opts.log ?? console.log;
  const uni = await db.university.findUnique({ where: { slug: 'binus-university' } });
  const sources = new Map<string, string>();
  if (!opts.dryRun) {
    for (const s of data.sources) {
      const row = await db.resourceSource.upsert({ where: { slug: s.slug }, create: s, update: s });
      sources.set(s.slug, row.id);
    }
  }
  const summary = { verified: 0, broken: 0, unverified: 0, skipped: 0 };
  for (const r of data.resources) {
    const subject = await db.subject.findUnique({ where: { slug: r.subject } });
    if (!subject) {
      log(`SKIP  ${r.title}: unknown subject "${r.subject}" (run the seed first)`);
      summary.skipped++;
      continue;
    }
    const course = r.courseCode && uni ? await db.course.findUnique({ where: { universityId_code: { universityId: uni.id, code: r.courseCode } } }) : null;
    const check = opts.verify ? await checkUrl(r.url, opts.fetchImpl) : { ok: false, status: null };
    const status = !opts.verify ? 'UNVERIFIED' : check.ok ? 'VERIFIED' : check.status ? 'BROKEN' : 'UNVERIFIED';
    summary[status === 'VERIFIED' ? 'verified' : status === 'BROKEN' ? 'broken' : 'unverified']++;
    log(`${status.padEnd(10)} ${check.status ?? '---'}  ${r.url}`);
    if (opts.dryRun) continue;
    const now = new Date();
    const row = {
      sourceId: sources.get(r.source)!,
      subjectId: subject.id,
      courseId: course?.id ?? null,
      title: r.title,
      description: r.description,
      authors: r.authors,
      resourceType: r.type,
      licenseName: r.license,
      licenseUrl: r.licenseUrl,
      attribution: `“${r.title}” by ${r.authors}, ${data.sources.find((s) => s.slug === r.source)?.name}. Licensed under ${r.license}. Original: ${r.url}`,
      redistributionAllowed: permitsCommercialRedistribution(r.license),
      linkOnly: true,
      status,
      lastCheckedAt: opts.verify ? now : null,
      lastHttpStatus: check.status,
      ...(status === 'VERIFIED' ? { verifiedAt: now } : {}),
    } as const;
    await db.resource.upsert({ where: { url: r.url }, create: { url: r.url, ...row }, update: row });
  }
  return summary;
}

export async function recheckResources(db: Db, fetchImpl?: typeof fetch, log: (s: string) => void = console.log) {
  const rows = await db.resource.findMany();
  for (const r of rows) {
    const check = await checkUrl(r.url, fetchImpl);
    const status = check.ok ? 'VERIFIED' : check.status ? 'BROKEN' : r.status;
    await db.resource.update({ where: { id: r.id }, data: { status, lastCheckedAt: new Date(), lastHttpStatus: check.status, ...(check.ok ? { verifiedAt: new Date() } : {}) } });
    log(`${status.padEnd(10)} ${check.status ?? '---'}  ${r.url}`);
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const db = createPrisma(process.env.DATABASE_URL, 2);
  try {
    if (args.has('--recheck')) return await recheckResources(db);
    const raw = JSON.parse(await readFile(path.resolve(here, '../data/resources.json'), 'utf8'));
    const data = fileSchema.parse(raw);
    const summary = await importResources(db, data, { verify: !args.has('--no-verify'), dryRun: args.has('--dry-run') });
    console.log('\nSummary:', summary);
    if (summary.broken || summary.unverified) console.log('Resources that are not VERIFIED are stored but hidden from students.');
  } finally {
    await db.$disconnect();
  }
}

if (isMainModule(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

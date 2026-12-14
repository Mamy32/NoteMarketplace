/**
 * Seed script.
 *  - Always: reference data (university, faculties, categories, subjects, courses). Idempotent.
 *  - Only when SEED_SAMPLE_DATA=true AND NODE_ENV is not production: clearly labelled test accounts
 *    on the reserved ".test" domain. No fake notes, reviews, payments or statistics are ever created.
 */
import 'dotenv/config';
import { createPrisma } from '../src/lib/prisma.js';
import { hashPassword } from '../src/lib/password.js';
import { isMainModule } from '../src/lib/isMain.js';
import { CATEGORIES, COURSES, FACULTIES, UNIVERSITY } from './reference-data.js';

export async function seedReferenceData(db: ReturnType<typeof createPrisma>) {
  const uni = await db.university.upsert({ where: { slug: UNIVERSITY.slug }, create: UNIVERSITY, update: { shortName: UNIVERSITY.shortName, website: UNIVERSITY.website } });
  const faculties = new Map<string, string>();
  for (const f of FACULTIES) {
    const row = await db.faculty.upsert({ where: { universityId_slug: { universityId: uni.id, slug: f.slug } }, create: { ...f, universityId: uni.id }, update: { name: f.name } });
    faculties.set(f.slug, row.id);
  }
  const subjects = new Map<string, string>();
  for (const c of CATEGORIES) {
    const cat = await db.category.upsert({
      where: { slug: c.slug },
      create: { name: c.name, slug: c.slug, sortOrder: c.sortOrder, description: c.description },
      update: { name: c.name, sortOrder: c.sortOrder, description: c.description },
    });
    for (const s of c.subjects) {
      const row = await db.subject.upsert({ where: { slug: s.slug }, create: { ...s, categoryId: cat.id }, update: { name: s.name, categoryId: cat.id } });
      subjects.set(s.slug, row.id);
    }
  }
  for (const c of COURSES) {
    const course = await db.course.upsert({
      where: { universityId_code: { universityId: uni.id, code: c.code } },
      create: { universityId: uni.id, code: c.code, name: c.name, suggestedSemester: c.semester, facultyId: c.faculty ? faculties.get(c.faculty)! : null },
      update: { name: c.name, suggestedSemester: c.semester, facultyId: c.faculty ? faculties.get(c.faculty)! : null },
    });
    for (const slug of c.subjects) {
      const subjectId = subjects.get(slug)!;
      await db.courseSubject.upsert({ where: { courseId_subjectId: { courseId: course.id, subjectId } }, create: { courseId: course.id, subjectId }, update: {} });
    }
  }
  return { universityId: uni.id, faculties, subjects };
}

async function seedSampleAccounts(db: ReturnType<typeof createPrisma>, universityId: string, facultyId: string) {
  const password = process.env.SEED_SAMPLE_PASSWORD;
  if (!password || password.length < 10) throw new Error('Set SEED_SAMPLE_PASSWORD (10+ chars) to create sample accounts.');
  const passwordHash = await hashPassword(password);
  const accounts = [
    { email: 'student@bombanotes.test', role: 'STUDENT' as const, fullName: '[SAMPLE] Test Student' },
    { email: 'contributor@bombanotes.test', role: 'CONTRIBUTOR' as const, fullName: '[SAMPLE] Test Contributor' },
    { email: 'admin@bombanotes.test', role: 'ADMIN' as const, fullName: '[SAMPLE] Test Admin' },
  ];
  for (const a of accounts) {
    await db.user.upsert({
      where: { email: a.email },
      create: {
        email: a.email,
        role: a.role,
        passwordHash,
        emailVerifiedAt: new Date(),
        profile: { create: { fullName: a.fullName, universityId, facultyId, major: 'Computer Science' } },
      },
      update: {},
    });
  }
  console.log(`Sample accounts ready (password from SEED_SAMPLE_PASSWORD): ${accounts.map((a) => a.email).join(', ')}`);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const db = createPrisma(url, 2);
  try {
    const { universityId, faculties } = await seedReferenceData(db);
    console.log('Reference data seeded.');
    const sample = ['1', 'true', 'yes'].includes(String(process.env.SEED_SAMPLE_DATA).toLowerCase());
    if (sample) {
      if (process.env.NODE_ENV === 'production') throw new Error('Refusing to create sample accounts in production.');
      await seedSampleAccounts(db, universityId, faculties.get('school-of-computer-science')!);
    }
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

/**
 * Creates (or promotes) an administrator. Admin accounts can never be created through the public API.
 *   ADMIN_PASSWORD='a long password' npm run admin:create -- --email you@example.com --name "Your Name"
 */
import 'dotenv/config';
import { createPrisma } from '../src/lib/prisma.js';
import { hashPassword } from '../src/lib/password.js';

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email')?.trim().toLowerCase();
  const name = arg('name') ?? 'Administrator';
  const password = process.env.ADMIN_PASSWORD;
  if (!email) throw new Error('Usage: npm run admin:create -- --email you@example.com --name "Your Name"');
  if (!password || password.length < 12) throw new Error('Set ADMIN_PASSWORD (at least 12 characters) in the environment.');
  const db = createPrisma(process.env.DATABASE_URL!, 1);
  try {
    const existing = await db.user.findUnique({ where: { email } });
    if (existing) {
      await db.user.update({ where: { id: existing.id }, data: { role: 'ADMIN', status: 'ACTIVE' } });
      console.log(`Promoted ${email} to ADMIN. Their password was not changed.`);
    } else {
      const uni = await db.university.findFirst({ orderBy: { name: 'asc' } });
      await db.user.create({
        data: { email, role: 'ADMIN', passwordHash: await hashPassword(password), emailVerifiedAt: new Date(), profile: { create: { fullName: name, universityId: uni?.id } } },
      });
      console.log(`Created ADMIN ${email}.`);
    }
    await db.auditLog.create({ data: { action: 'admin.created_via_cli', entityType: 'User', metadata: { email } } });
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});

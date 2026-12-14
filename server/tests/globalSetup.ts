import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

/**
 * Rebuilds the test database from the committed Prisma migrations, so tests always run
 * against exactly the schema that will be deployed.
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5432/bombanotes_test';
  process.env.TEST_DATABASE_URL = url;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  const dir = path.resolve(import.meta.dirname, '../prisma/migrations');
  const migrations = (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const m of migrations) await client.query(await readFile(path.join(dir, m, 'migration.sql'), 'utf8'));
  await client.end();
}

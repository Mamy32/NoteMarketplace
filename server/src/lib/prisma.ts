import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { applyNetworkDefaults } from './network.js';

export type Db = InstanceType<typeof PrismaClient>;

// Must run before the first connection is opened. See network.ts.
applyNetworkDefaults();

/** How long one new database connection may take (DNS + TCP + TLS + auth, incl. a Neon compute wake-up). */
export const DB_CONNECT_TIMEOUT_MS = 20_000;

/**
 * Prisma 7 uses a driver adapter. On Neon, DATABASE_URL should be the *pooled* connection string
 * (host contains "-pooler") for the long-running API; migrations use DIRECT_DATABASE_URL.
 */
export function createPrisma(connectionString: string, max = 10): Db {
  const adapter = new PrismaPg({
    connectionString,
    max,
    // Fail with a clear error instead of waiting for the OS TCP timeout (~2 minutes) when the DB is unreachable.
    connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS,
    // Keep pooled connections alive through NAT/Wi-Fi idle timeouts.
    keepAlive: true,
  });
  return new PrismaClient({ adapter });
}

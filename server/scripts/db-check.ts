/**
 * Database connection diagnosis.  npm run db:check
 *
 * Prints (never the password): DNS answers for the database host, a raw TCP connect time per
 * address, a connect + query with Node's stock network settings, and the same with the settings
 * the API uses (src/lib/network.ts). Ends with a plain-language verdict.
 */
import 'dotenv/config';
import dns from 'node:dns';
import net from 'node:net';
import pg from 'pg';
import { applyNetworkDefaults } from '../src/lib/network.js';
import { DB_CONNECT_TIMEOUT_MS } from '../src/lib/prisma.js';

type Probe = { ok: boolean; ms: number; code?: string };

function tcpProbe(address: string, port: number, timeoutMs: number): Promise<Probe> {
  return new Promise((resolve) => {
    const t = Date.now();
    const s = net.connect({ host: address, port });
    const done = (ok: boolean, code?: string) => {
      clearTimeout(timer);
      s.destroy();
      resolve({ ok, ms: Date.now() - t, code });
    };
    const timer = setTimeout(() => done(false, 'TIMEOUT'), timeoutMs);
    s.once('connect', () => done(true));
    s.once('error', (e: NodeJS.ErrnoException) => done(false, e.code ?? e.name));
  });
}

async function queryProbe(connectionString: string): Promise<Probe & { queryMs?: number }> {
  const t = Date.now();
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: DB_CONNECT_TIMEOUT_MS });
  client.on('error', () => undefined);
  try {
    await client.connect();
    const connectMs = Date.now() - t;
    const q = Date.now();
    await client.query('SELECT 1');
    return { ok: true, ms: connectMs, queryMs: Date.now() - q };
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { errors?: NodeJS.ErrnoException[] };
    const inner = err.errors?.map((x) => x.code).join(', ');
    const sqlState = typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code);
    return { ok: false, ms: Date.now() - t, code: sqlState ? `${err.code} ${err.message}` : `${err.code ?? err.message}${inner ? ` [${inner}]` : ''}` };
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set in server/.env');
  const u = new URL(url);
  const host = u.hostname;
  const port = Number(u.port || 5432);
  console.log(`Database host: ${host}:${port}  (user ${u.username}, db ${u.pathname.slice(1)}, ${u.searchParams.get('sslmode') ?? 'no sslmode'})`);
  if (host.includes('-pooler')) console.log('Pooled Neon endpoint: correct for the API.');

  // Same resolver call Node's net.connect makes (getaddrinfo with ADDRCONFIG), so this is what the API sees.
  const seen = await dns.promises.lookup(host, { all: true, hints: dns.ADDRCONFIG, order: 'verbatim' }).catch(() => []);
  const v4 = seen.filter((a) => a.family === 4).map((a) => a.address);
  const v6 = seen.filter((a) => a.family === 6).map((a) => a.address);
  console.log(`\nAddresses Node gets for this host (in order): ${seen.map((a) => a.address).join(', ') || 'none'}`);
  console.log(`  IPv4: ${v4.length}  IPv6: ${v6.length}${seen.length > 1 ? '  -> Node tries them one after another (happy eyeballs)' : ''}`);
  if (!v4.length && !v6.length) {
    console.log('\nVERDICT: the host name does not resolve. Check internet / DNS / the URL in .env.');
    process.exitCode = 1;
    return;
  }

  console.log('\nRaw TCP connect per address (10 s limit):');
  const tcp: Probe[] = [];
  for (const a of v4.slice(0, 3)) {
    const r = await tcpProbe(a, port, 10_000);
    tcp.push(r);
    console.log(`  ${a.padEnd(40)} ${r.ok ? `OK in ${r.ms} ms` : `FAILED (${r.code}) after ${r.ms} ms`}`);
  }
  let ipv6Works = false;
  if (v6.length) {
    const r = await tcpProbe(v6[0]!, port, 5_000);
    ipv6Works = r.ok;
    console.log(`  ${v6[0]!.padEnd(40)} ${r.ok ? `OK in ${r.ms} ms` : `FAILED (${r.code}) - this network has no working IPv6 route`}`);
  }

  // 1) Node's stock behaviour (what the API did before the fix).
  net.setDefaultAutoSelectFamilyAttemptTimeout(250);
  dns.setDefaultResultOrder('verbatim');
  const before = await queryProbe(url);
  console.log(`\nConnect + query with Node defaults (250 ms per address): ${before.ok ? `OK (connect ${before.ms} ms, query ${before.queryMs} ms)` : `FAILED: ${before.code} after ${before.ms} ms`}`);

  // 2) The settings the API, seed and scripts now use.
  const applied = applyNetworkDefaults();
  const after = await queryProbe(url);
  console.log(`Connect + query with BombaNotes settings (${applied.attemptTimeoutMs} ms per address, IPv4 first): ${after.ok ? `OK (connect ${after.ms} ms, query ${after.queryMs} ms)` : `FAILED: ${after.code} after ${after.ms} ms`}`);

  console.log('\nVERDICT:');
  if (after.ok) {
    if (!before.ok) console.log('- Node\'s 250 ms per-address limit was causing the ETIMEDOUT errors. The API and scripts now use the fixed settings.');
    else console.log('- Database reachable.');
    if ((after.queryMs ?? 0) > 120) console.log(`- Each query round trip takes ~${after.queryMs} ms. A database region closer to your users (Singapore) would make pages noticeably faster.`);
    if (v6.length && !ipv6Works) console.log('- Your network has no IPv6 route; IPv4 is used instead (handled).');
  } else {
    const allTcpFail = tcp.length > 0 && tcp.every((r) => !r.ok);
    if (allTcpFail) console.log('- TCP to port 5432 fails: the network blocks it or the internet is down. Try another network (phone hotspot) or turn off VPN.');
    else if (/^[0-9A-Z]{5} /.test(after.code ?? '')) console.log(`- The database answered but refused the connection (${after.code}). Check user, password and database name in DATABASE_URL (copy it again from Neon).`);
    else console.log('- TCP works but the database did not answer in time. Check the Neon console (project suspended / compute limit), then run this again.');
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

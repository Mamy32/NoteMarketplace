import dns from 'node:dns';
import net from 'node:net';

/**
 * Node (v20+) opens TCP connections with "happy eyeballs": when DNS returns several addresses it
 * gives each one only 250 ms before moving on, and IPv6 addresses fail instantly on networks
 * without an IPv6 route. To a far-away database (Jakarta -> Neon Sydney/Mumbai, ~100-300 ms
 * handshake on home/campus Wi-Fi) that produces `ETIMEDOUT` within a second, even though the port
 * is reachable (a plain `bash /dev/tcp` test succeeds).
 *
 * Fix: give each address a realistic window and try IPv4 first. Applied once per process, before
 * any connection is opened (the Prisma client factory imports this module).
 */
export const DEFAULT_CONNECT_ATTEMPT_TIMEOUT_MS = 3000;

export interface NetworkDefaults {
  attemptTimeoutMs: number;
  resultOrder: 'ipv4first';
}

export function applyNetworkDefaults(env: NodeJS.ProcessEnv = process.env): NetworkDefaults {
  const raw = Number(env.NET_CONNECT_ATTEMPT_TIMEOUT_MS);
  const attemptTimeoutMs = Number.isFinite(raw) && raw >= 10 ? Math.floor(raw) : DEFAULT_CONNECT_ATTEMPT_TIMEOUT_MS;
  net.setDefaultAutoSelectFamilyAttemptTimeout(attemptTimeoutMs);
  dns.setDefaultResultOrder('ipv4first');
  return { attemptTimeoutMs, resultOrder: 'ipv4first' };
}

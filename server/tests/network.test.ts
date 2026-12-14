import dns from 'node:dns';
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { applyNetworkDefaults, DEFAULT_CONNECT_ATTEMPT_TIMEOUT_MS } from '../src/lib/network.js';
import '../src/lib/prisma.js';

describe('network defaults for database connections', () => {
  afterEach(() => applyNetworkDefaults({}));

  it('are applied as soon as the Prisma factory is loaded', () => {
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(DEFAULT_CONNECT_ATTEMPT_TIMEOUT_MS);
    expect(dns.getDefaultResultOrder()).toBe('ipv4first');
  });

  it('give each address far more than Node\'s 250 ms default', () => {
    expect(DEFAULT_CONNECT_ATTEMPT_TIMEOUT_MS).toBeGreaterThanOrEqual(2000);
  });

  it('accept an override and ignore invalid values', () => {
    expect(applyNetworkDefaults({ NET_CONNECT_ATTEMPT_TIMEOUT_MS: '5000' }).attemptTimeoutMs).toBe(5000);
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(5000);
    expect(applyNetworkDefaults({ NET_CONNECT_ATTEMPT_TIMEOUT_MS: 'abc' }).attemptTimeoutMs).toBe(DEFAULT_CONNECT_ATTEMPT_TIMEOUT_MS);
    expect(applyNetworkDefaults({ NET_CONNECT_ATTEMPT_TIMEOUT_MS: '1' }).attemptTimeoutMs).toBe(DEFAULT_CONNECT_ATTEMPT_TIMEOUT_MS);
  });
});

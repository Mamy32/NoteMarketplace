import { vi } from 'vitest';
import type { Me, NoteCardData } from '../types';

type Handler = (body: unknown, url: URL) => { status?: number; body: unknown };

/** Stubs window.fetch with a tiny router over `/api/*`. Unmatched routes answer 404. */
export function mockApi(routes: Record<string, Handler | object>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (path === '/auth/csrf') return json(200, { data: { csrfToken: 'test.csrf' } });
    const key = `${method} ${path}`;
    const h = routes[key] ?? routes[`${method} ${path}${url.search}`];
    if (!h) return json(404, { error: { code: 'NOT_FOUND', message: `No mock for ${key}` } });
    const r = typeof h === 'function' ? (h as Handler)(body, url) : { body: h };
    return json(r.status ?? 200, r.body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const unauthenticated = { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'Please log in to continue.' } } };

export function me(overrides: Partial<Me> = {}): Me {
  return {
    id: 'u1',
    email: 'nadia@example.test',
    role: 'STUDENT',
    emailVerified: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    profile: { fullName: 'Nadia Pramesti', university: { id: 'uni', name: 'BINUS University' }, faculty: { id: 'f', name: 'School of Computer Science' }, major: 'Computer Science', studentId: null, bio: null },
    subscription: { active: false, currentPeriodEnd: null },
    unreadNotifications: 0,
    ...overrides,
  };
}

export function note(overrides: Partial<NoteCardData> = {}): NoteCardData {
  return {
    id: 'n1',
    title: 'Database Technology — SQL Joins',
    description: 'Joins, normalization and transactions with examples.',
    status: 'APPROVED',
    accessType: 'FREE',
    price: 0,
    coverPalette: 0,
    pageCount: 12,
    fileType: 'PDF',
    downloadCount: 0,
    ratingAvg: 0,
    ratingCount: 0,
    semester: 3,
    academicYear: '2025/2026',
    language: 'en',
    publishedAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    course: { id: 'c1', code: 'COMP6799', name: 'Database Technology' },
    university: { id: 'uni', name: 'BINUS University', shortName: 'BINUS' },
    subject: { id: 's1', name: 'Database Systems', slug: 'database-systems' },
    category: { id: 'cat', name: 'Computer Science', slug: 'computer-science' },
    author: { id: 'u2', fullName: 'Alya Pratiwi' },
    tags: ['sql'],
    isFavorite: false,
    purchased: false,
    isMine: false,
    ...overrides,
  };
}

export const page = <T,>(data: T[]) => ({ data, meta: { page: 1, pageSize: 24, total: data.length, totalPages: 1 } });

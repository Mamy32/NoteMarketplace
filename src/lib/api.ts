/**
 * API client. All requests go to same-origin `/api` (Vite proxy in dev, Vercel rewrite in production),
 * so the session cookie is first-party, HTTP-only and never readable by JavaScript.
 * State-changing requests carry the CSRF token from /api/auth/csrf.
 */
const BASE = '/api';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { path: string; message: string }[],
  ) {
    super(message);
  }
  /** Field errors keyed by field name, for forms. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of this.details ?? []) if (d.path && !out[d.path]) out[d.path] = d.message;
    return out;
  }
}

export interface Paged<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number; [k: string]: unknown };
}

let csrfToken: string | null = null;
let csrfPromise: Promise<string> | null = null;

async function getCsrf(force = false): Promise<string> {
  if (csrfToken && !force) return csrfToken;
  csrfPromise ??= fetch(`${BASE}/auth/csrf`, { credentials: 'include' })
    .then((r) => r.json())
    .then((j) => (csrfToken = j.data.csrfToken as string))
    .finally(() => (csrfPromise = null));
  return csrfPromise;
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();
/** Called when the server says the session is gone (401), so the app can drop to the login screen. */
export const onUnauthorized = (l: Listener) => {
  unauthorizedListeners.add(l);
  return () => {
    unauthorizedListeners.delete(l);
  };
};

async function request<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
  const unsafe = method !== 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (unsafe) headers['X-CSRF-Token'] = await getCsrf();
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, credentials: 'include', body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach BombaNotes. Check your connection and try again.');
  }
  const text = await res.text();
  const json = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = json?.error ?? {};
    if (res.status === 403 && err.code === 'CSRF_FAILED' && !retried) {
      await getCsrf(true);
      return request<T>(method, path, body, true);
    }
    if (res.status === 401 && !path.startsWith('/auth/login')) unauthorizedListeners.forEach((l) => l());
    throw new ApiError(res.status, err.code ?? 'HTTP_ERROR', err.message ?? `Request failed (${res.status}).`, err.details);
  }
  return json as T;
}

function safeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const api = {
  get: <T>(path: string) => request<{ data: T }>('GET', path).then((r) => r.data),
  page: <T>(path: string) => request<Paged<T>>('GET', path),
  post: <T>(path: string, body?: unknown) => request<{ data: T }>('POST', path, body ?? {}).then((r) => r.data),
  put: <T>(path: string, body?: unknown) => request<{ data: T }>('PUT', path, body ?? {}).then((r) => r.data),
  patch: <T>(path: string, body?: unknown) => request<{ data: T }>('PATCH', path, body ?? {}).then((r) => r.data),
  del: <T>(path: string, body?: unknown) => request<{ data: T }>('DELETE', path, body).then((r) => r.data),
};

export const qs = (params: Record<string, string | number | undefined | null | false>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
};

export interface SignedUpload {
  url: string;
  method: 'PUT';
  encoding: 'supabase-form' | 'raw';
  headers: Record<string, string>;
}

/** Uploads a file straight to storage with a signed URL, reporting progress (0..1). */
export function uploadToSignedUrl(upload: SignedUpload, file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method, upload.url);
    Object.entries(upload.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, 'UPLOAD_FAILED', 'The upload failed. Please try again.')));
    xhr.onerror = () => reject(new ApiError(0, 'UPLOAD_FAILED', 'The upload was interrupted. Check your connection and try again.'));
    if (upload.encoding === 'supabase-form') {
      const form = new FormData();
      form.append('cacheControl', '3600');
      form.append('', file);
      xhr.send(form);
    } else {
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.send(file);
    }
  });
}

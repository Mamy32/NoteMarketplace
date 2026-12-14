import { useState, type FormEvent } from 'react';
import { useToast } from '../../components/Toast';
import { EmptyState, ErrorState, Field, FormError, LoadingBlock, PageHeader, Pagination } from '../../components/ui';
import { api, ApiError, qs } from '../../lib/api';
import { formatDate, formatRp, timeAgo } from '../../lib/format';
import { Link, buildQuery, replaceRoute, useRoute } from '../../lib/router';
import { useQuery } from '../../lib/useQuery';
import type { Category, Course, NoteCardData, University } from '../../types';

const TABS = ['overview', 'moderation', 'reports', 'users', 'catalog', 'payments', 'settings', 'audit'] as const;
type Tab = (typeof TABS)[number];

function useAction() {
  const toast = useToast();
  return async (fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    try {
      await fn();
      toast(ok);
      after?.();
      return true;
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Action failed.', 'error');
      return false;
    }
  };
}

const Wrap = ({ q, children }: { q: { loading: boolean; error: ApiError | null; reload: () => void }; children: () => React.ReactNode }) =>
  q.loading ? <LoadingBlock /> : q.error ? <ErrorState error={q.error} onRetry={q.reload} /> : <>{children()}</>;

// ---------------------------------------------------------------- overview
interface AdminStats {
  users: number;
  contributors: number;
  publishedNotes: number;
  pendingModeration: number;
  openReports: number;
  purchases: number;
  paidPayments: number;
  revenue: number;
  activeSubscriptions: number;
  verifiedResources: number;
  recentActivity: { id: string; action: string; entityType: string; entityId: string | null; createdAt: string; actor: string }[];
}

function Overview() {
  const q = useQuery('admin-stats', () => api.get<AdminStats>('/dashboard/admin'));
  return (
    <Wrap q={q}>
      {() => {
        const d = q.data!;
        const stats: [string, string | number][] = [
          ['Registered users', d.users],
          ['Contributors', d.contributors],
          ['Published notes', d.publishedNotes],
          ['Pending moderation', d.pendingModeration],
          ['Open reports', d.openReports],
          ['Note purchases', d.purchases],
          ['Paid payments', d.paidPayments],
          ['Revenue (confirmed)', formatRp(d.revenue)],
          ['Active Student Passes', d.activeSubscriptions],
          ['Verified resources', d.verifiedResources],
        ];
        return (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {stats.map(([k, v]) => (
                <div key={k} className="card p-4">
                  <p className="eyebrow">{k}</p>
                  <p className="mt-1 font-display text-2xl font-extrabold">{v}</p>
                </div>
              ))}
            </div>
            <h2 className="mb-3 mt-8 text-xl font-extrabold">Recent activity</h2>
            {d.recentActivity.length === 0 ? (
              <p className="text-sm text-ink-70">No activity yet.</p>
            ) : (
              <ul className="card divide-y divide-ink/10 text-sm">
                {d.recentActivity.map((a) => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-2 p-3">
                    <span>
                      <span className="font-mono text-xs">{a.action}</span> · {a.entityType} by {a.actor}
                    </span>
                    <span className="text-xs text-ink-70">{timeAgo(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        );
      }}
    </Wrap>
  );
}

// ---------------------------------------------------------------- moderation
function Moderation() {
  const [status, setStatus] = useState('PENDING');
  const [page, setPage] = useState(1);
  const q = useQuery(`admin-notes-${status}-${page}`, () => api.page<NoteCardData & { openReports: number }>(`/admin/notes${qs({ status, page })}`));
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED', 'DRAFT'].map((s) => (
          <button key={s} type="button" aria-pressed={status === s} className={`btn btn-sm ${status === s ? 'btn-dark' : 'btn-outline'}`} onClick={() => (setStatus(s), setPage(1))}>
            {s.charAt(0) + s.slice(1).toLowerCase()}
          </button>
        ))}
      </div>
      <Wrap q={q}>
        {() =>
          q.data!.data.length === 0 ? (
            <EmptyState title="Nothing here" icon="check">
              {status === 'PENDING' ? 'The moderation queue is empty.' : 'No notes with this status.'}
            </EmptyState>
          ) : (
            <>
              <ul className="card divide-y divide-ink/10">
                {q.data!.data.map((n) => (
                  <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                    <span>
                      <span className="font-semibold">{n.title}</span>
                      <span className="block text-xs text-ink-70">
                        {n.course.code} · by {n.author.fullName} · {n.accessType === 'FREE' ? 'Free' : formatRp(n.price)} · {n.fileType ?? 'no file'}
                        {n.submittedAt && ` · submitted ${timeAgo(n.submittedAt)}`}
                        {n.openReports > 0 && <span className="chip chip-coral ml-1">{n.openReports} open reports</span>}
                      </span>
                    </span>
                    <Link to={`/admin/notes/${n.id}`} className="btn btn-outline btn-sm">
                      Review
                    </Link>
                  </li>
                ))}
              </ul>
              <Pagination page={q.data!.meta.page} totalPages={q.data!.meta.totalPages} onPage={setPage} />
            </>
          )
        }
      </Wrap>
    </>
  );
}

// ---------------------------------------------------------------- reports
interface ReportRow {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  createdAt: string;
  noteId: string | null;
  note: { id: string; title: string; status: string } | null;
  resource: { id: string; title: string; url: string } | null;
  reporter: { email: string; profile: { fullName: string } | null };
}

function Reports() {
  const [status, setStatus] = useState('OPEN');
  const q = useQuery(`admin-reports-${status}`, () => api.page<ReportRow>(`/admin/reports?status=${status}`));
  const act = useAction();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const resolve = (id: string, action: string) => {
    const resolution = (drafts[id] ?? '').trim();
    if (resolution.length < 5) return void act(() => Promise.reject(new ApiError(400, 'X', 'Write a short resolution note first (5+ characters).')), '');
    void act(() => api.post(`/admin/reports/${id}/resolve`, { action, resolution }), 'Report handled.', q.reload);
  };
  return (
    <>
      <div className="mb-4 flex gap-1.5">
        {['OPEN', 'RESOLVED', 'DISMISSED'].map((s) => (
          <button key={s} type="button" aria-pressed={status === s} className={`btn btn-sm ${status === s ? 'btn-dark' : 'btn-outline'}`} onClick={() => setStatus(s)}>
            {s.charAt(0) + s.slice(1).toLowerCase()}
          </button>
        ))}
      </div>
      <Wrap q={q}>
        {() =>
          q.data!.data.length === 0 ? (
            <EmptyState title="No reports" icon="flag" />
          ) : (
            <ul className="space-y-3">
              {q.data!.data.map((r) => (
                <li key={r.id} className="card p-4 text-sm">
                  <p>
                    <span className="chip chip-coral">{r.reason}</span>{' '}
                    {r.note ? (
                      <Link to={`/admin/notes/${r.note.id}`} className="font-semibold underline">
                        {r.note.title}
                      </Link>
                    ) : (
                      r.resource && (
                        <a href={r.resource.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                          {r.resource.title}
                        </a>
                      )
                    )}
                  </p>
                  {r.details && <p className="mt-2">{r.details}</p>}
                  <p className="mt-1 text-xs text-ink-70">
                    Reported by {r.reporter.profile?.fullName ?? r.reporter.email} · {timeAgo(r.createdAt)}
                  </p>
                  {r.status === 'OPEN' && (
                    <div className="mt-3 space-y-2">
                      <input className="input" placeholder="Resolution note (sent to the reporter)" value={drafts[r.id] ?? ''} onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))} />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => resolve(r.id, 'DISMISS')}>
                          Dismiss
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => resolve(r.id, 'RESOLVE')}>
                          Resolve
                        </button>
                        {r.note && (
                          <button type="button" className="btn btn-dark btn-sm" onClick={() => resolve(r.id, 'RESOLVE_AND_ARCHIVE')}>
                            Resolve and remove note
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Wrap>
    </>
  );
}

// ---------------------------------------------------------------- users
interface UserRow {
  id: string;
  email: string;
  role: string;
  status: string;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  profile: { fullName: string; university: { name: string } | null } | null;
  _count: { notes: number; purchases: number };
}

function Users() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery(`admin-users-${search}-${page}`, () => api.page<UserRow>(`/admin/users${qs({ q: search, page })}`));
  const act = useAction();
  return (
    <>
      <input className="input mb-4 max-w-sm" type="search" placeholder="Search name or email" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} aria-label="Search users" />
      <Wrap q={q}>
        {() => (
          <>
            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ink/15 text-xs uppercase tracking-wide text-ink-70">
                  <tr>
                    <th className="p-3">User</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Notes</th>
                    <th className="p-3">Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {q.data!.data.map((u) => (
                    <tr key={u.id} className="border-b border-ink/10 last:border-0">
                      <td className="p-3">
                        <span className="font-semibold">{u.profile?.fullName}</span>
                        <span className="block text-xs text-ink-70">
                          {u.email} {u.emailVerifiedAt ? '' : '· unverified'}
                        </span>
                      </td>
                      <td className="p-3">
                        <select aria-label={`Role for ${u.email}`} className="input !w-auto py-1 text-sm" value={u.role} onChange={(e) => act(() => api.patch(`/admin/users/${u.id}`, { role: e.target.value }), 'Role updated.', q.reload)}>
                          {['STUDENT', 'CONTRIBUTOR', 'ADMIN'].map((r) => (
                            <option key={r}>{r}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          className={`btn btn-sm ${u.status === 'ACTIVE' ? 'btn-outline' : 'btn-dark'}`}
                          onClick={() => act(() => api.patch(`/admin/users/${u.id}`, { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }), u.status === 'ACTIVE' ? 'User suspended.' : 'User reactivated.', q.reload)}
                        >
                          {u.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                        </button>
                      </td>
                      <td className="p-3">{u._count.notes}</td>
                      <td className="p-3 whitespace-nowrap">{formatDate(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={q.data!.meta.page} totalPages={q.data!.meta.totalPages} onPage={setPage} />
          </>
        )}
      </Wrap>
    </>
  );
}

// ---------------------------------------------------------------- catalog
function Catalog() {
  const unis = useQuery('admin-unis', () => api.get<University[]>('/universities'));
  const cats = useQuery('admin-cats', () => api.get<Category[]>('/categories'));
  const courses = useQuery('admin-courses', () => api.page<Course>('/courses?pageSize=200'));
  const act = useAction();
  const reloadAll = () => (unis.reload(), cats.reload(), courses.reload());
  const [uni, setUni] = useState('');
  const [fac, setFac] = useState({ universityId: '', name: '' });
  const [cat, setCat] = useState('');
  const [sub, setSub] = useState({ categoryId: '', name: '' });
  const [course, setCourse] = useState({ universityId: '', facultyId: '', code: '', name: '', suggestedSemester: '', subjectId: '' });
  const [error, setError] = useState<string | null>(null);
  const run = async (e: FormEvent, fn: () => Promise<unknown>, ok: string, reset: () => void) => {
    e.preventDefault();
    setError(null);
    if (await act(fn, ok, reloadAll)) reset();
  };
  const rename = (path: string, current: string) => {
    const name = window.prompt('New name', current)?.trim();
    if (name && name !== current) void act(() => api.patch(path, { name }), 'Renamed.', reloadAll);
  };
  const remove = (path: string, label: string) => window.confirm(`Delete ${label}?`) && void act(() => api.del(path), 'Deleted.', reloadAll);
  const allSubjects = cats.data?.flatMap((c) => c.subjects) ?? [];
  const faculties = unis.data?.find((u) => u.id === course.universityId)?.faculties ?? [];

  return (
    <div className="space-y-8">
      <FormError message={error} />
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="card p-4">
          <h3 className="font-bold">Universities & faculties</h3>
          <Wrap q={unis}>
            {() => (
              <ul className="mt-2 space-y-2 text-sm">
                {unis.data!.map((u) => (
                  <li key={u.id}>
                    <span className="font-semibold">{u.name}</span>{' '}
                    <button type="button" className="text-xs underline" onClick={() => rename(`/admin/universities/${u.id}`, u.name)}>
                      rename
                    </button>
                    <ul className="ml-4 list-disc">
                      {u.faculties.map((f) => (
                        <li key={f.id}>
                          {f.name}{' '}
                          <button type="button" className="text-xs underline" onClick={() => rename(`/admin/faculties/${f.id}`, f.name)}>
                            rename
                          </button>{' '}
                          <button type="button" className="text-xs underline" onClick={() => remove(`/admin/faculties/${f.id}`, f.name)}>
                            delete
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </Wrap>
          <form className="mt-3 flex gap-2" onSubmit={(e) => run(e, () => api.post('/admin/universities', { name: uni }), 'University added.', () => setUni(''))}>
            <input className="input" placeholder="New university name" value={uni} onChange={(e) => setUni(e.target.value)} aria-label="New university name" />
            <button className="btn btn-outline btn-sm" disabled={uni.trim().length < 2}>
              Add
            </button>
          </form>
          <form className="mt-2 flex gap-2" onSubmit={(e) => run(e, () => api.post('/admin/faculties', fac), 'Faculty added.', () => setFac({ universityId: fac.universityId, name: '' }))}>
            <select className="input" value={fac.universityId} onChange={(e) => setFac({ ...fac, universityId: e.target.value })} aria-label="University for new faculty">
              <option value="">University…</option>
              {unis.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <input className="input" placeholder="New faculty" value={fac.name} onChange={(e) => setFac({ ...fac, name: e.target.value })} aria-label="New faculty name" />
            <button className="btn btn-outline btn-sm" disabled={!fac.universityId || fac.name.trim().length < 2}>
              Add
            </button>
          </form>
        </div>
        <div className="card p-4">
          <h3 className="font-bold">Categories & subjects</h3>
          <Wrap q={cats}>
            {() => (
              <ul className="mt-2 space-y-2 text-sm">
                {cats.data!.map((c) => (
                  <li key={c.id}>
                    <span className="font-semibold">{c.name}</span>{' '}
                    <button type="button" className="text-xs underline" onClick={() => rename(`/admin/categories/${c.id}`, c.name)}>
                      rename
                    </button>
                    <p className="ml-4 text-ink-70">
                      {c.subjects.map((s, i) => (
                        <span key={s.id}>
                          {i > 0 && ' · '}
                          {s.name}{' '}
                          <button type="button" className="text-xs underline" onClick={() => remove(`/admin/subjects/${s.id}`, s.name)} aria-label={`Delete ${s.name}`}>
                            ×
                          </button>
                        </span>
                      ))}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Wrap>
          <form className="mt-3 flex gap-2" onSubmit={(e) => run(e, () => api.post('/admin/categories', { name: cat }), 'Category added.', () => setCat(''))}>
            <input className="input" placeholder="New category" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="New category name" />
            <button className="btn btn-outline btn-sm" disabled={cat.trim().length < 2}>
              Add
            </button>
          </form>
          <form className="mt-2 flex gap-2" onSubmit={(e) => run(e, () => api.post('/admin/subjects', sub), 'Subject added.', () => setSub({ categoryId: sub.categoryId, name: '' }))}>
            <select className="input" value={sub.categoryId} onChange={(e) => setSub({ ...sub, categoryId: e.target.value })} aria-label="Category for new subject">
              <option value="">Category…</option>
              {cats.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input className="input" placeholder="New subject" value={sub.name} onChange={(e) => setSub({ ...sub, name: e.target.value })} aria-label="New subject name" />
            <button className="btn btn-outline btn-sm" disabled={!sub.categoryId || sub.name.trim().length < 2}>
              Add
            </button>
          </form>
        </div>
      </section>
      <section className="card p-4">
        <h3 className="font-bold">Courses</h3>
        <form
          className="mt-3 grid gap-2 md:grid-cols-7"
          onSubmit={(e) =>
            run(
              e,
              () =>
                api.post('/admin/courses', {
                  universityId: course.universityId,
                  facultyId: course.facultyId || null,
                  code: course.code,
                  name: course.name,
                  suggestedSemester: course.suggestedSemester ? Number(course.suggestedSemester) : null,
                  subjectIds: [course.subjectId],
                }),
              'Course added.',
              () => setCourse({ ...course, code: '', name: '', suggestedSemester: '' }),
            )
          }
        >
          <select className="input" value={course.universityId} onChange={(e) => setCourse({ ...course, universityId: e.target.value, facultyId: '' })} aria-label="University">
            <option value="">University…</option>
            {unis.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.shortName ?? u.name}
              </option>
            ))}
          </select>
          <select className="input" value={course.facultyId} onChange={(e) => setCourse({ ...course, facultyId: e.target.value })} aria-label="Faculty">
            <option value="">Faculty (optional)</option>
            {faculties.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <input className="input" placeholder="Code e.g. COMP6047" value={course.code} onChange={(e) => setCourse({ ...course, code: e.target.value })} aria-label="Course code" />
          <input className="input md:col-span-2" placeholder="Course name" value={course.name} onChange={(e) => setCourse({ ...course, name: e.target.value })} aria-label="Course name" />
          <select className="input" value={course.subjectId} onChange={(e) => setCourse({ ...course, subjectId: e.target.value })} aria-label="Subject">
            <option value="">Subject…</option>
            {allSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button className="btn btn-outline" disabled={!course.universityId || !course.code || !course.name || !course.subjectId}>
            Add course
          </button>
        </form>
        <Wrap q={courses}>
          {() => (
            <ul className="mt-4 grid gap-1 text-sm sm:grid-cols-2">
              {courses.data!.data.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-paper-2">
                  <span>
                    <span className="font-mono text-xs">{c.code}</span> {c.name} <span className="text-xs text-ink-70">({c.noteCount} notes)</span>
                  </span>
                  <span className="flex gap-2">
                    <button type="button" className="text-xs underline" onClick={() => rename(`/admin/courses/${c.id}`, c.name)}>
                      rename
                    </button>
                    <button type="button" className="text-xs underline" onClick={() => remove(`/admin/courses/${c.id}`, `${c.code} ${c.name}`)}>
                      delete
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Wrap>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- payments
interface PaymentRow {
  id: string;
  merchantOrderId: string;
  purpose: string;
  amount: number;
  status: string;
  paymentMethod: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
  user: string;
  note: { id: string; title: string } | null;
}

function Payments() {
  const [page, setPage] = useState(1);
  const q = useQuery(`admin-payments-${page}`, () => api.page<PaymentRow>(`/admin/payments?page=${page}`));
  return (
    <Wrap q={q}>
      {() =>
        q.data!.data.length === 0 ? (
          <EmptyState title="No payments yet" icon="wallet" />
        ) : (
          <>
            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-ink/15 text-xs uppercase tracking-wide text-ink-70">
                  <tr>
                    <th className="p-3">Order</th>
                    <th className="p-3">User</th>
                    <th className="p-3">Item</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {q.data!.data.map((p) => (
                    <tr key={p.id} className="border-b border-ink/10 last:border-0">
                      <td className="p-3 font-mono text-xs">{p.merchantOrderId}</td>
                      <td className="p-3">{p.user}</td>
                      <td className="p-3">{p.note?.title ?? 'Student Pass'}</td>
                      <td className="p-3">{formatRp(p.amount)}</td>
                      <td className="p-3">
                        {p.status}
                        {p.failureReason && <span className="block text-xs text-[#9C2D1B]">{p.failureReason}</span>}
                      </td>
                      <td className="p-3 whitespace-nowrap">{formatDate(p.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={q.data!.meta.page} totalPages={q.data!.meta.totalPages} onPage={setPage} />
          </>
        )
      }
    </Wrap>
  );
}

// ---------------------------------------------------------------- settings
interface Settings {
  subscriptionPrice: number;
  subscriptionDays: number;
  commissionRate: number;
  minNotePrice: number;
  maxNotePrice: number;
}

function SettingsTab() {
  const q = useQuery('admin-settings', () => api.get<Settings>('/admin/settings'));
  const [draft, setDraft] = useState<Partial<Record<keyof Settings, string>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const act = useAction();
  const fields: [keyof Settings, string, string][] = [
    ['subscriptionPrice', 'Student Pass price (Rp)', 'Charged per period.'],
    ['subscriptionDays', 'Student Pass length (days)', ''],
    ['commissionRate', 'Platform fee on note sales (0–0.9)', 'e.g. 0.15 = 15%. Applies to new sales only.'],
    ['minNotePrice', 'Minimum premium note price (Rp)', ''],
    ['maxNotePrice', 'Maximum premium note price (Rp)', ''],
  ];
  return (
    <Wrap q={q}>
      {() => (
        <form
          className="card max-w-xl space-y-4 p-6"
          onSubmit={async (e) => {
            e.preventDefault();
            const body = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, Number(v)]));
            try {
              await api.patch('/admin/settings', body);
              setErrors({});
              setDraft({});
              await act(async () => undefined, 'Settings saved.', q.reload);
            } catch (err) {
              if (err instanceof ApiError) setErrors(err.fieldErrors());
              await act(() => Promise.reject(err), '');
            }
          }}
        >
          {fields.map(([k, label, hint]) => (
            <Field key={k} label={label} error={errors[k]} hint={hint || undefined}>
              {(p) => <input {...p} className="input" inputMode="decimal" value={draft[k] ?? String(q.data![k])} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} />}
            </Field>
          ))}
          <button className="btn btn-primary" disabled={Object.keys(draft).length === 0}>
            Save settings
          </button>
        </form>
      )}
    </Wrap>
  );
}

// ---------------------------------------------------------------- audit
interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
  ip: string | null;
  actor: { email: string } | null;
}

function Audit() {
  const [page, setPage] = useState(1);
  const q = useQuery(`admin-audit-${page}`, () => api.page<AuditRow>(`/admin/audit-logs?page=${page}&pageSize=50`));
  return (
    <Wrap q={q}>
      {() => (
        <>
          <ul className="card divide-y divide-ink/10 text-sm">
            {q.data!.data.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 p-3">
                <span>
                  <span className="font-mono text-xs">{a.action}</span> · {a.entityType} {a.entityId && <span className="font-mono text-xs text-ink-70">{a.entityId}</span>}
                </span>
                <span className="text-xs text-ink-70">
                  {a.actor?.email ?? 'system'} · {formatDate(a.createdAt)} {new Date(a.createdAt).toLocaleTimeString()}
                </span>
              </li>
            ))}
          </ul>
          <Pagination page={q.data!.meta.page} totalPages={q.data!.meta.totalPages} onPage={setPage} />
        </>
      )}
    </Wrap>
  );
}

export function AdminDashboard() {
  const { query } = useRoute();
  const tab = (TABS.includes(query.get('tab') as Tab) ? query.get('tab') : 'overview') as Tab;
  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <PageHeader eyebrow="Administration" title="Admin dashboard" />
      <div role="tablist" aria-label="Admin sections" className="mb-6 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} type="button" className={`btn btn-sm ${tab === t ? 'btn-dark' : 'btn-outline'}`} onClick={() => replaceRoute('/admin' + buildQuery({ tab: t }))}>
            {t === 'audit' ? 'Audit log' : t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'overview' && <Overview />}
        {tab === 'moderation' && <Moderation />}
        {tab === 'reports' && <Reports />}
        {tab === 'users' && <Users />}
        {tab === 'catalog' && <Catalog />}
        {tab === 'payments' && <Payments />}
        {tab === 'settings' && <SettingsTab />}
        {tab === 'audit' && <Audit />}
      </div>
    </main>
  );
}

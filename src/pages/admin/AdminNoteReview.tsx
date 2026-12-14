import { useState } from 'react';
import { Cover, coverOf } from '../../components/Cover';
import { useToast } from '../../components/Toast';
import { Breadcrumbs, ErrorState, FormError, LoadingBlock, StatusBadge } from '../../components/ui';
import { languageLabel } from '../../config';
import { api, ApiError } from '../../lib/api';
import { formatBytes, formatDate, formatRp } from '../../lib/format';
import { Link, navigate } from '../../lib/router';
import { useQuery } from '../../lib/useQuery';
import type { NoteCardData } from '../../types';

interface AdminNote extends NoteCardData {
  authorDetail: { id: string; email: string; createdAt: string; profile: { fullName: string; studentId: string | null; university: { name: string } | null } | null };
  files: { id: string; kind: string; status: string; originalName: string; mimeType: string; sizeBytes: number | null; pageCount: number | null; sha256: string | null; rejectReason: string | null }[];
  reviewUrl: string | null;
  reports: { id: string; reason: string; details: string | null; status: string; createdAt: string }[];
}

export function AdminNoteReview({ id }: { id: string }) {
  const q = useQuery(`admin-note-${id}`, () => api.get<AdminNote>(`/admin/notes/${id}`));
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (path: string, body: object, ok: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(path, body);
      toast(ok);
      navigate('/admin?tab=moderation');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };
  if (q.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (q.error || !q.data) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={q.error} onRetry={q.reload} /></main>;
  const n = q.data;
  const original = n.files.find((f) => f.kind === 'ORIGINAL' && f.status === 'VERIFIED');

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Admin', to: '/admin?tab=moderation' }, { label: 'Review note' }]} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <p className="font-mono text-xs uppercase tracking-wider text-ink-70">
            {n.course.code} · {n.course.name} · {n.subject.name}
          </p>
          <h1 className="mt-1 text-3xl font-extrabold">{n.title}</h1>
          <p className="mt-2">
            <StatusBadge status={n.status} />
          </p>
          <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed">{n.description}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="eyebrow">Access</dt>
              <dd className="font-semibold">{n.accessType === 'FREE' ? 'Free' : formatRp(n.price)}</dd>
            </div>
            <div>
              <dt className="eyebrow">Semester</dt>
              <dd className="font-semibold">
                {n.semester} · {n.academicYear}
              </dd>
            </div>
            <div>
              <dt className="eyebrow">Language</dt>
              <dd className="font-semibold">{languageLabel(n.language)}</dd>
            </div>
            <div>
              <dt className="eyebrow">Tags</dt>
              <dd className="font-semibold">{n.tags.join(', ') || '—'}</dd>
            </div>
          </dl>
          <h2 className="mb-3 mt-8 text-xl font-extrabold">File</h2>
          {original ? (
            <>
              <p className="mb-2 text-sm text-ink-70">
                {original.originalName} · {original.sizeBytes ? formatBytes(original.sizeBytes) : ''} {original.pageCount ? `· ${original.pageCount} pages` : ''} · SHA-256 {original.sha256?.slice(0, 12)}…
              </p>
              {n.reviewUrl && original.mimeType === 'application/pdf' ? (
                <iframe title="Note file" src={n.reviewUrl} className="h-[75vh] w-full rounded-lg border-2 border-ink bg-white" />
              ) : (
                n.reviewUrl && (
                  <a href={n.reviewUrl} className="btn btn-outline">
                    Download file to review
                  </a>
                )
              )}
            </>
          ) : (
            <p className="text-sm text-ink-70">No verified file.</p>
          )}
        </div>
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="mx-auto w-40">
            <Cover note={coverOf(n)} />
          </div>
          <div className="card p-4 text-sm">
            <p className="font-semibold">{n.authorDetail.profile?.fullName}</p>
            <p className="text-ink-70">{n.authorDetail.email}</p>
            <p className="text-ink-70">
              {n.authorDetail.profile?.university?.name} {n.authorDetail.profile?.studentId && `· ${n.authorDetail.profile.studentId}`}
            </p>
            <p className="text-ink-70">Member since {formatDate(n.authorDetail.createdAt)}</p>
          </div>
          {n.reports.length > 0 && (
            <div className="card p-4 text-sm">
              <p className="font-semibold">Reports ({n.reports.length})</p>
              <ul className="mt-2 space-y-1">
                {n.reports.map((r) => (
                  <li key={r.id}>
                    <span className="chip chip-coral">{r.reason}</span> {r.details} <span className="text-xs text-ink-70">({r.status.toLowerCase()})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="card space-y-3 p-4">
            <p className="font-semibold">Decision</p>
            <p className="text-xs text-ink-70">Check: original work, no lecturer slides or textbook scans, matches the course and description, readable.</p>
            <FormError message={error} />
            {n.status === 'PENDING' && (
              <button type="button" className="btn btn-primary w-full" disabled={busy || !original} onClick={() => act(`/admin/notes/${n.id}/approve`, {}, 'Approved and published.')}>
                Approve and publish
              </button>
            )}
            <label htmlFor="reason" className="label">
              Reason (sent to the author)
            </label>
            <textarea id="reason" className="input min-h-[90px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What needs to change?" />
            {n.status === 'PENDING' && (
              <button type="button" className="btn btn-outline w-full" disabled={busy || reason.trim().length < 10} onClick={() => act(`/admin/notes/${n.id}/reject`, { reason }, 'Sent back to the author.')}>
                Request changes
              </button>
            )}
            {n.status !== 'ARCHIVED' && (
              <button type="button" className="btn btn-dark w-full" disabled={busy || reason.trim().length < 10} onClick={() => act(`/admin/notes/${n.id}/archive`, { reason }, 'Note removed from the marketplace.')}>
                Remove from marketplace
              </button>
            )}
            <Link to={`/note/${n.id}`} className="link block text-sm">
              Open public page
            </Link>
          </div>
        </aside>
      </div>
    </main>
  );
}

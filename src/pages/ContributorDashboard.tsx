import { useState } from 'react';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { formatCount, formatDate, formatRp, timeAgo } from '../lib/format';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { NoteCardData } from '../types';

interface ContributorData {
  counts: { total: number; published: number; pending: number; rejected: number; drafts: number };
  downloads: { total: number; last30Days: number };
  sales: { count: number; gross: number; earnings: number };
  notes: (NoteCardData & { salesCount: number; favoriteCount: number })[];
  activity: { type: 'download' | 'purchase' | 'review'; at: string; note: { id: string; title: string }; detail: string | number }[];
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="eyebrow">{label}</p>
      <p className="mt-1 font-display text-3xl font-extrabold">{value}</p>
      {hint && <p className="text-xs text-ink-70">{hint}</p>}
    </div>
  );
}

export function ContributorDashboard() {
  const q = useQuery('dash-contributor', () => api.get<ContributorData>('/dashboard/contributor'));
  const [filter, setFilter] = useState<string>('ALL');
  const toast = useToast();
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok);
      q.reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Action failed.', 'error');
    }
  };
  if (q.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (q.error || !q.data) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={q.error} onRetry={q.reload} /></main>;
  const d = q.data;
  const notes = filter === 'ALL' ? d.notes : d.notes.filter((n) => n.status === filter);

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <PageHeader
        eyebrow="Contributor"
        title="Your notes"
        action={
          <Link to="/upload" className="btn btn-primary">
            <Icon name="plus" size={18} /> Upload a note
          </Link>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Published" value={d.counts.published} hint={`${d.counts.pending} pending · ${d.counts.rejected} need changes`} />
        <Stat label="Downloads" value={formatCount(d.downloads.total)} hint={`${d.downloads.last30Days} in the last 30 days`} />
        <Stat label="Sales" value={d.sales.count} hint={`${formatRp(d.sales.gross)} gross`} />
        <Stat label="Your earnings" value={formatRp(d.sales.earnings)} hint="From confirmed note sales, after the platform fee" />
      </div>

      <section className="mt-10" aria-labelledby="notes-h">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="notes-h" className="text-2xl font-extrabold">
            All notes
          </h2>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
            {['ALL', 'APPROVED', 'PENDING', 'REJECTED', 'DRAFT'].map((s) => (
              <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)} className={`btn btn-sm ${filter === s ? 'btn-dark' : 'btn-outline'}`}>
                {s === 'ALL' ? 'All' : s.charAt(0) + s.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>
        {d.notes.length === 0 ? (
          <EmptyState title="You have not uploaded any notes yet" icon="upload" action={<Link to="/upload" className="btn btn-primary">Upload your first note</Link>} />
        ) : notes.length === 0 ? (
          <p className="text-sm text-ink-70">No notes with this status.</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-ink/15 text-xs uppercase tracking-wide text-ink-70">
                <tr>
                  <th className="p-3">Note</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Access</th>
                  <th className="p-3">Downloads</th>
                  <th className="p-3">Sales</th>
                  <th className="p-3">Updated</th>
                  <th className="p-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {notes.map((n) => (
                  <tr key={n.id} className="border-b border-ink/10 align-top last:border-0">
                    <td className="p-3">
                      <Link to={`/note/${n.id}`} className="font-semibold underline decoration-ink/30">
                        {n.title}
                      </Link>
                      <p className="text-xs text-ink-70">{n.course.code}</p>
                      {n.status === 'REJECTED' && n.rejectionReason && <p className="mt-1 text-xs text-[#9C2D1B]">Feedback: {n.rejectionReason}</p>}
                    </td>
                    <td className="p-3">
                      <StatusBadge status={n.status} />
                    </td>
                    <td className="p-3 whitespace-nowrap">{n.accessType === 'FREE' ? 'Free' : formatRp(n.price)}</td>
                    <td className="p-3">{n.downloadCount}</td>
                    <td className="p-3">{n.salesCount}</td>
                    <td className="p-3 whitespace-nowrap">{formatDate(n.updatedAt)}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Link to={`/upload/${n.id}`} className="btn btn-outline btn-sm">
                          Edit
                        </Link>
                        {(n.status === 'DRAFT' || n.status === 'REJECTED') && (
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => act(() => api.post(`/notes/${n.id}/submit`, { confirmRights: true }), 'Submitted for review.')}>
                            Submit
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-label={`Delete ${n.title}`}
                          onClick={() => window.confirm(`Delete “${n.title}”? Students who bought it keep access.`) && act(() => api.del(`/notes/${n.id}`), 'Note deleted.')}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-10" aria-labelledby="act-h">
        <h2 id="act-h" className="mb-3 text-2xl font-extrabold">
          Recent activity
        </h2>
        {d.activity.length === 0 ? (
          <p className="text-sm text-ink-70">Downloads, sales and reviews of your notes will appear here.</p>
        ) : (
          <ul className="card divide-y divide-ink/10">
            {d.activity.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span>
                  {a.type === 'download' ? 'Someone downloaded' : a.type === 'purchase' ? 'Someone bought' : `New ${a.detail}★ review on`}{' '}
                  <Link to={`/note/${a.note.id}`} className="font-semibold underline">
                    {a.note.title}
                  </Link>
                  {a.type === 'purchase' && <> · you earned {formatRp(Number(a.detail))}</>}
                </span>
                <span className="text-xs text-ink-70">{timeAgo(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

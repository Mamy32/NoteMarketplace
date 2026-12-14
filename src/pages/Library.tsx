import { NoteGrid } from '../components/NoteCard';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination } from '../components/ui';
import { api } from '../lib/api';
import { Link, buildQuery, replaceRoute, useRoute } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { NoteCardData } from '../types';

const TABS = [
  { id: 'favorites', label: 'Favorites', path: '/favorites', empty: 'Tap the bookmark on any note to save it here.' },
  { id: 'downloads', label: 'Downloads', path: '/users/me/downloads', empty: 'Notes you download appear here.' },
  { id: 'purchases', label: 'Purchased', path: '/users/me/purchases', empty: 'Premium notes you buy appear here.' },
  { id: 'history', label: 'Recently viewed', path: '/users/me/history', empty: 'Notes you open appear here.' },
] as const;

export function Library() {
  const { query } = useRoute();
  const tab = TABS.find((t) => t.id === query.get('tab')) ?? TABS[0];
  const page = Number(query.get('page') ?? 1) || 1;
  const q = useQuery(`library-${tab.id}-${page}`, () => api.page<{ note: NoteCardData }>(`${tab.path}?page=${page}&pageSize=12`));
  // Downloads can repeat; show each note once.
  const notes = q.data ? [...new Map(q.data.data.map((x) => [x.note.id, x.note])).values()] : [];

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <PageHeader eyebrow="Your library" title="My Library" />
      <div role="tablist" aria-label="Library sections" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === tab.id} type="button" onClick={() => replaceRoute('/library' + buildQuery({ tab: t.id }))} className={`btn btn-sm ${t.id === tab.id ? 'btn-dark' : 'btn-outline'}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {q.loading ? (
          <LoadingBlock />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={q.reload} />
        ) : notes.length === 0 ? (
          <EmptyState title={`No ${tab.label.toLowerCase()} yet`} icon="library" action={<Link to="/explore" className="btn btn-primary">Explore notes</Link>}>
            {tab.empty}
          </EmptyState>
        ) : (
          <>
            <NoteGrid notes={notes} />
            <Pagination page={q.data!.meta.page} totalPages={q.data!.meta.totalPages} onPage={(p) => replaceRoute('/library' + buildQuery({ tab: tab.id, page: String(p) }))} />
          </>
        )}
      </div>
    </main>
  );
}

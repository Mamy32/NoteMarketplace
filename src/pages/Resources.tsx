import { useState } from 'react';
import { Icon } from '../components/Icon';
import { ResourceGrid } from '../components/ResourceCard';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination } from '../components/ui';
import { api, qs } from '../lib/api';
import { buildQuery, replaceRoute, useRoute } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { Category, ResourceData } from '../types';

const TYPES = [
  ['TEXTBOOK', 'Open textbooks'],
  ['COURSE', 'Open courses'],
  ['VIDEO_LECTURES', 'Video lectures'],
];

export function Resources() {
  const { query } = useRoute();
  const f = { q: query.get('q') ?? '', category: query.get('category') ?? '', subject: query.get('subject') ?? '', type: query.get('type') ?? '', page: query.get('page') ?? '' };
  const [qInput, setQInput] = useState(f.q);
  const cats = useQuery('categories', () => api.get<Category[]>('/categories'));
  const list = useQuery(`resources-${JSON.stringify(f)}`, () => api.page<ResourceData>(`/resources${qs({ ...f, pageSize: 24 })}`));
  const update = (patch: Partial<typeof f>) => replaceRoute('/resources' + buildQuery({ ...f, page: '', ...patch }));
  const category = cats.data?.find((c) => c.slug === f.category);

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <PageHeader eyebrow="Free and openly licensed" title="Open educational resources">
        Textbooks and courses from OpenStax, MIT OpenCourseWare, Harvard CS50 and other open publishers. BombaNotes links to the original; every link is checked before it is shown.
      </PageHeader>
      <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_200px_200px_180px]">
        <form role="search" onSubmit={(e) => (e.preventDefault(), update({ q: qInput.trim() }))} className="relative">
          <label htmlFor="res-q" className="sr-only">
            Search resources
          </label>
          <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-70" />
          <input id="res-q" type="search" className="input pl-10" placeholder="Search title, author, subject" value={qInput} onChange={(e) => setQInput(e.target.value)} onBlur={() => qInput !== f.q && update({ q: qInput.trim() })} />
        </form>
        <select aria-label="Category" className="input" value={f.category} onChange={(e) => update({ category: e.target.value, subject: '' })}>
          <option value="">All categories</option>
          {cats.data?.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Subject" className="input" value={f.subject} onChange={(e) => update({ subject: e.target.value })}>
          <option value="">All subjects</option>
          {(category ? category.subjects : (cats.data ?? []).flatMap((c) => c.subjects)).map((s) => (
            <option key={s.id} value={s.slug}>
              {s.name}
            </option>
          ))}
        </select>
        <select aria-label="Type" className="input" value={f.type} onChange={(e) => update({ type: e.target.value })}>
          <option value="">All types</option>
          {TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {list.loading ? (
        <LoadingBlock />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : list.data!.data.length === 0 ? (
        <EmptyState title="No verified resources match" icon="link">
          Resources only appear after their links pass verification. Try another subject.
        </EmptyState>
      ) : (
        <>
          <p className="mb-3 text-sm font-semibold" role="status">
            {list.data!.meta.total} {list.data!.meta.total === 1 ? 'resource' : 'resources'}
          </p>
          <ResourceGrid items={list.data!.data} />
          <Pagination page={list.data!.meta.page} totalPages={list.data!.meta.totalPages} onPage={(p) => update({ page: String(p) })} />
        </>
      )}
    </main>
  );
}

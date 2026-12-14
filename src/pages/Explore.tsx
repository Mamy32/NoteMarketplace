import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { NoteGrid } from '../components/NoteCard';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination } from '../components/ui';
import { LANGUAGES } from '../config';
import { api, qs } from '../lib/api';
import { Link, buildQuery, replaceRoute, useRoute } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { Category, Course, NoteCardData, University } from '../types';

const SORTS = [
  { id: 'relevance', label: 'Most relevant' },
  { id: 'newest', label: 'Newest' },
  { id: 'popular', label: 'Most downloaded' },
  { id: 'rating', label: 'Highest rated' },
];
const KEYS = ['q', 'category', 'subject', 'courseId', 'universityId', 'semester', 'language', 'access', 'sort', 'page'] as const;
type Filters = Record<(typeof KEYS)[number], string>;

export function Explore() {
  const { query } = useRoute();
  const f = Object.fromEntries(KEYS.map((k) => [k, query.get(k) ?? ''])) as Filters;
  const [qInput, setQInput] = useState(f.q);
  const [showFilters, setShowFilters] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const cats = useQuery('categories', () => api.get<Category[]>('/categories'));
  const unis = useQuery('universities', () => api.get<University[]>('/universities'));
  const category = cats.data?.find((c) => c.slug === f.category);
  const courses = useQuery(`courses-${category?.id ?? 'all'}`, () => api.page<Course>(`/courses${qs({ categoryId: category?.id, pageSize: 200 })}`));

  const update = (patch: Partial<Filters>) => {
    const next = { ...f, ...patch };
    if (patch.category !== undefined && patch.category !== f.category) Object.assign(next, { subject: '', courseId: '' });
    if (!('page' in patch)) next.page = '';
    replaceRoute('/explore' + buildQuery(Object.fromEntries(KEYS.map((k) => [k, next[k] || undefined]))));
  };

  // Debounce typing into the search box.
  useEffect(() => {
    if (qInput === f.q) return;
    const t = setTimeout(() => update({ q: qInput.trim() }), 350);
    return () => clearTimeout(t);
  }, [qInput]); // eslint-disable-line react-hooks/exhaustive-deps

  const listKey = KEYS.map((k) => f[k]).join('|');
  const notes = useQuery(`notes-${listKey}`, () => api.page<NoteCardData>(`/notes${qs({ ...f, pageSize: 24 })}`));
  const active = [f.q, f.category, f.subject, f.courseId, f.universityId, f.semester, f.language, f.access].filter(Boolean).length;

  const select = (id: string, label: string, value: string, onChange: (v: string) => void, options: { value: string; label: string }[], any: string) => (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{any}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  const panel = (
    <div className="space-y-4">
      {select('f-cat', 'Category', f.category, (v) => update({ category: v }), (cats.data ?? []).map((c) => ({ value: c.slug, label: c.name })), 'All categories')}
      {select('f-subject', 'Subject', f.subject, (v) => update({ subject: v }), (category ? category.subjects : (cats.data ?? []).flatMap((c) => c.subjects)).map((s) => ({ value: s.slug, label: s.name })), 'All subjects')}
      {select('f-course', 'Course', f.courseId, (v) => update({ courseId: v }), (courses.data?.data ?? []).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })), 'All courses')}
      {select('f-uni', 'University', f.universityId, (v) => update({ universityId: v }), (unis.data ?? []).map((u) => ({ value: u.id, label: u.name })), 'All universities')}
      {select('f-sem', 'Semester', f.semester, (v) => update({ semester: v }), Array.from({ length: 8 }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` })), 'Any semester')}
      {select('f-lang', 'Language', f.language, (v) => update({ language: v }), LANGUAGES.map((l) => ({ value: l.id, label: l.label })), 'Any language')}
      <fieldset>
        <legend className="label">Access</legend>
        <div className="grid grid-cols-3 gap-1.5">
          {[
            ['', 'All'],
            ['free', 'Free'],
            ['premium', 'Premium'],
          ].map(([v, l]) => (
            <label
              key={l}
              className={`flex min-h-[40px] cursor-pointer items-center justify-center rounded-lg border-2 text-[13px] font-semibold transition focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${
                f.access === v ? 'border-ink bg-ink text-paper' : 'border-ink/25 bg-white hover:border-ink'
              }`}
            >
              <input type="radio" name="access" value={v} checked={f.access === v} onChange={() => update({ access: v! })} className="sr-only" />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      <button type="button" className="btn btn-outline w-full" disabled={active === 0} onClick={() => (setQInput(''), replaceRoute('/explore'))}>
        Clear filters
      </button>
    </div>
  );

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <PageHeader eyebrow="Marketplace" title={category ? category.name : 'Explore notes'}>
        Student-written notes that passed review. Search by title, course code, subject or tag.
      </PageHeader>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-8">
        <aside aria-label="Filters" className="lg:sticky lg:top-24 lg:self-start">
          <div className="mb-3 lg:hidden">
            <button type="button" className="btn btn-outline w-full justify-between" aria-expanded={showFilters} aria-controls="filter-panel" onClick={() => setShowFilters((v) => !v)}>
              <span className="inline-flex items-center gap-2">
                <Icon name="sliders" size={18} /> Filters{active > 0 ? ` (${active})` : ''}
              </span>
              <Icon name="chevronDown" size={18} className={showFilters ? 'rotate-180' : ''} />
            </button>
          </div>
          <div id="filter-panel" className={`card p-4 ${showFilters ? 'block' : 'hidden'} lg:block`}>
            {panel}
          </div>
        </aside>
        <section aria-label="Results">
          <form role="search" onSubmit={(e) => (e.preventDefault(), update({ q: qInput.trim() }))} className="relative">
            <label htmlFor="explore-q" className="sr-only">
              Search notes
            </label>
            <Icon name="search" size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-70" />
            <input id="explore-q" ref={searchRef} type="search" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search notes, e.g. COMP6799 or normalization" className="input h-12 pl-11 text-base" />
          </form>
          <div className="mb-4 mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold" role="status" aria-live="polite">
              {notes.data ? `${notes.data.meta.total} ${notes.data.meta.total === 1 ? 'note' : 'notes'}` : ' '}
              {f.q && <span className="font-normal text-ink-70"> for “{f.q}”</span>}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="sort" className="text-sm text-ink-70">
                Sort by
              </label>
              <select id="sort" className="input !w-auto py-2 text-sm" value={f.sort || (f.q ? 'relevance' : 'newest')} onChange={(e) => update({ sort: e.target.value })}>
                {SORTS.filter((s) => s.id !== 'relevance' || f.q).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {notes.loading ? (
            <LoadingBlock label="Loading notes…" />
          ) : notes.error ? (
            <ErrorState error={notes.error} onRetry={notes.reload} />
          ) : notes.data && notes.data.data.length > 0 ? (
            <>
              <NoteGrid notes={notes.data.data} />
              <Pagination page={notes.data.meta.page} totalPages={notes.data.meta.totalPages} onPage={(p) => update({ page: String(p) })} />
            </>
          ) : (
            <EmptyState
              title={active ? 'No notes match these filters' : 'No notes have been published yet'}
              icon="search"
              action={
                <>
                  {active > 0 && (
                    <button type="button" className="btn btn-primary" onClick={() => (setQInput(''), replaceRoute('/explore'))}>
                      Clear filters
                    </button>
                  )}
                  <Link to="/resources" className="btn btn-outline">
                    Browse open resources
                  </Link>
                  <Link to="/upload" className="btn btn-outline">
                    Upload your notes
                  </Link>
                </>
              }
            >
              Student notes appear here after review. Free open textbooks and courses are available in Resources.
            </EmptyState>
          )}
        </section>
      </div>
    </main>
  );
}

import { MotifIcon, motifForSubject } from '../components/Cover';
import { ErrorState, LoadingBlock, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { Category } from '../types';

export function Categories() {
  const q = useQuery('categories', () => api.get<Category[]>('/categories'));
  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <PageHeader eyebrow="Browse" title="Categories and subjects">
        Counts show approved student notes and verified open resources.
      </PageHeader>
      {q.loading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.reload} />
      ) : (
        <div className="space-y-10">
          {q.data!.map((c) => (
            <section key={c.id} aria-labelledby={`cat-${c.slug}`}>
              <h2 id={`cat-${c.slug}`} className="text-2xl font-extrabold">
                {c.name}
              </h2>
              {c.description && <p className="mt-1 text-sm text-ink-70">{c.description}</p>}
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {c.subjects.map((s, i) => (
                  <li key={s.id}>
                    <Link to={`/subjects/${s.slug}`} className="card flex items-center gap-3 p-3 transition hover:-translate-y-0.5 hover:shadow-lift">
                      <span className="inline-flex h-12 w-16 shrink-0 items-center justify-center rounded-lg bg-paper-2">
                        <MotifIcon cat={motifForSubject(s.slug)} palette={i % 5 === 4 ? 0 : i % 5} className="w-12" />
                      </span>
                      <span>
                        <span className="block font-bold leading-snug">{s.name}</span>
                        <span className="text-[13px] text-ink-70">
                          {s.noteCount} {s.noteCount === 1 ? 'note' : 'notes'} · {s.resourceCount} {s.resourceCount === 1 ? 'resource' : 'resources'}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

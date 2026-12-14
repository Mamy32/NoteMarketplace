import { useState } from 'react';
import { Icon } from '../components/Icon';
import { NoteGrid } from '../components/NoteCard';
import { ResourceGrid } from '../components/ResourceCard';
import { Breadcrumbs, EmptyState, ErrorState, LoadingBlock, PageHeader } from '../components/ui';
import { useToast } from '../components/Toast';
import { api, ApiError, qs } from '../lib/api';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { Course, NoteCardData, ResourceData } from '../types';
import { NotFound } from './NotFound';

export function Courses() {
  const [q, setQ] = useState('');
  const list = useQuery(`courses-${q}`, () => api.page<Course>(`/courses${qs({ q, pageSize: 200 })}`));
  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <PageHeader eyebrow="Browse" title="Courses" action={<Link to="/categories" className="btn btn-outline">Browse by subject</Link>}>
        Course codes are from the university curriculum. Open a course to see its notes and open resources.
      </PageHeader>
      <div className="relative mb-6 max-w-md">
        <label htmlFor="course-q" className="sr-only">
          Search courses
        </label>
        <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-70" />
        <input id="course-q" type="search" className="input pl-10" placeholder="Course code or name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.loading ? (
        <LoadingBlock />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : list.data!.data.length === 0 ? (
        <EmptyState title="No courses found" icon="search">
          Try another code or name.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.data!.data.map((c) => (
            <li key={c.id}>
              <Link to={`/courses/${c.id}`} className="card block h-full p-4 transition hover:-translate-y-0.5 hover:shadow-lift">
                <p className="font-mono text-[12px] uppercase tracking-wider text-ink-70">
                  {c.code} · {c.university.shortName ?? c.university.name}
                  {c.suggestedSemester ? ` · Sem ${c.suggestedSemester}` : ''}
                </p>
                <p className="mt-1 font-bold leading-snug">{c.name}</p>
                <p className="mt-2 text-[13px] text-ink-70">
                  {c.noteCount} {c.noteCount === 1 ? 'note' : 'notes'} · {c.resourceCount} {c.resourceCount === 1 ? 'resource' : 'resources'}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

interface CourseDetail extends Course {
  description: string | null;
  faculty: { id: string; name: string } | null;
  enrolledCount: number;
}

export function CoursePage({ id }: { id: string }) {
  const course = useQuery(`course-${id}`, () => api.get<CourseDetail>(`/courses/${id}`));
  const notes = useQuery(`course-notes-${id}`, () => api.page<NoteCardData>(`/notes?courseId=${id}&pageSize=12&sort=popular`));
  const resources = useQuery(`course-res-${id}`, () => api.page<ResourceData>(`/resources?courseId=${id}&pageSize=12`));
  const enrolled = useQuery(`enrolled`, () => api.get<{ course: { id: string } }[]>('/users/me/enrollments'));
  const toast = useToast();
  const isEnrolled = enrolled.data?.some((e) => e.course.id === id);
  const toggle = async () => {
    const ids = (enrolled.data ?? []).map((e) => e.course.id);
    try {
      await api.put('/users/me/enrollments', { courseIds: isEnrolled ? ids.filter((x) => x !== id) : [...ids, id] });
      enrolled.reload();
      toast(isEnrolled ? 'Removed from your courses.' : 'Added to your courses. Recommendations will use it.');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not update courses.', 'error');
    }
  };
  if (course.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (course.error?.status === 404) return <NotFound />;
  if (course.error) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={course.error} onRetry={course.reload} /></main>;
  const c = course.data!;
  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Courses', to: '/courses' }, { label: c.code }]} />
      <PageHeader
        eyebrow={`${c.code} · ${c.university.name}${c.faculty ? ` · ${c.faculty.name}` : ''}`}
        title={c.name}
        action={
          enrolled.data && (
            <button type="button" className={`btn ${isEnrolled ? 'btn-outline' : 'btn-primary'}`} onClick={toggle}>
              {isEnrolled ? 'Remove from my courses' : 'Add to my courses'}
            </button>
          )
        }
      >
        {c.subjects.map((s, i) => (
          <span key={s.id}>
            {i > 0 && ', '}
            <Link to={`/subjects/${s.slug}`} className="underline">
              {s.name}
            </Link>
          </span>
        ))}
      </PageHeader>
      <section className="mt-6" aria-labelledby="cn">
        <h2 id="cn" className="mb-4 text-2xl font-extrabold">
          Student notes
        </h2>
        {notes.loading ? <LoadingBlock /> : notes.error ? <ErrorState error={notes.error} onRetry={notes.reload} /> : notes.data!.data.length ? <NoteGrid notes={notes.data!.data} /> : (
          <EmptyState title="No notes for this course yet" icon="book" action={<Link to="/upload" className="btn btn-primary">Upload notes for {c.code}</Link>} />
        )}
      </section>
      <section className="mt-12" aria-labelledby="cr">
        <h2 id="cr" className="mb-4 text-2xl font-extrabold">
          Open resources
        </h2>
        {resources.loading ? <LoadingBlock /> : resources.error ? <ErrorState error={resources.error} onRetry={resources.reload} /> : resources.data!.data.length ? <ResourceGrid items={resources.data!.data} /> : (
          <EmptyState title="No verified open resources linked yet" icon="link" />
        )}
      </section>
    </main>
  );
}

interface SubjectDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: { name: string; slug: string };
  noteCount: number;
  resourceCount: number;
  courses: { id: string; code: string; name: string; noteCount: number; university: { shortName: string | null; name: string } }[];
}

export function SubjectPage({ slug }: { slug: string }) {
  const s = useQuery(`subject-${slug}`, () => api.get<SubjectDetail>(`/subjects/${slug}`));
  const notes = useQuery(`subject-notes-${slug}`, () => api.page<NoteCardData>(`/notes?subject=${slug}&pageSize=12&sort=popular`));
  const resources = useQuery(`subject-res-${slug}`, () => api.page<ResourceData>(`/resources?subject=${slug}&pageSize=24`));
  if (s.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (s.error?.status === 404) return <NotFound />;
  if (s.error) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={s.error} onRetry={s.reload} /></main>;
  const d = s.data!;
  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Categories', to: '/categories' }, { label: d.category.name, to: `/explore?category=${d.category.slug}` }, { label: d.name }]} />
      <PageHeader eyebrow={d.category.name} title={d.name}>
        {d.noteCount} approved {d.noteCount === 1 ? 'note' : 'notes'} · {d.resourceCount} verified open {d.resourceCount === 1 ? 'resource' : 'resources'}
      </PageHeader>
      {d.courses.length > 0 && (
        <ul className="mb-8 flex flex-wrap gap-2">
          {d.courses.map((c) => (
            <li key={c.id}>
              <Link to={`/courses/${c.id}`} className="chip chip-plain hover:bg-ink-20">
                {c.code} {c.name} · {c.university.shortName ?? c.university.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <section aria-labelledby="sn">
        <h2 id="sn" className="mb-4 text-2xl font-extrabold">
          Student notes
        </h2>
        {notes.loading ? <LoadingBlock /> : notes.error ? <ErrorState error={notes.error} onRetry={notes.reload} /> : notes.data!.data.length ? <NoteGrid notes={notes.data!.data} /> : (
          <EmptyState title={`No notes for ${d.name} yet`} icon="book" action={<Link to="/upload" className="btn btn-primary">Share yours</Link>} />
        )}
      </section>
      <section className="mt-12" aria-labelledby="sr">
        <h2 id="sr" className="mb-4 text-2xl font-extrabold">
          Open resources
        </h2>
        {resources.loading ? <LoadingBlock /> : resources.error ? <ErrorState error={resources.error} onRetry={resources.reload} /> : resources.data!.data.length ? <ResourceGrid items={resources.data!.data} /> : (
          <EmptyState title="No verified open resources for this subject yet" icon="link" />
        )}
      </section>
    </main>
  );
}

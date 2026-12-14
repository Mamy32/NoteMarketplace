import { useState, type FormEvent } from 'react';
import { AcquireAction } from '../components/AcquireAction';
import { BookmarkButton } from '../components/BookmarkButton';
import { Cover, coverOf } from '../components/Cover';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { Avatar, Breadcrumbs, ErrorState, Field, FormError, LoadingBlock, Pagination, Rating, StatusBadge } from '../components/ui';
import { languageLabel } from '../config';
import { api, ApiError } from '../lib/api';
import { formatBytes, formatCount, formatDate, timeAgo } from '../lib/format';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { NoteDetailData, Review } from '../types';
import { NotFound } from './NotFound';

function Preview({ note }: { note: NoteDetailData }) {
  const [show, setShow] = useState(false);
  const q = useQuery(show ? `preview-${note.id}` : null, () => api.get<{ url: string; pages: number }>(`/notes/${note.id}/preview`));
  if (!note.preview.available) {
    return (
      <p className="rounded-lg border-2 border-dashed border-ink/25 bg-white/60 p-4 text-sm text-ink-70">
        {note.fileType && note.fileType !== 'PDF' ? `Previews are generated for PDF notes only. This note is a ${note.fileType} file.` : 'This note is too short to preview without giving it away.'}
      </p>
    );
  }
  if (!show)
    return (
      <button type="button" className="btn btn-outline" onClick={() => setShow(true)}>
        <Icon name="eye" size={18} /> Show the first {note.preview.pages} {note.preview.pages === 1 ? 'page' : 'pages'}
      </button>
    );
  if (q.loading) return <LoadingBlock label="Preparing preview…" />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.reload} />;
  return (
    <div>
      <iframe title={`Preview of ${note.title}`} src={q.data!.url} className="h-[70vh] w-full rounded-lg border-2 border-ink bg-white" />
      <a href={q.data!.url} target="_blank" rel="noopener noreferrer" className="link mt-2 inline-block text-sm">
        Open preview in a new tab
      </a>
    </div>
  );
}

function Reviews({ note, onChange }: { note: NoteDetailData; onChange: () => void }) {
  const [page, setPage] = useState(1);
  const list = useQuery(`reviews-${note.id}-${page}-${note.ratingCount}`, () => api.page<Review>(`/notes/${note.id}/reviews?page=${page}&pageSize=5`));
  const [rating, setRating] = useState(note.viewer.myReview?.rating ?? 0);
  const [comment, setComment] = useState(note.viewer.myReview?.comment ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rating) return setError('Choose a rating from 1 to 5.');
    setBusy(true);
    setError(null);
    try {
      await api.put(`/notes/${note.id}/reviews`, { rating, comment: comment.trim() || null });
      toast('Thanks, your review is saved.');
      onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the review.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="reviews-h">
      <h2 id="reviews-h" className="text-2xl font-extrabold">
        Reviews
      </h2>
      <p className="mt-1 text-sm text-ink-70">Only students who downloaded or bought this note can review it.</p>
      {note.viewer.canReview && (
        <form onSubmit={submit} className="card mt-4 space-y-3 p-4">
          <FormError message={error} />
          <fieldset>
            <legend className="label">{note.viewer.myReview ? 'Update your rating' : 'Your rating'}</legend>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={rating === n} onClick={() => setRating(n)} className="rounded p-1 hover:bg-sun-soft">
                  <Icon name="star" size={24} filled={n <= rating} className={n <= rating ? 'text-[#E8A317]' : 'text-ink-50'} />
                </button>
              ))}
            </div>
          </fieldset>
          <Field label="Comment (optional)">{(p) => <textarea {...p} className="input min-h-[80px]" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />} Save review
          </button>
        </form>
      )}
      <div className="mt-4">
        {list.loading ? (
          <LoadingBlock />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.data!.data.length === 0 ? (
          <p className="text-sm text-ink-70">No reviews yet.</p>
        ) : (
          <>
            <ul className="space-y-3">
              {list.data!.data.map((r) => (
                <li key={r.id} className="card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Rating rating={r.rating} count={1} />
                    <span className="text-xs text-ink-70">
                      {r.author} · {timeAgo(r.createdAt)} · <span className="chip chip-mint">Verified</span>
                    </span>
                  </div>
                  {r.comment && <p className="mt-2 text-[14px] leading-relaxed">{r.comment}</p>}
                </li>
              ))}
            </ul>
            <Pagination page={list.data!.meta.page} totalPages={list.data!.meta.totalPages} onPage={setPage} />
          </>
        )}
      </div>
    </section>
  );
}

function ReportButton({ noteId }: { noteId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('COPYRIGHT');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/notes/${noteId}/reports`, { reason, details: details.trim() || undefined });
      toast('Report sent. Our team will review it.');
      setOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the report.');
    }
  };
  if (!open)
    return (
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
        <Icon name="flag" size={16} /> Report this note
      </button>
    );
  return (
    <form onSubmit={submit} className="card mt-2 space-y-3 p-4">
      <FormError message={error} />
      <Field label="Reason">
        {(p) => (
          <select {...p} className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="COPYRIGHT">Copyright (e.g. lecturer slides, textbook pages)</option>
            <option value="PLAGIARISM">Plagiarism</option>
            <option value="INACCURATE">Inaccurate content</option>
            <option value="INAPPROPRIATE">Inappropriate content</option>
            <option value="SPAM">Spam</option>
            <option value="OTHER">Other</option>
          </select>
        )}
      </Field>
      <Field label="Details (optional)">{(p) => <textarea {...p} className="input min-h-[70px]" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />}</Field>
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary btn-sm">
          Send report
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function NoteDetail({ id }: { id: string }) {
  const q = useQuery(`note-${id}`, () => api.get<NoteDetailData>(`/notes/${id}`));
  if (q.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (q.error?.status === 404) return <NotFound />;
  if (q.error || !q.data) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={q.error} onRetry={q.reload} /></main>;
  const note = q.data;
  const v = note.viewer;

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Explore', to: '/explore' }, { label: note.subject.name, to: `/subjects/${note.subject.slug}` }, { label: note.title }]} />
      {(v.isAuthor || v.isAdmin) && note.status !== 'APPROVED' && (
        <div role="status" className="mb-6 flex items-start gap-3 rounded-lg border-2 border-ink bg-sun-soft p-4 text-sm">
          <Icon name="info" size={20} className="mt-0.5 shrink-0" />
          <div>
            <p>
              <StatusBadge status={note.status} /> Only you{v.isAdmin && !v.isAuthor ? ' (admin)' : ''} can see this note right now.
            </p>
            {note.rejectionReason && <p className="mt-2">Reviewer feedback: {note.rejectionReason}</p>}
          </div>
        </div>
      )}
      {note.deleted && <p className="mb-6 rounded-lg border-2 border-ink bg-paper-2 p-4 text-sm">This note was removed from the marketplace. You keep access because you bought it.</p>}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="flex items-center justify-center rounded-2xl border-2 border-ink bg-paper-2 px-12 py-10" style={{ backgroundImage: 'radial-gradient(rgba(33,28,69,.09) 1px, transparent 1.2px)', backgroundSize: '14px 14px' }}>
            <div className="w-full max-w-[210px] -rotate-2" style={{ filter: 'drop-shadow(8px 10px 0 rgba(33,28,69,.2))' }}>
              <Cover note={coverOf(note)} />
            </div>
          </div>
        </div>
        <div>
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-ink-70">
            <Link to={`/courses/${note.course.id}`} className="hover:underline">
              {note.course.code} · {note.course.name}
            </Link>
          </p>
          <h1 className="mt-2 text-3xl font-extrabold leading-[1.1] sm:text-[38px]">{note.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-2.5">
              <Avatar name={note.author.fullName} size={36} tone={note.coverPalette} />
              <div className="leading-tight">
                <p className="text-sm font-semibold">{note.author.fullName}</p>
                <p className="text-xs text-ink-70">{[note.author.major, note.author.university].filter(Boolean).join(' · ') || 'Student contributor'}</p>
              </div>
            </div>
            <Rating rating={note.ratingAvg} count={note.ratingCount} size={16} />
            {note.downloadCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[13px] text-ink-70">
                <Icon name="download" size={15} /> {formatCount(note.downloadCount)} {note.downloadCount === 1 ? 'student' : 'students'} downloaded
              </span>
            )}
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-ink/15 py-5 text-sm sm:grid-cols-4">
            {[
              ['University', note.university.name],
              ['Semester', `Semester ${note.semester} · ${note.academicYear}`],
              ['Language', languageLabel(note.language)],
              ['File', note.file ? `${note.fileType ?? ''}${note.file.pageCount ? ` · ${note.file.pageCount} ${note.fileType === 'PPTX' ? 'slides' : 'pages'}` : ''}${note.file.sizeBytes ? ` · ${formatBytes(note.file.sizeBytes)}` : ''}` : 'No file yet'],
            ].map(([k, val]) => (
              <div key={k}>
                <dt className="eyebrow">{k}</dt>
                <dd className="mt-1 font-semibold leading-snug">{val}</dd>
              </div>
            ))}
          </dl>
          <section aria-label="Get this note" className="card mt-6 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <AcquireAction note={note} onDownloaded={q.reload} />
              <div className="flex flex-wrap gap-2">
                {!v.isAuthor && note.status === 'APPROVED' && <BookmarkButton noteId={note.id} title={note.title} initial={v.isFavorite} variant="labelled" />}
                {v.isAuthor && (
                  <Link to={`/upload/${note.id}`} className="btn btn-outline">
                    <Icon name="edit" size={18} /> Edit note
                  </Link>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>

      <div className="mt-12 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-12">
          <section aria-labelledby="desc">
            <h2 id="desc" className="text-2xl font-extrabold">
              About this note
            </h2>
            <p className="mt-3 max-w-2xl whitespace-pre-line text-[15px] leading-relaxed text-ink-90">{note.description}</p>
            {note.tags.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-1.5">
                {note.tags.map((t) => (
                  <li key={t}>
                    <Link to={`/explore?q=${encodeURIComponent(t)}`} className="chip chip-plain hover:bg-ink-20">
                      #{t}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {!v.access && (
            <section aria-labelledby="preview-h">
              <h2 id="preview-h" className="mb-4 text-2xl font-extrabold">
                Preview
              </h2>
              <Preview note={note} />
            </section>
          )}
          {note.status === 'APPROVED' && <Reviews note={note} onChange={q.reload} />}
        </div>
        <aside className="space-y-4">
          <div className="card p-4 text-[13px] text-ink-70">
            <p>
              <span className="font-semibold text-ink">Subject:</span>{' '}
              <Link to={`/subjects/${note.subject.slug}`} className="underline">
                {note.subject.name}
              </Link>
            </p>
            {note.faculty && (
              <p className="mt-1">
                <span className="font-semibold text-ink">Faculty:</span> {note.faculty.name}
              </p>
            )}
            {note.publishedAt && <p className="mt-1">Published {formatDate(note.publishedAt)}</p>}
            <Link to={`/explore?courseId=${note.course.id}`} className="link mt-3 inline-block text-sm">
              More notes for {note.course.code}
            </Link>
          </div>
          {!v.isAuthor && note.status === 'APPROVED' && <ReportButton noteId={note.id} />}
        </aside>
      </div>
    </main>
  );
}

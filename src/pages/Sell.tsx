import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Cover, PALETTES, motifForSubject } from '../components/Cover';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { Breadcrumbs, ErrorState, Field, FormError, LoadingBlock, PageHeader, StatusBadge } from '../components/ui';
import { LANGUAGES, MAX_UPLOAD_MB } from '../config';
import { api, ApiError, uploadToSignedUrl, type SignedUpload } from '../lib/api';
import { isContributor, useAuth } from '../lib/auth';
import { formatBytes } from '../lib/format';
import { Link, navigate } from '../lib/router';
import { checkFile, emptyNoteForm, parseTags, validateNoteForm, type NoteForm } from '../lib/sellValidation';
import { useQuery } from '../lib/useQuery';
import type { Course, NoteDetailData } from '../types';

function BecomeContributor() {
  const { setMe } = useAuth();
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const go = async () => {
    try {
      setMe(await api.post('/users/me/become-contributor', { acceptTerms: true }));
      toast('You are now a contributor.');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not update your account.');
    }
  };
  return (
    <main id="main" tabIndex={-1} className="container-page max-w-2xl py-10">
      <PageHeader eyebrow="Contributors" title="Share your own notes" />
      <div className="card space-y-4 p-6 text-[15px] leading-relaxed">
        <p>Contributors upload notes they wrote themselves. Every note is reviewed by the BombaNotes team before it appears in the marketplace.</p>
        <ul className="space-y-2 text-sm">
          {[
            'Upload only your own work: no lecturer slides, textbook scans or other students’ notes.',
            'Premium notes earn you the sale price minus the platform fee, shown on your dashboard.',
            'Notes reported for copyright or plagiarism can be removed.',
          ].map((x) => (
            <li key={x} className="flex gap-2">
              <Icon name="check" size={18} className="shrink-0 text-mint-dark" /> {x}
            </li>
          ))}
        </ul>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={accept} onChange={(e) => setAccept(e.target.checked)} />I agree to share only original work that I have the right to distribute.
        </label>
        <FormError message={error} />
        <button type="button" className="btn btn-primary" disabled={!accept} onClick={go}>
          Become a contributor
        </button>
      </div>
    </main>
  );
}

export function Sell({ editingId }: { editingId?: string }) {
  const { me } = useAuth();
  if (!isContributor(me)) return <BecomeContributor />;
  return <NoteEditor editingId={editingId} />;
}

type Phase = 'idle' | 'saving' | 'uploading' | 'verifying' | 'submitting';

function NoteEditor({ editingId }: { editingId?: string }) {
  const toast = useToast();
  const courses = useQuery('courses-all', () => api.page<Course>('/courses?pageSize=200'));
  const existing = useQuery(editingId ? `note-${editingId}` : null, () => api.get<NoteDetailData>(`/notes/${editingId}`));
  const [f, setF] = useState<NoteForm>(emptyNoteForm());
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [rights, setRights] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const n = existing.data;
    if (!n) return;
    setF({
      title: n.title,
      description: n.description,
      courseId: n.course.id,
      subjectId: n.subject.id,
      semester: String(n.semester),
      academicYear: n.academicYear,
      language: n.language,
      tags: n.tags.join(', '),
      accessType: n.accessType,
      price: n.accessType === 'PREMIUM' ? String(n.price) : '',
      coverPalette: n.coverPalette,
    });
  }, [existing.data]);

  const course = courses.data?.data.find((c) => c.id === f.courseId);
  const subjects = course?.subjects ?? [];
  useEffect(() => {
    if (course && !subjects.some((s) => s.id === f.subjectId)) setF((s) => ({ ...s, subjectId: subjects.length === 1 ? subjects[0]!.id : '' }));
  }, [course?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof NoteForm>(k: K, v: NoteForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const subjectSlug = subjects.find((s) => s.id === f.subjectId)?.slug ?? '';
  const preview = useMemo(
    () => ({ title: f.title || 'Your note title', courseCode: course?.code ?? 'CODE', courseName: course?.name ?? 'Course', palette: f.coverPalette, motif: motifForSubject(subjectSlug) }),
    [f.title, f.coverPalette, course, subjectSlug],
  );

  const pickFile = (fl: File | null) => {
    setFile(null);
    setFileError(null);
    if (!fl) return;
    const err = checkFile(fl);
    if (err) setFileError(err);
    else setFile(fl);
  };

  const save = async (submit: boolean) => {
    const e = validateNoteForm(f);
    const hasFile = Boolean(file || existing.data?.file);
    if (submit && !hasFile) e.file = 'Upload your note file before submitting.';
    if (submit && !rights) e.rights = 'Confirm that you wrote these notes and may share them.';
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length) return setFormError('Please fix the highlighted fields.');
    const body = {
      title: f.title.trim(),
      description: f.description.trim(),
      courseId: f.courseId,
      subjectId: f.subjectId,
      semester: Number(f.semester),
      academicYear: f.academicYear,
      language: f.language,
      tags: parseTags(f.tags),
      accessType: f.accessType,
      price: f.accessType === 'PREMIUM' ? Number(f.price) : 0,
      coverPalette: f.coverPalette,
    };
    let id = editingId;
    try {
      setPhase('saving');
      if (id) await api.patch(`/notes/${id}`, body);
      else id = (await api.post<{ id: string }>('/notes', body)).id;
      if (file) {
        setPhase('uploading');
        setProgress(0);
        const slot = await api.post<{ fileId: string; upload: SignedUpload }>(`/notes/${id}/files`, { fileName: file.name, mimeType: file.type, sizeBytes: file.size });
        await uploadToSignedUrl(slot.upload, file, setProgress);
        setPhase('verifying');
        await api.post(`/notes/${id}/files/${slot.fileId}/complete`);
      }
      const status = existing.data?.status;
      if (submit && (status === undefined || status === 'DRAFT' || status === 'REJECTED')) {
        setPhase('submitting');
        await api.post(`/notes/${id}/submit`, { confirmRights: true });
        toast('Submitted for review. We will notify you when it is checked.');
      } else {
        toast(status === 'APPROVED' || status === 'PENDING' ? 'Saved. Changes to a published note are reviewed again.' : 'Draft saved.');
      }
      navigate('/contributor');
    } catch (err) {
      if (err instanceof ApiError) {
        const fe = err.fieldErrors();
        setErrors(fe);
        setFormError(err.message);
        if (!editingId && id) navigate(`/upload/${id}`); // the draft exists now; keep editing it
      } else setFormError('Something went wrong. Please try again.');
    } finally {
      setPhase('idle');
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save(true);
  };

  if (courses.loading || existing.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (courses.error || existing.error) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={courses.error ?? existing.error} onRetry={() => (courses.reload(), existing.reload())} /></main>;
  const busy = phase !== 'idle';
  const status = existing.data?.status;

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <Breadcrumbs items={[{ label: 'Contributor dashboard', to: '/contributor' }, { label: editingId ? 'Edit note' : 'New note' }]} />
      <PageHeader eyebrow={editingId ? 'Edit note' : 'Upload'} title={editingId ? existing.data?.title ?? 'Edit note' : 'Share a new note'} action={status && <StatusBadge status={status} />}>
        PDF, DOCX or PPTX up to {MAX_UPLOAD_MB} MB. Files go straight to private storage and are checked before anyone can see them.
      </PageHeader>
      {existing.data?.rejectionReason && status === 'REJECTED' && (
        <p role="status" className="mb-6 rounded-lg border-2 border-coral bg-coral-soft p-4 text-sm">
          <strong>Reviewer feedback:</strong> {existing.data.rejectionReason}
        </p>
      )}
      <form onSubmit={onSubmit} noValidate className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-5">
          <FormError message={formError} />
          <Field label="Title" error={errors.title} required>
            {(p) => <input {...p} className="input" maxLength={120} value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Database Technology — SQL Joins and Normalization" />}
          </Field>
          <Field label="Description" error={errors.description} required hint="What is covered, how it is organised, and who it helps.">
            {(p) => <textarea {...p} className="input min-h-[140px]" maxLength={2000} value={f.description} onChange={(e) => set('description', e.target.value)} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Course" error={errors.courseId} required>
              {(p) => (
                <select {...p} className="input" value={f.courseId} onChange={(e) => set('courseId', e.target.value)}>
                  <option value="">Choose…</option>
                  {courses.data!.data.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name} ({c.university.shortName ?? c.university.name})
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Subject" error={errors.subjectId} required>
              {(p) => (
                <select {...p} className="input" value={f.subjectId} onChange={(e) => set('subjectId', e.target.value)} disabled={!course}>
                  <option value="">{course ? 'Choose…' : 'Choose a course first'}</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Semester" error={errors.semester} required>
              {(p) => (
                <select {...p} className="input" value={f.semester} onChange={(e) => set('semester', e.target.value)}>
                  <option value="">Choose…</option>
                  {Array.from({ length: 8 }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      Semester {i + 1}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Academic year" error={errors.academicYear} required>
              {(p) => <input {...p} className="input" value={f.academicYear} onChange={(e) => set('academicYear', e.target.value)} placeholder="2025/2026" />}
            </Field>
            <Field label="Language" error={errors.language} required>
              {(p) => (
                <select {...p} className="input" value={f.language} onChange={(e) => set('language', e.target.value)}>
                  {LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Tags" error={errors.tags} hint="Comma separated, up to 10. e.g. sql, joins, bcnf">
              {(p) => <input {...p} className="input" value={f.tags} onChange={(e) => set('tags', e.target.value)} />}
            </Field>
          </div>
          <fieldset>
            <legend className="label">Access</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ['FREE', 'Free', 'Anyone with an account can download it.'],
                  ['PREMIUM', 'Premium', 'Students buy it, or open it with the Student Pass.'],
                ] as const
              ).map(([v, l, d]) => (
                <label key={v} className={`flex cursor-pointer gap-3 rounded-lg border-2 p-3 ${f.accessType === v ? 'border-ink bg-paper-2' : 'border-ink/20 hover:border-ink/50'}`}>
                  <input type="radio" name="accessType" checked={f.accessType === v} onChange={() => set('accessType', v)} className="mt-1" />
                  <span>
                    <span className="block font-semibold">{l}</span>
                    <span className="text-[13px] text-ink-70">{d}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {f.accessType === 'PREMIUM' && (
            <Field label="Price (Rp)" error={errors.price} required hint="Between Rp10.000 and Rp500.000, in steps of Rp1.000. Your earnings are the price minus the platform fee.">
              {(p) => <input {...p} className="input" inputMode="numeric" value={f.price} onChange={(e) => set('price', e.target.value.replace(/\D/g, ''))} />}
            </Field>
          )}
          <Field label={existing.data?.file ? 'Replace file (optional)' : 'Note file'} error={errors.file ?? fileError ?? undefined} required={!existing.data?.file}>
            {(p) => (
              <div>
                <input
                  {...p}
                  type="file"
                  accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                  className="block w-full text-sm file:mr-3 file:rounded-lg file:border-2 file:border-ink file:bg-white file:px-3 file:py-2 file:font-semibold"
                  onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
                />
                {file && <p className="mt-2 text-sm">Selected: {file.name} · {formatBytes(file.size)}</p>}
                {!file && existing.data?.file && (
                  <p className="mt-2 text-sm text-ink-70">
                    Current file: {existing.data.file.originalName ?? existing.data.fileType} {existing.data.file.sizeBytes ? `· ${formatBytes(existing.data.file.sizeBytes)}` : ''}
                  </p>
                )}
              </div>
            )}
          </Field>
          {(phase === 'uploading' || phase === 'verifying') && (
            <div role="status" aria-live="polite">
              <div className="h-3 w-full overflow-hidden rounded-full border-2 border-ink bg-white">
                <div className="h-full bg-coral transition-all" style={{ width: `${Math.round((phase === 'verifying' ? 1 : progress) * 100)}%` }} />
              </div>
              <p className="mt-1 text-sm text-ink-70">{phase === 'uploading' ? `Uploading… ${Math.round(progress * 100)}%` : 'Checking the file…'}</p>
            </div>
          )}
          {(!status || status === 'DRAFT' || status === 'REJECTED') && (
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 h-4 w-4" checked={rights} onChange={(e) => setRights(e.target.checked)} />
              <span>
                I wrote these notes myself and have the right to share them. They contain no lecturer slides, textbook scans or other people’s work.
                {errors.rights && <span className="err block">{errors.rights}</span>}
              </span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {!status || status === 'DRAFT' || status === 'REJECTED' ? (
              <>
                <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
                  {busy && <span className="spinner" aria-hidden="true" />} Submit for review
                </button>
                <button type="button" className="btn btn-outline btn-lg" disabled={busy} onClick={() => void save(false)}>
                  Save draft
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={() => void save(false)}>
                {busy && <span className="spinner" aria-hidden="true" />} Save changes
              </button>
            )}
            <Link to="/contributor" className="btn btn-ghost btn-lg">
              Cancel
            </Link>
          </div>
        </div>
        <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
          <p className="label">Cover preview</p>
          <div className="mx-auto w-48" style={{ filter: 'drop-shadow(6px 8px 0 rgba(33,28,69,.18))' }}>
            <Cover note={preview} />
          </div>
          <div className="flex justify-center gap-2" role="radiogroup" aria-label="Cover colour">
            {PALETTES.map((p, i) => (
              <button key={i} type="button" role="radio" aria-checked={f.coverPalette === i} aria-label={`Colour ${i + 1}`} onClick={() => set('coverPalette', i)} className={`h-8 w-8 rounded-full border-2 ${f.coverPalette === i ? 'border-ink ring-2 ring-coral' : 'border-ink/30'}`} style={{ background: p.bg }} />
            ))}
          </div>
        </aside>
      </form>
    </main>
  );
}

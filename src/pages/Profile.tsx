import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useToast } from '../components/Toast';
import { Avatar, ErrorState, Field, FormError, LoadingBlock, PageHeader } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useQuery } from '../lib/useQuery';
import type { Course, Me, University } from '../types';

function Courses() {
  const toast = useToast();
  const all = useQuery('courses-all', () => api.page<Course>('/courses?pageSize=200'));
  const mine = useQuery('enrolled', () => api.get<{ course: { id: string } }[]>('/users/me/enrollments'));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (mine.data) setSelected(new Set(mine.data.map((e) => e.course.id)));
  }, [mine.data]);
  const save = async () => {
    setBusy(true);
    try {
      await api.put('/users/me/enrollments', { courseIds: [...selected] });
      toast('Courses saved. Your dashboard recommendations are updated.');
      mine.reload();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not save courses.', 'error');
    } finally {
      setBusy(false);
    }
  };
  if (all.loading || mine.loading) return <LoadingBlock />;
  if (all.error || mine.error) return <ErrorState error={all.error ?? mine.error} onRetry={() => (all.reload(), mine.reload())} />;
  return (
    <div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {all.data!.data.map((c) => (
          <li key={c.id}>
            <label className={`flex cursor-pointer items-center gap-3 rounded-lg border-2 p-2.5 text-sm ${selected.has(c.id) ? 'border-ink bg-paper-2' : 'border-ink/15 hover:border-ink/40'}`}>
              <input
                type="checkbox"
                checked={selected.has(c.id)}
                onChange={(e) =>
                  setSelected((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(c.id);
                    else n.delete(c.id);
                    return n;
                  })
                }
              />
              <span>
                <span className="font-mono text-xs text-ink-70">{c.code}</span> {c.name}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-primary mt-4" onClick={save} disabled={busy}>
        {busy && <span className="spinner" aria-hidden="true" />} Save my courses
      </button>
    </div>
  );
}

export function Profile() {
  const { me, setMe } = useAuth();
  const toast = useToast();
  const unis = useQuery('universities', () => api.get<University[]>('/universities'));
  const [f, setF] = useState({ fullName: '', universityId: '', facultyId: '', major: '', studentId: '', bio: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!me?.profile) return;
    const p = me.profile;
    setF({ fullName: p.fullName, universityId: p.university?.id ?? '', facultyId: p.faculty?.id ?? '', major: p.major ?? '', studentId: p.studentId ?? '', bio: p.bio ?? '' });
  }, [me]);
  const faculties = useMemo(() => unis.data?.find((u) => u.id === f.universityId)?.faculties ?? [], [unis.data, f.universityId]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value, ...(k === 'universityId' ? { facultyId: '' } : {}) }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrors({});
    try {
      const updated = await api.patch<Me>('/users/me', { fullName: f.fullName, universityId: f.universityId, facultyId: f.facultyId, major: f.major, studentId: f.studentId || null, bio: f.bio || null });
      setMe(updated);
      toast('Profile saved.');
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!me) return null;
  return (
    <main id="main" tabIndex={-1} className="container-page max-w-3xl py-8 sm:py-10">
      <div className="mb-6 flex items-center gap-4">
        <Avatar name={me.profile?.fullName ?? me.email} size={64} />
        <div>
          <PageHeader eyebrow={`${me.role.charAt(0)}${me.role.slice(1).toLowerCase()} account`} title={me.profile?.fullName ?? 'Profile'} />
        </div>
      </div>
      <form onSubmit={submit} className="card space-y-4 p-6" noValidate>
        <h2 className="text-lg font-bold">Personal details</h2>
        <FormError message={error} />
        <Field label="Full name" error={errors.fullName} required>
          {(p) => <input {...p} className="input" value={f.fullName} onChange={set('fullName')} />}
        </Field>
        <Field label="Email" hint="Contact support to change your email.">
          {(p) => <input {...p} className="input" value={me.email} disabled />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="University" error={errors.universityId} required>
            {(p) => (
              <select {...p} className="input" value={f.universityId} onChange={set('universityId')}>
                <option value="">Choose…</option>
                {unis.data?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Faculty" error={errors.facultyId} required>
            {(p) => (
              <select {...p} className="input" value={f.facultyId} onChange={set('facultyId')}>
                <option value="">Choose…</option>
                {faculties.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Major" error={errors.major} required>
            {(p) => <input {...p} className="input" value={f.major} onChange={set('major')} />}
          </Field>
          <Field label="Student ID (optional)" error={errors.studentId}>
            {(p) => <input {...p} className="input" value={f.studentId} onChange={set('studentId')} />}
          </Field>
        </div>
        <Field label="Short bio (optional)" error={errors.bio} hint="Shown to students on your notes.">
          {(p) => <textarea {...p} className="input min-h-[80px]" maxLength={400} value={f.bio} onChange={set('bio')} />}
        </Field>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />} Save profile
        </button>
      </form>
      <section id="courses" className="card mt-6 p-6">
        <h2 className="text-lg font-bold">My courses</h2>
        <p className="mb-4 mt-1 text-sm text-ink-70">Recommendations on your dashboard come from these courses.</p>
        <Courses />
      </section>
    </main>
  );
}

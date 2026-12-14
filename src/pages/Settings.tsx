import { useState, type FormEvent } from 'react';
import { useToast } from '../components/Toast';
import { ErrorState, Field, FormError, LoadingBlock, PageHeader } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { isContributor, useAuth } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { Link, navigate } from '../lib/router';
import { useQuery } from '../lib/useQuery';

interface SessionRow {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

function ChangePassword() {
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.patch('/users/me/password', { currentPassword: cur, newPassword: next });
      toast('Password changed. Other devices were signed out.');
      setCur('');
      setNext('');
      setErrors({});
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card space-y-4 p-6">
      <h2 className="text-lg font-bold">Change password</h2>
      <FormError message={error} />
      <Field label="Current password" error={errors.currentPassword} required>
        {(p) => <input {...p} type="password" autoComplete="current-password" className="input" value={cur} onChange={(e) => setCur(e.target.value)} />}
      </Field>
      <Field label="New password" error={errors.newPassword} required hint="At least 10 characters, with letters and numbers.">
        {(p) => <input {...p} type="password" autoComplete="new-password" className="input" value={next} onChange={(e) => setNext(e.target.value)} />}
      </Field>
      <button type="submit" className="btn btn-primary" disabled={busy || !cur || !next}>
        {busy && <span className="spinner" aria-hidden="true" />} Change password
      </button>
    </form>
  );
}

function Sessions() {
  const toast = useToast();
  const q = useQuery('sessions', () => api.get<SessionRow[]>('/auth/sessions'));
  const revoke = async (id: string) => {
    await api.del(`/auth/sessions/${id}`);
    toast('Session signed out.', 'info');
    q.reload();
  };
  const revokeOthers = async () => {
    await api.post('/auth/sessions/revoke-others');
    toast('Signed out of all other devices.', 'info');
    q.reload();
  };
  return (
    <section className="card p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Active sessions</h2>
        <button type="button" className="btn btn-outline btn-sm" onClick={revokeOthers}>
          Sign out other devices
        </button>
      </div>
      {q.loading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.reload} />
      ) : (
        <ul className="mt-3 divide-y divide-ink/10">
          {q.data!.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{s.userAgent ?? 'Unknown device'}</span>
                <span className="text-xs text-ink-70">
                  {s.ip ?? 'unknown IP'} · active {timeAgo(s.lastSeenAt)} {s.current && <span className="chip chip-mint ml-1">This device</span>}
                </span>
              </span>
              {!s.current && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => revoke(s.id)}>
                  Sign out
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DeleteAccount() {
  const { setMe } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const del = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.del('/users/me', { password });
      setMe(null);
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not delete the account.');
    }
  };
  return (
    <section className="card border-coral p-6">
      <h2 className="text-lg font-bold">Delete account</h2>
      <p className="mt-1 text-sm text-ink-70">Your profile, favorites and notes are removed. Payment records are kept as required for accounting; they are no longer linked to your name.</p>
      {open ? (
        <form onSubmit={del} className="mt-3 space-y-3">
          <FormError message={error} />
          <Field label="Confirm with your password" required>
            {(p) => <input {...p} type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-dark" disabled={!password}>
              Permanently delete my account
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn btn-outline mt-3" onClick={() => setOpen(true)}>
          Delete my account
        </button>
      )}
    </section>
  );
}

export function Settings() {
  const { me } = useAuth();
  return (
    <main id="main" tabIndex={-1} className="container-page max-w-3xl space-y-6 py-8 sm:py-10">
      <PageHeader eyebrow="Account" title="Settings" />
      <ChangePassword />
      <Sessions />
      {!isContributor(me) && (
        <section className="card p-6">
          <h2 className="text-lg font-bold">Contributor access</h2>
          <p className="mt-1 text-sm text-ink-70">Upload your own notes and earn from premium sales.</p>
          <Link to="/upload" className="btn btn-outline mt-3">
            Become a contributor
          </Link>
        </section>
      )}
      <DeleteAccount />
    </main>
  );
}

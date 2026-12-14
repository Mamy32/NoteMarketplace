import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Field, FormError, LoadingBlock } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { LogoMark } from '../../components/Logo';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Link, navigate, useRoute } from '../../lib/router';
import { useQuery } from '../../lib/useQuery';
import type { Me, University } from '../../types';

function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="container-page flex justify-center py-10 sm:py-16">
      <div className="w-full max-w-md">
        <div className="card p-6 sm:p-8">
          <LogoMark size={40} />
          <h1 className="mt-4 text-2xl font-extrabold sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-2 text-[15px] leading-relaxed text-ink-70">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-5 text-center text-sm text-ink-70">{footer}</div>}
      </div>
    </main>
  );
}

const safeNext = (next: string | null) =>
  next && next.startsWith('/') && !next.startsWith('//') && !/^\/(login|register|verify-email|reset-password|forgot-password)/.test(next) ? next : '/dashboard';

export function Login() {
  const { setMe } = useAuth();
  const { query } = useRoute();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const me = await api.post<Me>('/auth/login', { email, password });
      setMe(me);
      navigate(me.emailVerified ? safeNext(query.get('next')) : '/verify-email');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Welcome back"
      subtitle="Log in to reach your notes, library and dashboard."
      footer={
        <>
          New to BombaNotes?{' '}
          <Link to="/register" className="link">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <FormError message={error} />
        <Field label="Email" required>
          {(p) => <input {...p} type="email" autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Password" required>
          {(p) => <input {...p} type="password" autoComplete="current-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-semibold underline decoration-coral underline-offset-4">
            Forgot password?
          </Link>
        </div>
        <button type="submit" className="btn btn-primary w-full" disabled={busy || !email || !password}>
          {busy && <span className="spinner" aria-hidden="true" />} Log in
        </button>
      </form>
    </AuthCard>
  );
}

export function Register() {
  const { setMe } = useAuth();
  const unis = useQuery('universities', () => api.get<University[]>('/universities'));
  const [f, setF] = useState({ fullName: '', email: '', universityId: '', facultyId: '', major: '', studentId: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const faculties = useMemo(() => unis.data?.find((u) => u.id === f.universityId)?.faculties ?? [], [unis.data, f.universityId]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value, ...(k === 'universityId' ? { facultyId: '' } : {}) }));

  const validate = () => {
    const e: Record<string, string> = {};
    if (f.fullName.trim().length < 2) e.fullName = 'Enter your full name.';
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Enter a valid email address.';
    if (!f.universityId) e.universityId = 'Choose your university.';
    if (!f.facultyId) e.facultyId = 'Choose your faculty.';
    if (f.major.trim().length < 2) e.major = 'Enter your major.';
    if (f.password.length < 10 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) e.password = 'Use at least 10 characters with letters and numbers.';
    if (f.confirmPassword !== f.password) e.confirmPassword = 'Passwords do not match.';
    return e;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    setFormError(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const me = await api.post<Me>('/auth/register', { ...f, studentId: f.studentId || undefined });
      setMe(me);
      navigate('/verify-email');
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setFormError(err.code === 'EMAIL_TAKEN' || !err.details ? err.message : 'Please fix the highlighted fields.');
      } else setFormError('Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Create your account"
      subtitle="Free to join. Verify your email, then browse notes and open resources for your courses."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="link">
            Log in
          </Link>
        </>
      }
    >
      {unis.loading ? (
        <LoadingBlock />
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <FormError message={formError ?? (unis.error ? 'Could not load universities. Refresh the page.' : null)} />
          <Field label="Full name" error={errors.fullName} required>
            {(p) => <input {...p} className="input" autoComplete="name" value={f.fullName} onChange={set('fullName')} />}
          </Field>
          <Field label="Email" error={errors.email} required hint="We send a verification link here.">
            {(p) => <input {...p} type="email" className="input" autoComplete="email" value={f.email} onChange={set('email')} />}
          </Field>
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
              <select {...p} className="input" value={f.facultyId} onChange={set('facultyId')} disabled={!f.universityId}>
                <option value="">{f.universityId ? 'Choose…' : 'Choose a university first'}</option>
                {faculties.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Major" error={errors.major} required>
            {(p) => <input {...p} className="input" placeholder="e.g. Computer Science" value={f.major} onChange={set('major')} />}
          </Field>
          <Field label="Student ID (optional)" error={errors.studentId}>
            {(p) => <input {...p} className="input" inputMode="numeric" value={f.studentId} onChange={set('studentId')} />}
          </Field>
          <Field label="Password" error={errors.password} required hint="At least 10 characters, with letters and numbers.">
            {(p) => <input {...p} type="password" className="input" autoComplete="new-password" value={f.password} onChange={set('password')} />}
          </Field>
          <Field label="Confirm password" error={errors.confirmPassword} required>
            {(p) => <input {...p} type="password" className="input" autoComplete="new-password" value={f.confirmPassword} onChange={set('confirmPassword')} />}
          </Field>
          <button type="submit" className="btn btn-primary w-full" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />} Create account
          </button>
        </form>
      )}
    </AuthCard>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/forgot-password', { email });
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="Reset your password" subtitle="Enter your account email and we will send you a reset link.">
      {sent ? (
        <div role="status" className="rounded-lg border-2 border-mint bg-mint-soft p-4 text-sm">
          If an account exists for <strong>{email}</strong>, a reset link is on its way. It expires in 1 hour.
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <FormError message={error} />
          <Field label="Email" required>
            {(p) => <input {...p} type="email" autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <button type="submit" className="btn btn-primary w-full" disabled={busy || !email}>
            {busy && <span className="spinner" aria-hidden="true" />} Send reset link
          </button>
        </form>
      )}
      <p className="mt-5 text-sm">
        <Link to="/login" className="link">
          Back to log in
        </Link>
      </p>
    </AuthCard>
  );
}

export function ResetPassword() {
  const { query } = useRoute();
  const token = query.get('token') ?? '';
  const toast = useToast();
  const { setMe } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/reset-password', { token, password, confirmPassword: confirm });
      setMe(null);
      toast('Password changed. Log in with your new password.');
      navigate('/login');
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError('Reset failed.');
    } finally {
      setBusy(false);
    }
  };
  if (!token) {
    return (
      <AuthCard title="Link incomplete" subtitle="This reset link is missing its token. Request a new one.">
        <Link to="/forgot-password" className="btn btn-primary w-full">
          Request a new link
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a new password" subtitle="All your devices will be signed out after the change.">
      <form onSubmit={submit} className="space-y-4">
        <FormError message={error} />
        <Field label="New password" error={errors.password} required hint="At least 10 characters, with letters and numbers.">
          {(p) => <input {...p} type="password" autoComplete="new-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <Field label="Confirm new password" error={errors.confirmPassword} required>
          {(p) => <input {...p} type="password" autoComplete="new-password" className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        <button type="submit" className="btn btn-primary w-full" disabled={busy || !password || !confirm}>
          {busy && <span className="spinner" aria-hidden="true" />} Change password
        </button>
      </form>
    </AuthCard>
  );
}

/** Shown on protected pages while the email is not verified. */
export function VerifyEmailNotice() {
  const { me, refresh } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    try {
      await api.post('/auth/resend-verification');
      toast('Verification email sent. Check your inbox and spam folder.');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not send the email.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="Verify your email" subtitle={<>We sent a link to <strong>{me?.email}</strong>. Open it to activate your account.</>}>
      <div className="space-y-3">
        <button type="button" className="btn btn-primary w-full" onClick={resend} disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />} <Icon name="bell" size={18} /> Resend verification email
        </button>
        <button type="button" className="btn btn-outline w-full" onClick={() => void refresh()}>
          I have verified, continue
        </button>
      </div>
    </AuthCard>
  );
}

export function VerifyEmail() {
  const { query } = useRoute();
  const token = query.get('token');
  const { me, refresh } = useAuth();
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'error'>(token ? 'working' : 'idle');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!token) return;
    let active = true;
    api
      .post('/auth/verify-email', { token })
      .then(async () => {
        if (!active) return;
        setState('done');
        await refresh();
      })
      .catch((e) => {
        if (!active) return;
        setState('error');
        setError(e instanceof ApiError ? e.message : 'Verification failed.');
      });
    return () => {
      active = false;
    };
  }, [token, refresh]);

  if (!token) {
    if (me && !me.emailVerified) return <VerifyEmailNotice />;
    return (
      <AuthCard title="Verify your email" subtitle="Open the link from your verification email to continue.">
        <Link to={me ? '/dashboard' : '/login'} className="btn btn-primary w-full">
          {me ? 'Go to dashboard' : 'Log in'}
        </Link>
      </AuthCard>
    );
  }
  if (state === 'working') return <AuthCard title="Verifying…"><LoadingBlock /></AuthCard>;
  if (state === 'error')
    return (
      <AuthCard title="Link not valid" subtitle={error}>
        <Link to={me ? '/verify-email' : '/login'} className="btn btn-primary w-full">
          {me ? 'Send a new link' : 'Log in to request a new link'}
        </Link>
      </AuthCard>
    );
  return (
    <AuthCard title="Email verified" subtitle="Your account is active.">
      <Link to={me ? '/dashboard' : '/login'} className="btn btn-primary w-full">
        {me ? 'Go to my dashboard' : 'Log in'}
      </Link>
    </AuthCard>
  );
}

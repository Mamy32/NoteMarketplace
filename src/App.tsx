import { useEffect, useRef, type ReactElement } from 'react';
import { Shell } from './components/Layout';
import { ToastProvider } from './components/Toast';
import { LoadingBlock } from './components/ui';
import { AuthProvider, isAdmin, isContributor, useAuth } from './lib/auth';
import { Redirect, matchPath, useRoute } from './lib/router';
import { Home } from './pages/Home';
import { Login, Register, ForgotPassword, ResetPassword, VerifyEmail, VerifyEmailNotice } from './pages/auth/AuthPages';
import { Dashboard } from './pages/Dashboard';
import { Explore } from './pages/Explore';
import { NoteDetail } from './pages/NoteDetail';
import { Reader } from './pages/Reader';
import { Library } from './pages/Library';
import { Categories } from './pages/Categories';
import { Courses, CoursePage, SubjectPage } from './pages/Courses';
import { Resources } from './pages/Resources';
import { Subscribe } from './pages/Subscribe';
import { Checkout } from './pages/Checkout';
import { Success } from './pages/Success';
import { Purchases } from './pages/Purchases';
import { Notifications } from './pages/Notifications';
import { Profile } from './pages/Profile';
import { Settings } from './pages/Settings';
import { Sell } from './pages/Sell';
import { ContributorDashboard } from './pages/ContributorDashboard';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminNoteReview } from './pages/admin/AdminNoteReview';
import { NotFound } from './pages/NotFound';

/** public: anyone · guest: only logged-out · auth: logged in · verified: logged in + email verified · contributor / admin: role checked (and enforced again by the API) */
type Access = 'public' | 'guest' | 'auth' | 'verified' | 'contributor' | 'admin';
type Entry = { pattern: string; render: (p: Record<string, string>) => ReactElement; title: string; access: Access };

const ROUTES: Entry[] = [
  { pattern: '/', title: 'Home', access: 'public', render: () => <Home /> },
  { pattern: '/login', title: 'Log in', access: 'guest', render: () => <Login /> },
  { pattern: '/register', title: 'Create account', access: 'guest', render: () => <Register /> },
  { pattern: '/forgot-password', title: 'Forgot password', access: 'public', render: () => <ForgotPassword /> },
  { pattern: '/reset-password', title: 'Reset password', access: 'public', render: () => <ResetPassword /> },
  { pattern: '/verify-email', title: 'Verify email', access: 'public', render: () => <VerifyEmail /> },
  { pattern: '/dashboard', title: 'Dashboard', access: 'verified', render: () => <Dashboard /> },
  { pattern: '/explore', title: 'Explore notes', access: 'verified', render: () => <Explore /> },
  { pattern: '/note/:id', title: 'Note', access: 'verified', render: (p) => <NoteDetail id={p.id!} key={p.id} /> },
  { pattern: '/read/:id', title: 'Reader', access: 'verified', render: (p) => <Reader id={p.id!} key={p.id} /> },
  { pattern: '/library', title: 'My Library', access: 'verified', render: () => <Library /> },
  { pattern: '/categories', title: 'Categories', access: 'verified', render: () => <Categories /> },
  { pattern: '/courses', title: 'Courses', access: 'verified', render: () => <Courses /> },
  { pattern: '/courses/:id', title: 'Course', access: 'verified', render: (p) => <CoursePage id={p.id!} key={p.id} /> },
  { pattern: '/subjects/:slug', title: 'Subject', access: 'verified', render: (p) => <SubjectPage slug={p.slug!} key={p.slug} /> },
  { pattern: '/resources', title: 'Open resources', access: 'verified', render: () => <Resources /> },
  { pattern: '/subscribe', title: 'Student Pass', access: 'verified', render: () => <Subscribe /> },
  { pattern: '/checkout', title: 'Checkout', access: 'verified', render: () => <Checkout /> },
  { pattern: '/payment/return', title: 'Payment status', access: 'auth', render: () => <Success /> },
  { pattern: '/purchases', title: 'Purchase history', access: 'auth', render: () => <Purchases /> },
  { pattern: '/notifications', title: 'Notifications', access: 'auth', render: () => <Notifications /> },
  { pattern: '/profile', title: 'Profile', access: 'auth', render: () => <Profile /> },
  { pattern: '/settings', title: 'Settings', access: 'auth', render: () => <Settings /> },
  { pattern: '/upload', title: 'Upload notes', access: 'verified', render: () => <Sell key="new" /> },
  { pattern: '/upload/:id', title: 'Edit note', access: 'contributor', render: (p) => <Sell key={p.id} editingId={p.id} /> },
  { pattern: '/contributor', title: 'Contributor dashboard', access: 'contributor', render: () => <ContributorDashboard /> },
  { pattern: '/admin', title: 'Admin', access: 'admin', render: () => <AdminDashboard /> },
  { pattern: '/admin/notes/:id', title: 'Review note', access: 'admin', render: (p) => <AdminNoteReview id={p.id!} key={p.id} /> },
];

/** Route matching and access control happen in ONE render from the same route + session snapshot (no stale props). */
function Routes() {
  const route = useRoute();
  const { me, loading } = useAuth();
  const lastPath = useRef<string | null>(null);
  let match: { entry: Entry; params: Record<string, string> } | null = null;
  for (const r of ROUTES) {
    const params = matchPath(r.pattern, route.path);
    if (params) {
      match = { entry: r, params };
      break;
    }
  }
  const title = match?.entry.title ?? 'Page not found';
  useEffect(() => {
    document.title = `${title} · BombaNotes`;
    if (lastPath.current !== route.path) {
      lastPath.current = route.path;
      window.scrollTo(0, 0);
      document.getElementById('main')?.focus({ preventScroll: true });
    }
  }, [route.path, title]);

  if (!match) return <NotFound />;
  const { entry, params } = match;
  if (loading && entry.access !== 'public') {
    return (
      <main id="main" tabIndex={-1} className="container-page py-16">
        <LoadingBlock label="Checking your session…" />
      </main>
    );
  }
  const here = route.path + (route.query.toString() ? `?${route.query}` : '');
  const toLogin = `/login?next=${encodeURIComponent(here)}`;
  switch (entry.access) {
    case 'guest':
      if (me) return <Redirect to={me.emailVerified ? '/dashboard' : '/verify-email'} />;
      break;
    case 'auth':
      if (!me) return <Redirect to={toLogin} />;
      break;
    case 'verified':
    case 'contributor':
    case 'admin':
      if (!me) return <Redirect to={toLogin} />;
      if (!me.emailVerified) return <VerifyEmailNotice />;
      if (entry.access === 'contributor' && !isContributor(me)) return <Redirect to="/upload" />;
      if (entry.access === 'admin' && !isAdmin(me)) return <NotFound />;
      break;
  }
  if (entry.pattern === '/' && me?.emailVerified) return <Redirect to="/dashboard" />;
  return entry.render(params);
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Shell>
          <Routes />
        </Shell>
      </AuthProvider>
    </ToastProvider>
  );
}

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, navigate, useRoute } from '../lib/router';
import { isAdmin, isContributor, useAuth } from '../lib/auth';
import { Icon } from './Icon';
import { Logo } from './Logo';
import { Avatar } from './ui';
import { BRAND, PASS_NAME } from '../config';
import { useToast } from './Toast';

const startsWith = (path: string, ...prefixes: string[]) => prefixes.some((p) => (p === '/' ? path === '/' : path === p || path.startsWith(p + '/')));

function HeaderSearch() {
  const [q, setQ] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/explore${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
    setQ('');
  };
  return (
    <form role="search" onSubmit={submit} className="relative hidden w-56 lg:block xl:w-64">
      <label htmlFor="header-search" className="sr-only">
        Search notes
      </label>
      <Icon name="search" size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-70" />
      <input
        id="header-search"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search notes, courses, codes…"
        className="h-10 w-full rounded-lg border-2 border-ink/30 bg-white pl-9 pr-3 text-[13px] placeholder:text-ink-50 hover:border-ink/50 focus:border-ink"
      />
    </form>
  );
}

function UserMenu() {
  const { me, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const toast = useToast();
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);
  if (!me) return null;
  const name = me.profile?.fullName ?? me.email;
  const items: [string, string, string][] = [
    ['Dashboard', '/dashboard', 'grid'],
    ['Profile', '/profile', 'user'],
    ['Settings', '/settings', 'settings'],
    ['Purchases', '/purchases', 'wallet'],
    ...(isContributor(me) ? ([['Contributor dashboard', '/contributor', 'sell']] as [string, string, string][]) : []),
    ...(isAdmin(me) ? ([['Admin', '/admin', 'shield']] as [string, string, string][]) : []),
  ];
  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${name}`} onClick={() => setOpen((v) => !v)} className="rounded-full ring-2 ring-transparent transition hover:ring-coral">
        <Avatar name={name} size={38} />
      </button>
      {open && (
        <div role="menu" className="pop-in absolute right-0 top-12 z-50 w-60 rounded-xl border-2 border-ink bg-white p-2 shadow-stamp">
          <p className="truncate px-3 pb-2 pt-1 text-sm font-bold">{name}</p>
          <p className="truncate px-3 pb-2 text-xs text-ink-70">{me.email}</p>
          {items.map(([label, to, icon]) => (
            <Link key={to} to={to} role="menuitem" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-paper-2">
              <Icon name={icon} size={16} /> {label}
            </Link>
          ))}
          <button
            type="button"
            role="menuitem"
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-paper-2"
            onClick={async () => {
              setOpen(false);
              await logout();
              navigate('/');
              toast('You are logged out.', 'info');
            }}
          >
            <Icon name="logout" size={16} /> Log out
          </button>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const { path } = useRoute();
  const { me } = useAuth();
  const nav = me
    ? [
        { label: 'Explore', to: '/explore', match: ['/explore', '/note', '/read'] },
        { label: 'Resources', to: '/resources', match: ['/resources'] },
        { label: 'Courses', to: '/courses', match: ['/courses', '/subjects', '/categories'] },
        { label: 'Library', to: '/library', match: ['/library'] },
        { label: isContributor(me) ? 'Upload' : 'Share notes', to: '/upload', match: ['/upload', '/contributor'] },
      ]
    : [];
  return (
    <header className="sticky top-0 z-40 border-b-2 border-ink bg-paper/95 backdrop-blur-[2px]">
      <div className="container-page flex h-16 items-center gap-4 lg:gap-6">
        <Logo />
        <nav aria-label="Primary" className="ml-2 hidden items-center gap-1 md:flex">
          {nav.map((n) => {
            const active = startsWith(path, ...n.match);
            return (
              <Link key={n.to} to={n.to} aria-current={active ? 'page' : undefined} className={`relative rounded-md px-3 py-2 text-sm font-semibold transition hover:bg-ink/5 ${active ? 'text-ink' : 'text-ink-70'}`}>
                {n.label}
                {active && <span className="absolute inset-x-3 -bottom-[13px] h-[3px] rounded-full bg-coral" />}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {me ? (
            <>
              {path !== '/explore' && me.emailVerified && <HeaderSearch />}
              <Link to="/notifications" aria-label={`Notifications${me.unreadNotifications ? `, ${me.unreadNotifications} unread` : ''}`} className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-ink/5">
                <Icon name="bell" size={20} />
                {me.unreadNotifications > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[18px] justify-center rounded-full bg-coral px-1 text-[11px] font-bold leading-[18px] text-ink">{me.unreadNotifications}</span>
                )}
              </Link>
              <UserMenu />
            </>
          ) : (
            <>
              <Link to="/login" className="btn btn-ghost btn-sm">
                Log in
              </Link>
              <Link to="/register" className="btn btn-primary btn-sm">
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

const TABS = [
  { label: 'Home', to: '/dashboard', icon: 'home', match: ['/dashboard'] },
  { label: 'Explore', to: '/explore', icon: 'compass', match: ['/explore', '/note', '/resources', '/courses', '/subjects'] },
  { label: 'Upload', to: '/upload', icon: 'sell', match: ['/upload', '/contributor'] },
  { label: 'Library', to: '/library', icon: 'library', match: ['/library', '/read'] },
  { label: 'Profile', to: '/profile', icon: 'user', match: ['/profile', '/settings', '/purchases'] },
];

export function BottomNav() {
  const { path } = useRoute();
  const { me } = useAuth();
  if (!me) return null;
  return (
    <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-ink bg-paper pb-[env(safe-area-inset-bottom)] md:hidden">
      <ul className="grid grid-cols-5">
        {TABS.map((t) => {
          const active = startsWith(path, ...t.match);
          return (
            <li key={t.to}>
              <Link to={t.to} aria-current={active ? 'page' : undefined} className={`flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${active ? 'text-ink' : 'text-ink-70'}`}>
                <span className={`inline-flex h-8 w-11 items-center justify-center rounded-lg transition ${active ? 'bg-ink text-paper' : ''}`}>
                  <Icon name={t.icon} size={20} />
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="mt-20 border-t-2 border-ink bg-paper-2 pb-20 md:pb-0">
      <div className="container-page grid gap-8 py-10 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-ink-70">{BRAND.tagline}</p>
          <p className="mt-4 max-w-sm text-xs leading-relaxed text-ink-70">
            Student-written notes are reviewed before they go live. Open educational resources link to their original publishers with their license and attribution.
          </p>
        </div>
        <FooterCol title="Students" links={[['Explore notes', '/explore'], ['Open resources', '/resources'], [PASS_NAME, '/subscribe']]} />
        <FooterCol title="Contributors" links={[['Upload notes', '/upload'], ['Contributor dashboard', '/contributor'], ['Settings', '/settings']]} />
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h2 className="eyebrow mb-3">{title}</h2>
      <ul className="space-y-2">
        {links.map(([l, to]) => (
          <li key={to}>
            <Link to={to} className="text-sm font-medium text-ink hover:underline hover:decoration-coral hover:decoration-2 hover:underline-offset-4">
              {l}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <button
        type="button"
        onClick={() => document.getElementById('main')?.focus()}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-paper"
      >
        Skip to content
      </button>
      <Header />
      {children}
      <Footer />
      <BottomNav />
    </>
  );
}

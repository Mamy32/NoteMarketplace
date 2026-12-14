import { Cover, coverOf } from '../components/Cover';
import { Icon } from '../components/Icon';
import { NoteGrid } from '../components/NoteCard';
import { ResourceGrid } from '../components/ResourceCard';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui';
import { PASS_NAME } from '../config';
import { api } from '../lib/api';
import { isContributor, useAuth } from '../lib/auth';
import { formatDate, formatRp, timeAgo } from '../lib/format';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { NoteCardData, Notification, ResourceData } from '../types';

interface StudentDashboard {
  fullName: string;
  enrollments: { id: string; code: string; name: string }[];
  recommendedNotes: NoteCardData[];
  recommendedResources: ResourceData[];
  recentlyViewed: { viewedAt: string; note: NoteCardData }[];
  favorites: { savedAt: string; note: NoteCardData }[];
  downloads: { downloadedAt: string; basis: string; note: NoteCardData }[];
  purchases: { purchasedAt: string; amount: number; note: NoteCardData }[];
  subscription: { active: boolean; currentPeriodEnd: string | null };
  notifications: Notification[];
  unreadNotifications: number;
}

function MiniList({ title, items, empty, to }: { title: string; items: { note: NoteCardData; meta: string }[]; empty: string; to: string }) {
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold">{title}</h2>
        <Link to={to} className="text-sm font-semibold underline decoration-coral underline-offset-4">
          See all
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-ink-70">{empty}</p>
      ) : (
        <ul className="space-y-3">
          {items.map(({ note, meta }) => (
            <li key={note.id + meta} className="relative flex items-center gap-3">
              <div className="w-10 shrink-0">
                <Cover note={coverOf(note)} mini />
              </div>
              <div className="min-w-0">
                <Link to={`/note/${note.id}`} className="clamp-2 text-[14px] font-semibold leading-snug after:absolute after:inset-0">
                  {note.title}
                </Link>
                <p className="text-[12px] text-ink-70">{meta}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Dashboard() {
  const { me } = useAuth();
  const q = useQuery('dash-student', () => api.get<StudentDashboard>('/dashboard/student'));
  if (q.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (q.error || !q.data) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={q.error} onRetry={q.reload} /></main>;
  const d = q.data;
  const first = d.fullName.split(' ')[0] || 'there';

  return (
    <main id="main" tabIndex={-1} className="container-page py-8 sm:py-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2">Student dashboard</p>
          <h1 className="text-3xl font-extrabold sm:text-4xl">Hi {first}</h1>
          <p className="mt-1 text-[15px] text-ink-70">{d.enrollments.length ? `Following ${d.enrollments.length} course${d.enrollments.length === 1 ? '' : 's'}.` : 'Add your courses to get recommendations.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/explore" className="btn btn-primary">
            <Icon name="search" size={18} /> Explore notes
          </Link>
          {isContributor(me) ? (
            <Link to="/contributor" className="btn btn-outline">
              Contributor dashboard
            </Link>
          ) : (
            <Link to="/upload" className="btn btn-outline">
              Share your notes
            </Link>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <section className="card p-4">
          <p className="eyebrow">{PASS_NAME}</p>
          {d.subscription.active ? (
            <>
              <p className="mt-2 font-display text-xl font-extrabold text-mint-dark">Active</p>
              <p className="text-sm text-ink-70">Paid through {formatDate(d.subscription.currentPeriodEnd!)}</p>
            </>
          ) : (
            <>
              <p className="mt-2 font-display text-xl font-extrabold">Not active</p>
              <p className="text-sm text-ink-70">Free notes and open resources are always available.</p>
            </>
          )}
          <Link to="/subscribe" className="btn btn-outline btn-sm mt-3">
            {d.subscription.active ? 'Manage' : 'Get the Pass'}
          </Link>
        </section>
        <section className="card p-4">
          <p className="eyebrow">My courses</p>
          {d.enrollments.length ? (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {d.enrollments.map((c) => (
                <li key={c.id}>
                  <Link to={`/courses/${c.id}`} className="chip chip-plain hover:bg-ink-20">
                    {c.code} {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-ink-70">You have not added any courses yet.</p>
          )}
          <Link to="/profile#courses" className="btn btn-outline btn-sm mt-3">
            Edit courses
          </Link>
        </section>
        <section className="card p-4">
          <p className="eyebrow">Notifications</p>
          {d.notifications.length ? (
            <ul className="mt-2 space-y-1.5">
              {d.notifications.slice(0, 3).map((n) => (
                <li key={n.id} className="text-sm">
                  <span className={n.readAt ? '' : 'font-semibold'}>{n.title}</span> <span className="text-xs text-ink-70">· {timeAgo(n.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-ink-70">Nothing new.</p>
          )}
          <Link to="/notifications" className="btn btn-outline btn-sm mt-3">
            {d.unreadNotifications ? `${d.unreadNotifications} unread` : 'Open'}
          </Link>
        </section>
      </div>

      <section className="mt-10" aria-labelledby="rec">
        <h2 id="rec" className="mb-4 text-2xl font-extrabold">Recommended for your courses</h2>
        {d.enrollments.length === 0 ? (
          <EmptyState title="Tell us what you study" icon="book" action={<Link to="/profile#courses" className="btn btn-primary">Add my courses</Link>}>
            Recommendations come from the courses you follow. Nothing is suggested until you add them.
          </EmptyState>
        ) : d.recommendedNotes.length === 0 && d.recommendedResources.length === 0 ? (
          <EmptyState title="No material for your courses yet" icon="search" action={<Link to="/upload" className="btn btn-primary">Be the first to share notes</Link>}>
            No approved notes or open resources match your courses yet.
          </EmptyState>
        ) : (
          <div className="space-y-8">
            {d.recommendedNotes.length > 0 && <NoteGrid notes={d.recommendedNotes} />}
            {d.recommendedResources.length > 0 && (
              <div>
                <h3 className="mb-3 text-lg font-bold">Open resources</h3>
                <ResourceGrid items={d.recommendedResources} />
              </div>
            )}
          </div>
        )}
      </section>

      <div className="mt-10 grid gap-4 lg:grid-cols-2">
        <MiniList title="Recently viewed" to="/library?tab=history" empty="Notes you open appear here." items={d.recentlyViewed.map((v) => ({ note: v.note, meta: `Viewed ${timeAgo(v.viewedAt)}` }))} />
        <MiniList title="Favorites" to="/library?tab=favorites" empty="Save notes to find them quickly." items={d.favorites.map((f) => ({ note: f.note, meta: `Saved ${timeAgo(f.savedAt)}` }))} />
        <MiniList title="Downloads" to="/library?tab=downloads" empty="Your downloads appear here." items={d.downloads.map((x) => ({ note: x.note, meta: `Downloaded ${timeAgo(x.downloadedAt)}` }))} />
        <MiniList title="Purchases" to="/purchases" empty="Notes you buy appear here." items={d.purchases.map((p) => ({ note: p.note, meta: `${formatRp(p.amount)} · ${formatDate(p.purchasedAt)}` }))} />
      </div>
    </main>
  );
}

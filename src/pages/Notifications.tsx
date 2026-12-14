import { useState } from 'react';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination } from '../components/ui';
import { useToast } from '../components/Toast';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { navigate } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { Notification } from '../types';

export function Notifications() {
  const [page, setPage] = useState(1);
  const { refresh } = useAuth();
  const toast = useToast();
  const q = useQuery(`notifications-${page}`, () => api.page<Notification>(`/notifications?page=${page}&pageSize=20`));
  const open = async (n: Notification) => {
    if (!n.readAt) {
      await api.post(`/notifications/${n.id}/read`).catch(() => undefined);
      void refresh();
    }
    if (n.link) navigate(n.link);
    else q.reload();
  };
  const readAll = async () => {
    await api.post('/notifications/read-all');
    toast('All notifications marked as read.', 'info');
    q.reload();
    void refresh();
  };
  return (
    <main id="main" tabIndex={-1} className="container-page max-w-3xl py-8 sm:py-10">
      <PageHeader
        eyebrow="Inbox"
        title="Notifications"
        action={
          q.data && Number(q.data.meta.unread) > 0 ? (
            <button type="button" className="btn btn-outline" onClick={readAll}>
              Mark all as read
            </button>
          ) : undefined
        }
      />
      {q.loading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.reload} />
      ) : q.data!.data.length === 0 ? (
        <EmptyState title="No notifications" icon="bell">
          Moderation decisions and payment updates show up here.
        </EmptyState>
      ) : (
        <>
          <ul className="space-y-2">
            {q.data!.data.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => open(n)} className={`card w-full p-4 text-left transition hover:shadow-lift ${n.readAt ? '' : 'border-l-4 border-l-coral'}`}>
                  <p className={`text-[15px] ${n.readAt ? 'font-medium' : 'font-bold'}`}>{n.title}</p>
                  <p className="mt-1 text-sm text-ink-70">{n.body}</p>
                  <p className="mt-1 text-xs text-ink-50">{timeAgo(n.createdAt)}</p>
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={q.data!.meta.page} totalPages={q.data!.meta.totalPages} onPage={setPage} />
        </>
      )}
    </main>
  );
}

import { useState } from 'react';
import { EmptyState, ErrorState, LoadingBlock, PageHeader, Pagination } from '../components/ui';
import { PASS_NAME } from '../config';
import { api } from '../lib/api';
import { formatDate, formatRp } from '../lib/format';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { Payment } from '../types';

const STATUS_CLS: Record<Payment['status'], string> = { PAID: 'chip-mint', PENDING: 'chip-sun', FAILED: 'chip-coral', EXPIRED: 'chip-plain', CANCELED: 'chip-plain' };

export function Purchases() {
  const [page, setPage] = useState(1);
  const q = useQuery(`payments-${page}`, () => api.page<Payment>(`/payments/history?page=${page}&pageSize=20`));
  return (
    <main id="main" tabIndex={-1} className="container-page max-w-4xl py-8 sm:py-10">
      <PageHeader eyebrow="Account" title="Purchase history">
        Every checkout you started, with its status as confirmed by Duitku.
      </PageHeader>
      {q.loading ? (
        <LoadingBlock />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.reload} />
      ) : q.data!.data.length === 0 ? (
        <EmptyState title="No purchases yet" icon="wallet" action={<Link to="/explore" className="btn btn-primary">Explore notes</Link>} />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-ink/15 text-xs uppercase tracking-wide text-ink-70">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Item</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Order</th>
                </tr>
              </thead>
              <tbody>
                {q.data!.data.map((p) => (
                  <tr key={p.id} className="border-b border-ink/10 last:border-0">
                    <td className="p-3 whitespace-nowrap">{formatDate(p.createdAt)}</td>
                    <td className="p-3">
                      {p.note ? (
                        <Link to={`/note/${p.note.id}`} className="font-semibold underline">
                          {p.note.title}
                        </Link>
                      ) : (
                        PASS_NAME
                      )}
                    </td>
                    <td className="p-3 whitespace-nowrap">{formatRp(p.amount)}</td>
                    <td className="p-3">
                      <span className={`chip ${STATUS_CLS[p.status]}`}>{p.status.toLowerCase()}</span>
                      {p.status === 'PENDING' && p.paymentUrl && (
                        <a href={p.paymentUrl} className="ml-2 text-xs font-semibold underline">
                          Pay now
                        </a>
                      )}
                    </td>
                    <td className="p-3 font-mono text-xs">
                      <Link to={`/payment/return?merchantOrderId=${p.merchantOrderId}`} className="underline">
                        {p.merchantOrderId}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={q.data!.meta.page} totalPages={q.data!.meta.totalPages} onPage={setPage} />
        </>
      )}
    </main>
  );
}

import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { ErrorState, LoadingBlock } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatRp } from '../lib/format';
import { Link, useRoute } from '../lib/router';
import type { Payment } from '../types';

/**
 * Duitku redirects here after checkout. The redirect itself proves nothing:
 * this page asks our API, which only reports PAID after Duitku's signed callback / status check.
 */
export function Success() {
  const { query } = useRoute();
  const { refresh } = useAuth();
  const orderId = query.get('merchantOrderId') ?? new URLSearchParams(window.location.search).get('merchantOrderId');
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [checks, setChecks] = useState(0);

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let n = 0;
    const poll = async () => {
      try {
        let p = await api.get<Payment>(`/payments/order/${encodeURIComponent(orderId)}`);
        if (p.status === 'PENDING') p = await api.post<Payment>(`/payments/${p.id}/refresh`);
        if (!active) return;
        setPayment(p);
        setChecks(++n);
        if (p.status === 'PAID') void refresh();
        if (p.status === 'PENDING' && n < 15) timer = setTimeout(poll, 4000);
      } catch (e) {
        if (active) setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', 'Could not check the payment.'));
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [orderId, refresh]);

  const wrap = (children: React.ReactNode) => (
    <main id="main" tabIndex={-1} className="container-page flex justify-center py-12">
      <div className="card w-full max-w-lg p-6 text-center sm:p-8">{children}</div>
    </main>
  );
  if (!orderId)
    return wrap(
      <>
        <h1 className="text-2xl font-extrabold">No payment to show</h1>
        <Link to="/purchases" className="btn btn-primary mt-5">
          See my payments
        </Link>
      </>,
    );
  if (error) return wrap(<ErrorState error={error} />);
  if (!payment) return wrap(<LoadingBlock label="Checking your payment with Duitku…" />);

  const target = payment.note ? `/note/${payment.note.id}` : '/subscribe';
  if (payment.status === 'PAID')
    return wrap(
      <>
        <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full border-2 border-ink bg-mint">
          <Icon name="check" size={28} />
        </span>
        <h1 className="mt-4 text-2xl font-extrabold">Payment confirmed</h1>
        <p className="mt-2 text-ink-70">
          {formatRp(payment.amount)} · order {payment.merchantOrderId}. {payment.note ? `“${payment.note.title}” is now yours.` : 'Your Student Pass is active.'}
        </p>
        <Link to={target} className="btn btn-primary mt-6">
          {payment.note ? 'Open the note' : 'View my Student Pass'}
        </Link>
      </>,
    );
  if (payment.status === 'PENDING')
    return wrap(
      <>
        <LoadingBlock label="Waiting for Duitku to confirm the payment…" />
        <p className="text-sm text-ink-70">
          {checks >= 15 ? 'Still pending. If you paid, it will be applied automatically once Duitku confirms it. You can close this page.' : 'This usually takes a few seconds after you pay.'}
        </p>
        {payment.paymentUrl && (
          <a href={payment.paymentUrl} className="btn btn-outline mt-4">
            Return to the payment page
          </a>
        )}
      </>,
    );
  return wrap(
    <>
      <h1 className="text-2xl font-extrabold">Payment {payment.status.toLowerCase()}</h1>
      <p className="mt-2 text-ink-70">No money was taken for this order and no access was granted.</p>
      <Link to={payment.note ? `/checkout?purpose=NOTE_PURCHASE&noteId=${payment.note.id}` : '/checkout?purpose=SUBSCRIPTION'} className="btn btn-primary mt-6">
        Try again
      </Link>
    </>,
  );
}

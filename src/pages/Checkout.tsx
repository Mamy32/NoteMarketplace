import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Breadcrumbs, ErrorState, FormError, LoadingBlock, PageHeader } from '../components/ui';
import { PASS_NAME } from '../config';
import { api, ApiError, qs } from '../lib/api';
import { formatRp } from '../lib/format';
import { Link, useRoute } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { NoteDetailData, Payment } from '../types';

interface Methods {
  amount: number;
  methods: { method: string; name: string; imageUrl: string | null; totalFee: number }[];
}

/** Chooses a Duitku payment method, then redirects to Duitku's hosted payment page. */
export function Checkout() {
  const { query } = useRoute();
  const purpose = query.get('purpose') === 'NOTE_PURCHASE' ? 'NOTE_PURCHASE' : 'SUBSCRIPTION';
  const noteId = query.get('noteId') ?? undefined;
  const methods = useQuery(`methods-${purpose}-${noteId}`, () => api.get<Methods>(`/payments/methods${qs({ purpose, noteId })}`));
  const note = useQuery(noteId ? `note-${noteId}` : null, () => api.get<NoteDetailData>(`/notes/${noteId}`));
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pay = async () => {
    if (!chosen) return setError('Choose a payment method.');
    setBusy(true);
    setError(null);
    try {
      const p = await api.post<Payment>('/payments/checkout', { purpose, noteId, paymentMethod: chosen });
      if (!p.paymentUrl) throw new ApiError(500, 'NO_URL', 'The payment page is not available. Please try again.');
      window.location.assign(p.paymentUrl);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not start the payment.');
      setBusy(false);
    }
  };

  const title = purpose === 'SUBSCRIPTION' ? PASS_NAME : note.data?.title ?? 'Premium note';
  return (
    <main id="main" tabIndex={-1} className="container-page max-w-3xl py-8 sm:py-10">
      <Breadcrumbs items={purpose === 'SUBSCRIPTION' ? [{ label: PASS_NAME, to: '/subscribe' }, { label: 'Checkout' }] : [{ label: 'Note', to: `/note/${noteId}` }, { label: 'Checkout' }]} />
      <PageHeader eyebrow="Checkout" title={title}>
        You will finish paying on Duitku's secure page. Access is granted only after Duitku confirms the payment to our server.
      </PageHeader>
      {methods.loading ? (
        <LoadingBlock label="Loading payment methods…" />
      ) : methods.error ? (
        methods.error.code === 'PAYMENTS_NOT_CONFIGURED' ? (
          <ErrorState error={methods.error} title="Payments are not available yet" />
        ) : (
          <ErrorState error={methods.error} onRetry={methods.error.status >= 500 ? methods.reload : undefined} title={methods.error.code === 'ALREADY_OWNED' ? 'You already own this note' : 'Checkout unavailable'} />
        )
      ) : (
        <div className="card p-5">
          <div className="flex items-baseline justify-between border-b border-ink/10 pb-4">
            <span className="font-semibold">Total</span>
            <span className="font-display text-3xl font-extrabold">{formatRp(methods.data!.amount)}</span>
          </div>
          <fieldset className="mt-4">
            <legend className="label">Payment method</legend>
            <ul className="grid gap-2 sm:grid-cols-2">
              {methods.data!.methods.map((m) => (
                <li key={m.method}>
                  <label className={`flex cursor-pointer items-center gap-3 rounded-lg border-2 p-3 ${chosen === m.method ? 'border-ink bg-paper-2' : 'border-ink/20 hover:border-ink/50'}`}>
                    <input type="radio" name="method" value={m.method} checked={chosen === m.method} onChange={() => setChosen(m.method)} />
                    {m.imageUrl && <img src={m.imageUrl} alt="" className="h-6 w-auto" loading="lazy" />}
                    <span className="text-sm font-semibold">{m.name}</span>
                    {m.totalFee > 0 && <span className="ml-auto text-xs text-ink-70">+{formatRp(m.totalFee)} fee</span>}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <div className="mt-4">
            <FormError message={error} />
          </div>
          <button type="button" className="btn btn-primary btn-lg mt-4 w-full" onClick={pay} disabled={busy || !chosen}>
            {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />} Continue to payment
          </button>
          <p className="mt-3 text-xs text-ink-70">
            Prices are set by BombaNotes on the server. A failed or expired payment grants nothing and can be retried from{' '}
            <Link to="/purchases" className="underline">
              Purchases
            </Link>
            .
          </p>
        </div>
      )}
    </main>
  );
}

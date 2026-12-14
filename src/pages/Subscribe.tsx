import { Icon } from '../components/Icon';
import { ErrorState, LoadingBlock, PageHeader } from '../components/ui';
import { PASS_NAME } from '../config';
import { api } from '../lib/api';
import { formatDate, formatRp } from '../lib/format';
import { Link, useRoute } from '../lib/router';
import { useQuery } from '../lib/useQuery';

interface SubState {
  active: boolean;
  currentPeriodEnd: string | null;
  price: number;
  periodDays: number;
  paymentsEnabled: boolean;
  autoRenew: boolean;
  history: { id: string; status: string; amount: number; start: string; end: string }[];
}

export function Subscribe() {
  const { query } = useRoute();
  const next = query.get('next');
  const q = useQuery('subscription', () => api.get<SubState>('/subscriptions/me'));
  if (q.loading) return <main id="main" tabIndex={-1} className="container-page py-10"><LoadingBlock /></main>;
  if (q.error || !q.data) return <main id="main" tabIndex={-1} className="container-page py-10"><ErrorState error={q.error} onRetry={q.reload} /></main>;
  const s = q.data;
  return (
    <main id="main" tabIndex={-1} className="container-page max-w-4xl py-8 sm:py-10">
      <PageHeader eyebrow="Subscription" title={PASS_NAME}>
        Unlock every premium note for {s.periodDays} days. No auto-renew: when it ends, you decide whether to renew.
      </PageHeader>
      <div className="grid gap-6 md:grid-cols-[1.2fr_1fr]">
        <section className="card p-6">
          <p className="eyebrow">Status</p>
          {s.active ? (
            <p className="mt-2 font-display text-2xl font-extrabold text-mint-dark">Active until {formatDate(s.currentPeriodEnd!)}</p>
          ) : (
            <p className="mt-2 font-display text-2xl font-extrabold">Not active</p>
          )}
          <p className="mt-4 font-display text-4xl font-extrabold">
            {formatRp(s.price)}
            <span className="text-base font-bold text-ink-70"> / {s.periodDays} days</span>
          </p>
          <ul className="mt-4 space-y-2 text-[14px]">
            {['Read and download every premium note while active', 'Free notes and open resources stay free', 'Renewing early adds time after your current period'].map((x) => (
              <li key={x} className="flex gap-2">
                <Icon name="check" size={18} className="shrink-0 text-mint-dark" /> {x}
              </li>
            ))}
          </ul>
          {s.paymentsEnabled ? (
            <Link to={`/checkout?purpose=SUBSCRIPTION`} className="btn btn-primary btn-lg mt-6 w-full">
              {s.active ? 'Renew Student Pass' : 'Get Student Pass'}
            </Link>
          ) : (
            <p className="mt-6 rounded-lg border-2 border-dashed border-ink/30 p-3 text-sm text-ink-70">Payments are not available yet. The payment provider has not been configured.</p>
          )}
          {next && (
            <Link to={next} className="link mt-4 inline-block text-sm">
              Back to the note
            </Link>
          )}
        </section>
        <section className="card p-6">
          <h2 className="text-lg font-bold">Your periods</h2>
          {s.history.length === 0 ? (
            <p className="mt-2 text-sm text-ink-70">No Student Pass purchases yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-ink/10 text-sm">
              {s.history.map((h) => (
                <li key={h.id} className="flex justify-between gap-3 py-2">
                  <span>
                    {formatDate(h.start)} – {formatDate(h.end)}
                  </span>
                  <span className="text-ink-70">{formatRp(h.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <Link to="/purchases" className="link mt-4 inline-block text-sm">
            Payment history
          </Link>
        </section>
      </div>
    </main>
  );
}

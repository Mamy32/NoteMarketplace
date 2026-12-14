import { useId, type ReactNode } from 'react';
import { Icon } from './Icon';
import type { NoteStatus } from '../types';
import type { ApiError } from '../lib/api';

export function Rating({ rating, count, size = 14 }: { rating: number; count: number; size?: number }) {
  if (!rating || !count) return <span className="text-[13px] text-ink-70">No reviews yet</span>;
  return (
    <span className="inline-flex items-center gap-1 text-[13px] text-ink-90" aria-label={`Rated ${rating.toFixed(1)} out of 5 from ${count} reviews`}>
      <Icon name="star" size={size} filled className="text-[#E8A317]" />
      <span className="font-semibold">{rating.toFixed(1)}</span>
      <span className="text-ink-70">({count})</span>
    </span>
  );
}

export function Avatar({ name, size = 36, tone = 0 }: { name: string; size?: number; tone?: number }) {
  const tones = ['#211C45', '#C23A24', '#1F8A6D', '#8A5A00', '#5B4DB1'];
  const parts = name.replace(/\[[^\]]*\]/g, '').replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).filter(Boolean);
  const ini = (parts.length > 1 ? parts[0]![0]! + parts[parts.length - 1]![0]! : (parts[0] ?? '?').slice(0, 2)).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold text-paper"
      style={{ width: size, height: size, background: tones[tone % tones.length], fontSize: size * 0.38 }}
    >
      {ini}
    </span>
  );
}

const STATUS_LABEL: Record<NoteStatus, string> = { DRAFT: 'Draft', PENDING: 'Pending review', APPROVED: 'Published', REJECTED: 'Changes needed', ARCHIVED: 'Archived' };

export function StatusBadge({ status }: { status: NoteStatus }) {
  const cls = status === 'APPROVED' ? 'chip-mint' : status === 'PENDING' ? 'chip-sun' : status === 'REJECTED' ? 'chip-coral' : 'chip-plain';
  return <span className={`chip ${cls}`}>{STATUS_LABEL[status]}</span>;
}

/** Full-width loading placeholder for a page section. */
export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[160px] items-center justify-center text-sm text-ink-70" aria-busy="true">
      <Spinner label={label} />
    </div>
  );
}

/** Error panel with a retry button. */
export function ErrorState({ error, onRetry, title = 'Something went wrong' }: { error: ApiError | Error | null; onRetry?: () => void; title?: string }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center rounded-xl border-2 border-coral bg-coral-soft/60 px-6 py-8 text-center">
      <Icon name="alert" size={28} className="text-coral-dark" />
      <h2 className="mt-3 text-lg font-bold">{title}</h2>
      <p className="mt-1 text-sm text-ink-90">{error?.message ?? 'Please try again.'}</p>
      {onRetry && (
        <button type="button" className="btn btn-outline mt-4" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** Inline form-level error message. */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border-2 border-[#B83A26] bg-coral-soft px-3 py-2 text-sm font-medium text-[#8A2A1B]">
      <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
      {message}
    </p>
  );
}

export function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-3">
      <button type="button" className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <Icon name="arrowLeft" size={16} /> Previous
      </button>
      <span className="text-sm text-ink-70">
        Page {page} of {totalPages}
      </span>
      <button type="button" className="btn btn-outline btn-sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Next <Icon name="arrowRight" size={16} />
      </button>
    </nav>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <span className="spinner" aria-hidden="true" />
      {label ? <span>{label}</span> : <span className="sr-only">Loading</span>}
    </span>
  );
}

export function PageHeader({ eyebrow, title, children, action }: { eyebrow?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="text-3xl font-extrabold sm:text-4xl">{title}</h1>
        {children && <p className="mt-2 text-[15px] leading-relaxed text-ink-70">{children}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, children, action, icon = 'book' }: { title: string; children?: ReactNode; action?: ReactNode; icon?: string }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center rounded-xl border-2 border-dashed border-ink/25 bg-white/60 px-6 py-10 text-center">
      <span className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-xl bg-paper-3 text-ink">
        <Icon name={icon} size={28} />
      </span>
      <h2 className="text-lg font-bold">{title}</h2>
      {children && <p className="mt-1.5 text-[14px] leading-relaxed text-ink-70">{children}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: (p: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string; 'aria-required'?: boolean }) => ReactNode;
}

export function Field({ label, error, hint, required, children }: FieldProps) {
  const id = useId();
  const describedBy = [error ? `${id}-err` : '', hint ? `${id}-hint` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
        {required && <span className="ml-0.5 text-[#B83A26]" aria-hidden="true"> *</span>}
      </label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': describedBy, 'aria-required': required })}
      {hint && !error && (
        <p id={`${id}-hint`} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="err" role="alert">
          <Icon name="alert" size={15} className="mt-px shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

export function Breadcrumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-5 text-[13px] text-ink-70">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-1.5">
            {it.to ? (
              <a href={'#' + it.to} className="font-medium text-ink-90 underline decoration-ink/25 underline-offset-2 hover:decoration-coral">
                {it.label}
              </a>
            ) : (
              <span aria-current="page" className="max-w-[60vw] truncate font-semibold text-ink sm:max-w-none">
                {it.label}
              </span>
            )}
            {i < items.length - 1 && <Icon name="chevronRight" size={13} className="text-ink-50" />}
          </li>
        ))}
      </ol>
    </nav>
  );
}

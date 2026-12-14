import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { Icon } from './Icon';
import { useToast } from './Toast';

interface Props {
  noteId: string;
  title: string;
  initial: boolean;
  variant?: 'icon' | 'labelled';
  className?: string;
  onChange?: (on: boolean) => void;
}

/** Saves a note to the user's favorites (persisted in the database). */
export function BookmarkButton({ noteId, title, initial, variant = 'icon', className = '', onChange }: Props) {
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const onClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    const next = !saved;
    setSaved(next);
    try {
      if (next) await api.post(`/favorites/${noteId}`);
      else await api.del(`/favorites/${noteId}`);
      onChange?.(next);
      toast(next ? 'Saved to your favorites.' : 'Removed from favorites.', next ? 'success' : 'info');
    } catch (err) {
      setSaved(!next);
      toast(err instanceof ApiError ? err.message : 'Could not update favorites.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const label = saved ? `Remove ${title} from favorites` : `Save ${title} to favorites`;
  if (variant === 'labelled') {
    return (
      <button type="button" aria-pressed={saved} aria-label={label} onClick={onClick} disabled={busy} className={`btn btn-outline ${className}`}>
        <Icon name="bookmark" size={18} filled={saved} className={saved ? 'text-coral-dark' : ''} />
        {saved ? 'Saved' : 'Save'}
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={label}
      title={saved ? 'Saved' : 'Save for later'}
      onClick={onClick}
      disabled={busy}
      className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border-2 border-ink bg-white transition hover:bg-coral-soft ${className}`}
    >
      <Icon name="bookmark" size={18} filled={saved} className={saved ? 'text-coral-dark' : ''} />
    </button>
  );
}

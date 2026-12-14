import { PASS_NAME } from '../config';
import { formatRp } from '../lib/format';
import { Link } from '../lib/router';
import type { NoteDetailData } from '../types';
import { DownloadButton } from './DownloadButton';
import { Icon } from './Icon';

const BASIS_LABEL: Record<string, string> = {
  FREE: 'Free note',
  OWNER: 'You wrote this note',
  PURCHASE: 'You own this note',
  SUBSCRIPTION: `Unlocked with your ${PASS_NAME}`,
  ADMIN: 'Admin access',
};

/** What the viewer can do with a note. The API decides access; this only reflects it. */
export function AcquireAction({ note, onDownloaded }: { note: NoteDetailData; onDownloaded?: () => void }) {
  const { viewer } = note;
  if (viewer.access) {
    return (
      <div>
        <p className="inline-flex items-center gap-2 font-display text-lg font-extrabold">
          <Icon name="check" size={20} className="text-mint-dark" /> {BASIS_LABEL[viewer.access]}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {note.fileType === 'PDF' && (
            <Link to={`/read/${note.id}`} className="btn btn-primary">
              <Icon name="book" size={18} /> Read online
            </Link>
          )}
          <DownloadButton noteId={note.id} label={`Download ${note.fileType ?? ''}`.trim()} className={note.fileType === 'PDF' ? 'btn btn-outline' : 'btn btn-primary'} onDone={onDownloaded} />
        </div>
      </div>
    );
  }
  return (
    <div>
      <p className="font-display text-3xl font-extrabold leading-none">{formatRp(note.price)}</p>
      <p className="mt-1 text-sm text-ink-70">One-time purchase, or included in the {PASS_NAME}.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to={`/checkout?purpose=NOTE_PURCHASE&noteId=${note.id}`} className="btn btn-primary">
          <Icon name="lock" size={18} /> Buy this note
        </Link>
        <Link to={`/subscribe?next=${encodeURIComponent(`/note/${note.id}`)}`} className="btn btn-outline">
          Get {PASS_NAME}
        </Link>
      </div>
    </div>
  );
}

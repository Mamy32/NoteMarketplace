import { formatCount, formatRp } from '../lib/format';
import { Link } from '../lib/router';
import type { NoteCardData } from '../types';
import { BookmarkButton } from './BookmarkButton';
import { Cover, coverOf } from './Cover';
import { Icon } from './Icon';
import { Rating } from './ui';

export function PriceTag({ note, className = '' }: { note: Pick<NoteCardData, 'accessType' | 'price'>; className?: string }) {
  return note.accessType === 'FREE' ? <span className={`chip chip-mint ${className}`}>FREE</span> : <span className={`chip chip-ink ${className}`}>{formatRp(note.price)} · PASS</span>;
}

function Badge({ note }: { note: NoteCardData }) {
  if (note.isMine) return <span className="chip chip-plain">Your note</span>;
  if (note.purchased)
    return (
      <span className="chip chip-mint">
        <Icon name="check" size={12} /> Owned
      </span>
    );
  return <PriceTag note={note} />;
}

/** Marketplace card. The title link is stretched over the whole card; the favorite button sits above it. */
export function NoteCard({ note, onFavoriteChange }: { note: NoteCardData; onFavoriteChange?: (on: boolean) => void }) {
  return (
    <article className="card group relative flex h-full flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:shadow-lift">
      <div
        className="relative flex items-center justify-center bg-paper-2 px-10 pb-5 pt-6"
        style={{ backgroundImage: 'radial-gradient(rgba(33,28,69,.09) 1px, transparent 1.2px)', backgroundSize: '14px 14px' }}
      >
        <div className="w-full max-w-[150px] transition duration-200 group-hover:-rotate-1 group-hover:scale-[1.02]" style={{ filter: 'drop-shadow(6px 8px 0 rgba(33,28,69,.16))' }}>
          <Cover note={coverOf(note)} />
        </div>
        {!note.isMine && (
          <div className="absolute right-3 top-3 z-10">
            <BookmarkButton noteId={note.id} title={note.title} initial={!!note.isFavorite} onChange={onFavoriteChange} />
          </div>
        )}
        <div className="absolute bottom-3 left-3 z-10">
          <Badge note={note} />
        </div>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-70">
          {note.course.code} · {note.university.shortName ?? note.university.name}
        </p>
        <h3 className="clamp-2 mt-1 text-[16px] font-bold leading-snug">
          <Link to={`/note/${note.id}`} className="outline-offset-4 after:absolute after:inset-0 after:content-[''] focus-visible:after:rounded-xl">
            {note.title}
          </Link>
        </h3>
        <p className="mt-2 text-[13px] text-ink-70">
          by <span className="font-medium text-ink-90">{note.author.fullName}</span>
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3">
          <Rating rating={note.ratingAvg} count={note.ratingCount} />
          {note.downloadCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-[13px] text-ink-70">
              <Icon name="download" size={14} /> {formatCount(note.downloadCount)}
            </span>
          ) : (
            <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink">New</span>
          )}
          {note.fileType && <span className="text-[12px] font-semibold text-ink-70">{note.fileType}</span>}
        </div>
      </div>
    </article>
  );
}

export function NoteGrid({ notes }: { notes: NoteCardData[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {notes.map((n) => (
        <li key={n.id}>
          <NoteCard note={n} />
        </li>
      ))}
    </ul>
  );
}

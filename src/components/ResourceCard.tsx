import type { ResourceData } from '../types';
import { Icon } from './Icon';

const TYPE_LABEL: Record<string, string> = {
  TEXTBOOK: 'Open textbook',
  COURSE: 'Open course',
  LECTURE_NOTES: 'Lecture notes',
  VIDEO_LECTURES: 'Video lectures',
  PROBLEM_SET: 'Problem sets',
  DOCUMENTATION: 'Documentation',
  INTERACTIVE: 'Interactive',
};

/** External open educational resource. Always links to the original publisher; never re-hosted. */
export function ResourceCard({ r }: { r: ResourceData }) {
  return (
    <article className="card flex h-full flex-col p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip chip-sun">{TYPE_LABEL[r.resourceType] ?? r.resourceType}</span>
        <span className="chip chip-plain">{r.subject.name}</span>
        {r.course && <span className="font-mono text-[11px] uppercase tracking-wider text-ink-70">{r.course.code}</span>}
      </div>
      <h3 className="mt-3 text-[16px] font-bold leading-snug">{r.title}</h3>
      <p className="mt-1 text-[13px] text-ink-70">
        {r.authors} · <span className="font-medium text-ink-90">{r.source.name}</span>
      </p>
      <p className="clamp-3 mt-2 text-[14px] leading-relaxed text-ink-90">{r.description}</p>
      <div className="mt-auto pt-4">
        <p className="text-[12px] text-ink-70">
          License:{' '}
          {r.licenseUrl ? (
            <a href={r.licenseUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-ink/30 underline-offset-2">
              {r.licenseName}
            </a>
          ) : (
            <span className="font-semibold">{r.licenseName}</span>
          )}
          {r.verifiedAt && <> · link checked {new Date(r.verifiedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</>}
        </p>
        <a href={r.url} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm mt-3">
          Open at {r.source.name} <Icon name="external" size={15} />
        </a>
      </div>
    </article>
  );
}

export function ResourceGrid({ items }: { items: ResourceData[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((r) => (
        <li key={r.id}>
          <ResourceCard r={r} />
        </li>
      ))}
    </ul>
  );
}

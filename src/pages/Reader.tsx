import { ErrorState, LoadingBlock } from '../components/ui';
import { Icon } from '../components/Icon';
import { DownloadButton } from '../components/DownloadButton';
import { api } from '../lib/api';
import { Link } from '../lib/router';
import { useQuery } from '../lib/useQuery';
import type { NoteDetailData } from '../types';

/** Full-note reader. The API only returns a 5-minute signed URL if this user has access. */
export function Reader({ id }: { id: string }) {
  const note = useQuery(`note-${id}`, () => api.get<NoteDetailData>(`/notes/${id}`));
  const file = useQuery(`read-${id}`, () => api.get<{ url: string }>(`/notes/${id}/read`));
  return (
    <main id="main" tabIndex={-1} className="container-page py-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link to={`/note/${id}`} className="inline-flex items-center gap-1 text-sm font-semibold underline decoration-coral underline-offset-4">
            <Icon name="arrowLeft" size={16} /> Back to note
          </Link>
          <h1 className="mt-1 truncate text-2xl font-extrabold">{note.data?.title ?? 'Reader'}</h1>
        </div>
        {file.data && <DownloadButton noteId={id} />}
      </div>
      {file.loading ? (
        <LoadingBlock label="Opening the note…" />
      ) : file.error ? (
        <ErrorState
          error={file.error}
          title={file.error.code === 'ACCESS_REQUIRED' ? 'You need access to read this note' : file.error.code === 'READ_NOT_SUPPORTED' ? 'Download to open this file' : 'Could not open the note'}
          onRetry={file.error.code === 'ACCESS_REQUIRED' || file.error.code === 'READ_NOT_SUPPORTED' ? undefined : file.reload}
        />
      ) : (
        <>
          <iframe title={note.data?.title ?? 'Note'} src={file.data!.url} className="h-[80vh] w-full rounded-lg border-2 border-ink bg-white" />
          <p className="mt-2 text-xs text-ink-70">
            The link to this file expires after 5 minutes. If the viewer stops loading,{' '}
            <button type="button" className="underline" onClick={file.reload}>
              reopen it
            </button>
            .
          </p>
        </>
      )}
    </main>
  );
}

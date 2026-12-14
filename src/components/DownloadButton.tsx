import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { Icon } from './Icon';
import { useToast } from './Toast';

/** Asks the API for a short-lived signed URL (access is checked on the server), then starts the download. */
export function DownloadButton({ noteId, label = 'Download', className = 'btn btn-outline', onDone }: { noteId: string; label?: string; className?: string; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const click = async () => {
    setBusy(true);
    try {
      const { url, fileName } = await api.post<{ url: string; fileName: string }>(`/notes/${noteId}/download`);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast('Download started.');
      onDone?.();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Download failed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" className={className} onClick={click} disabled={busy}>
      {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="download" size={18} />}
      {label}
    </button>
  );
}

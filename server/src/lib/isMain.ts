import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function real(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

/**
 * True when the module with this `import.meta.url` is the script Node was started with.
 * Compares file paths, not URL strings, so folders with spaces or brackets
 * (e.g. "bombanotes (1)", which a file URL encodes as "%20") still match.
 */
export function isMainModule(metaUrl: string): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return real(fileURLToPath(metaUrl)) === real(entry);
}

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { sha256 } from '../lib/crypto.js';

export type FileKind = 'pdf' | 'docx' | 'pptx';

export const ALLOWED_TYPES: Record<FileKind, { mime: string; ext: string; label: string }> = {
  pdf: { mime: 'application/pdf', ext: 'pdf', label: 'PDF' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx', label: 'Word (DOCX)' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx', label: 'PowerPoint (PPTX)' },
};

/** Map a declared file name + MIME type to an allowed kind. Both must agree. */
export function kindFromDeclared(fileName: string, mimeType: string): FileKind | null {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  for (const [kind, t] of Object.entries(ALLOWED_TYPES) as [FileKind, (typeof ALLOWED_TYPES)[FileKind]][]) {
    if (t.ext === ext && t.mime === mimeType) return kind;
  }
  return null;
}

/** Names of entries in a ZIP archive, read from the central directory. Returns null if not a readable ZIP. */
export function zipEntryNames(buf: Buffer): string[] | null {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) return null;
  const minEocd = Math.max(0, buf.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const total = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const names: string[] = [];
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return null;
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    names.push(buf.toString('utf8', p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

export interface Inspection {
  ok: boolean;
  reason?: string;
  sha256: string;
  sizeBytes: number;
  pageCount?: number;
}

/**
 * Verifies the bytes actually are the declared type (magic bytes + structure), never trusting the
 * client's MIME type or file extension.
 */
export async function inspectFile(buf: Buffer, declared: FileKind, maxBytes: number): Promise<Inspection> {
  const base = { sha256: sha256(buf), sizeBytes: buf.length };
  if (buf.length === 0) return { ...base, ok: false, reason: 'The file is empty.' };
  if (buf.length > maxBytes) return { ...base, ok: false, reason: `The file is larger than the ${Math.round(maxBytes / 1024 / 1024)} MB limit.` };

  if (declared === 'pdf') {
    if (buf.subarray(0, 1024).indexOf('%PDF-') !== 0) return { ...base, ok: false, reason: 'The file content is not a PDF.' };
    try {
      const doc = await PDFDocument.load(buf, { updateMetadata: false });
      const pageCount = doc.getPageCount();
      if (pageCount < 1) return { ...base, ok: false, reason: 'The PDF has no pages.' };
      return { ...base, ok: true, pageCount };
    } catch (e) {
      const encrypted = /encrypt/i.test(String((e as Error)?.message));
      return { ...base, ok: false, reason: encrypted ? 'Password-protected PDFs are not supported.' : 'The PDF could not be read. It may be damaged.' };
    }
  }

  const names = zipEntryNames(buf);
  if (!names) return { ...base, ok: false, reason: `The file content is not a valid ${ALLOWED_TYPES[declared].label} document.` };
  if (names.some((n) => /vbaProject\.bin$/i.test(n))) return { ...base, ok: false, reason: 'Documents with macros are not accepted.' };
  if (!names.includes('[Content_Types].xml')) return { ...base, ok: false, reason: 'The document structure is invalid.' };
  const marker = declared === 'docx' ? 'word/document.xml' : 'ppt/presentation.xml';
  if (!names.includes(marker)) return { ...base, ok: false, reason: `The file content is not a valid ${ALLOWED_TYPES[declared].label} document.` };
  const pageCount = declared === 'pptx' ? names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length || undefined : undefined;
  return { ...base, ok: true, pageCount };
}

/** Number of pages shown free before access. Tiny notes get no preview so nothing is given away. */
export function previewPageCount(pageCount: number): number {
  if (pageCount <= 2) return 0;
  return Math.min(3, Math.max(1, Math.ceil(pageCount * 0.2)));
}

/** Builds a watermarked PDF that contains only the first pages of the original. */
export async function buildPdfPreview(original: Buffer, pages: number): Promise<Buffer> {
  const src = await PDFDocument.load(original, { updateMetadata: false });
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, Array.from({ length: Math.min(pages, src.getPageCount()) }, (_, i) => i));
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  for (const page of copied) {
    out.addPage(page);
    const { width } = page.getSize();
    const label = 'BombaNotes preview - full note requires access';
    const size = 9;
    page.drawRectangle({ x: 0, y: 0, width, height: 18, color: rgb(0.13, 0.11, 0.27), opacity: 0.85 });
    page.drawText(label, { x: Math.max(8, (width - font.widthOfTextAtSize(label, size)) / 2), y: 5, size, font, color: rgb(0.98, 0.97, 0.95) });
  }
  out.setTitle('BombaNotes preview');
  return Buffer.from(await out.save());
}

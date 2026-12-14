import { ACCEPTED_FILES, MAX_UPLOAD_MB } from '../config';
import { formatBytes } from './format';

export interface NoteForm {
  title: string;
  description: string;
  courseId: string;
  subjectId: string;
  semester: string;
  academicYear: string;
  language: string;
  tags: string;
  accessType: 'FREE' | 'PREMIUM';
  price: string;
  coverPalette: number;
}

export type Errors = Record<string, string>;

export function currentAcademicYear(d = new Date()) {
  // Indonesian academic years start around August/September.
  const y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}/${y + 1}`;
}

export const emptyNoteForm = (): NoteForm => ({
  title: '',
  description: '',
  courseId: '',
  subjectId: '',
  semester: '',
  academicYear: currentAcademicYear(),
  language: 'id',
  tags: '',
  accessType: 'FREE',
  price: '',
  coverPalette: 0,
});

export const parseTags = (s: string) =>
  [...new Set(s.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 10);

/** Client-side checks for fast feedback. The API re-validates everything. */
export function validateNoteForm(f: NoteForm): Errors {
  const e: Errors = {};
  const t = f.title.trim();
  if (t.length < 8) e.title = 'Use at least 8 characters.';
  else if (t.length > 120) e.title = 'Keep the title under 120 characters.';
  const d = f.description.trim().length;
  if (d < 40) e.description = `Describe what is inside in at least 40 characters (you have ${d}).`;
  if (d > 2000) e.description = 'Keep the description under 2000 characters.';
  if (!f.courseId) e.courseId = 'Choose a course.';
  if (!f.subjectId) e.subjectId = 'Choose a subject.';
  const sem = Number(f.semester);
  if (!Number.isInteger(sem) || sem < 1 || sem > 14) e.semester = 'Choose a semester.';
  if (!/^\d{4}\/\d{4}$/.test(f.academicYear) || Number(f.academicYear.slice(5)) !== Number(f.academicYear.slice(0, 4)) + 1) e.academicYear = 'Use the format 2025/2026.';
  if (parseTags(f.tags).some((x) => x.length < 2 || x.length > 30)) e.tags = 'Each tag must be 2 to 30 characters.';
  if (f.accessType === 'PREMIUM') {
    const p = Number(f.price);
    if (!Number.isInteger(p) || p < 10000 || p > 500000 || p % 1000 !== 0) e.price = 'Set a price between Rp10.000 and Rp500.000, in steps of Rp1.000.';
  }
  return e;
}

export function checkFile(file: { name: string; type: string; size: number }): string | null {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  const expected = ACCEPTED_FILES[file.type as keyof typeof ACCEPTED_FILES];
  if (!expected || expected !== ext) return 'Only PDF, DOCX and PPTX files are accepted.';
  if (file.size === 0) return 'That file is empty.';
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return `That file is ${formatBytes(file.size)}. The limit is ${MAX_UPLOAD_MB} MB.`;
  return null;
}

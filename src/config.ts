/** Static UI settings. Prices, commission and limits come from the API (admin-editable). */
export const BRAND = {
  name: 'BombaNotes',
  tagline: 'Your campus knowledge, all in one place.',
};

export const PASS_NAME = 'Student Pass';

/** Must match MAX_UPLOAD_MB on the API; the server enforces the real limit. */
export const MAX_UPLOAD_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB ?? 25);

export const LANGUAGES: { id: string; label: string }[] = [
  { id: 'id', label: 'Bahasa Indonesia' },
  { id: 'en', label: 'English' },
  { id: 'id-en', label: 'Bilingual (ID/EN)' },
];

export const languageLabel = (id: string) => LANGUAGES.find((l) => l.id === id)?.label ?? id;

export const ACCEPTED_FILES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
} as const;

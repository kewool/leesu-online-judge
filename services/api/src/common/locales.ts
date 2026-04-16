export const SUPPORTED_LOCALES = ['ko', 'en'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export function normalizeLocale(value?: string | null): SupportedLocale {
  const candidate = String(value ?? '')
    .trim()
    .toLowerCase();

  if (candidate.startsWith('en')) {
    return 'en';
  }

  return 'ko';
}

export const DOMJUDGE_LANGUAGE_IDS = {
  c17: 'c',
  cpp17: 'cpp',
  pypy3: 'python3',
  python3: 'python3',
  java17: 'java',
} as const;

export type DomjudgeSupportedLanguageKey = keyof typeof DOMJUDGE_LANGUAGE_IDS;

export const DOMJUDGE_SOURCE_EXTENSIONS: Record<
  DomjudgeSupportedLanguageKey,
  string
> = {
  c17: 'c',
  cpp17: 'cpp',
  pypy3: 'py',
  python3: 'py',
  java17: 'java',
};

export const DOMJUDGE_ENTRY_POINTS: Partial<
  Record<DomjudgeSupportedLanguageKey, string>
> = {
  java17: 'Main',
};

export function isDomjudgeSupportedLanguageKey(
  languageKey: string,
): languageKey is DomjudgeSupportedLanguageKey {
  return Object.prototype.hasOwnProperty.call(
    DOMJUDGE_LANGUAGE_IDS,
    languageKey,
  );
}

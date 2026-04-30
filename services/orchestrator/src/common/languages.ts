export const FAST_RUNNER_SUPPORTED_LANGUAGE_KEYS = [
  'aheui',
  'brainfuck',
  'c17',
  'cpp17',
  'cpp26',
  'csharp',
  'go',
  'java17',
  'kotlin',
  'nasm64',
  'ocaml',
  'node22',
  'php',
  'pypy3',
  'python3',
  'ruby',
  'rust',
  'swift',
  'text',
  'typescript-node22',
  'umjunsik',
] as const;

export type FastRunnerSupportedLanguageKey =
  (typeof FAST_RUNNER_SUPPORTED_LANGUAGE_KEYS)[number];

export function isFastRunnerSupportedLanguageKey(
  languageKey: string,
): languageKey is FastRunnerSupportedLanguageKey {
  return FAST_RUNNER_SUPPORTED_LANGUAGE_KEYS.includes(
    languageKey as FastRunnerSupportedLanguageKey,
  );
}

export const SUPPORTED_LANGUAGES = [
  { key: 'c', label: 'C', monaco: 'c' },
  { key: 'cpp17', label: 'C++17', monaco: 'cpp' },
  { key: 'csharp', label: 'C#', monaco: 'csharp' },
  { key: 'go', label: 'Go', monaco: 'go' },
  { key: 'java17', label: 'Java 17', monaco: 'java' },
  { key: 'javascript', label: 'JavaScript', monaco: 'javascript' },
  { key: 'kotlin', label: 'Kotlin', monaco: 'kotlin' },
  { key: 'nasm64', label: 'Assembly x64 (NASM)', monaco: 'asm' },
  { key: 'php', label: 'PHP', monaco: 'php' },
  { key: 'pypy3', label: 'PyPy 3', monaco: 'python' },
  { key: 'python3', label: 'Python 3', monaco: 'python' },
  { key: 'ruby', label: 'Ruby', monaco: 'ruby' },
  { key: 'rust', label: 'Rust', monaco: 'rust' },
  { key: 'swift', label: 'Swift', monaco: 'swift' },
  { key: 'typescript', label: 'TypeScript', monaco: 'typescript' },
] as const;

export const SUPPORTED_LANGUAGE_KEYS = SUPPORTED_LANGUAGES.map(
  (item) => item.key,
);

export const DEFAULT_LANGUAGE_KEY = 'python3';

export const SUPPORTED_LANGUAGES = [
  { key: 'aheui', label: '아희', monaco: 'plaintext' },
  { key: 'brainfuck', label: 'Brainfuck', monaco: 'plaintext' },
  { key: 'c17', label: 'C17', monaco: 'c' },
  { key: 'cpp17', label: 'C++17', monaco: 'cpp' },
  { key: 'cpp26', label: 'C++26', monaco: 'cpp' },
  { key: 'csharp', label: 'C#', monaco: 'csharp' },
  { key: 'go', label: 'Go', monaco: 'go' },
  { key: 'java17', label: 'Java 17', monaco: 'java' },
  { key: 'kotlin', label: 'Kotlin', monaco: 'kotlin' },
  { key: 'nasm64', label: 'Assembly x64 (NASM)', monaco: 'asm' },
  { key: 'ocaml', label: 'OCaml', monaco: 'ocaml' },
  { key: 'node22', label: 'Node.js 22', monaco: 'javascript' },
  { key: 'php', label: 'PHP', monaco: 'php' },
  { key: 'pypy3', label: 'PyPy 3', monaco: 'python' },
  { key: 'python3', label: 'Python 3', monaco: 'python' },
  { key: 'ruby', label: 'Ruby', monaco: 'ruby' },
  { key: 'rust', label: 'Rust', monaco: 'rust' },
  { key: 'swift', label: 'Swift', monaco: 'swift' },
  { key: 'text', label: 'Text', monaco: 'plaintext' },
  {
    key: 'typescript-node22',
    label: 'TypeScript / Node.js 22',
    monaco: 'typescript',
  },
  { key: 'umjunsik', label: '엄랭', monaco: 'plaintext' },
] as const;

export const SUPPORTED_LANGUAGE_KEYS = SUPPORTED_LANGUAGES.map(
  (item) => item.key,
);

export const DEFAULT_LANGUAGE_KEY = 'python3';

export const DEFAULT_LANGUAGE_KEY = 'python3'

export const LANGUAGE_LABELS: Record<string, string> = {
  aheui: '아희',
  brainfuck: 'Brainfuck',
  c17: 'C17',
  cpp17: 'C++17',
  cpp26: 'C++26',
  csharp: 'C#',
  go: 'Go',
  java17: 'Java 17',
  kotlin: 'Kotlin',
  nasm64: 'Assembly x64 (NASM)',
  ocaml: 'OCaml',
  node22: 'Node.js 22',
  php: 'PHP',
  pypy3: 'PyPy 3',
  python3: 'Python 3',
  ruby: 'Ruby',
  rust: 'Rust',
  swift: 'Swift',
  text: 'Text',
  'typescript-node22': 'TypeScript / Node.js 22',
  umjunsik: '엄랭',
}

const LANGUAGE_TEMPLATES: Record<string, string> = {
  aheui: `밣밞따바다맣박박나밞따박다밞따박다맣박박나밞따받다밞따바다맣박박나밞따받다밞따바다맣박박나밞따받다밞따받다맣밤밞따밣다맣받밞따발다맣박박나밞따밤다밞따박다맣박박나밞따받다밞따받다맣박박나밞따받다밞따밦다맣박박나밞따받다밞따바다맣박박나밞따박다밞따박박나다맣받밞따밦다맣박박나밞따박박나다맣하
`,
  brainfuck: buildBrainfuckOutputTemplate('Hello, world!\n'),
  c17: `#include <stdio.h>

int main(void) {
    printf("Hello, world!\\n");
    return 0;
}
`,
  cpp17: `#include <iostream>
using namespace std;

int main() {
    cout << "Hello, world!\\n";
    return 0;
}
`,
  cpp26: `#include <iostream>
using namespace std;

int main() {
    cout << "Hello, world!\\n";
    return 0;
}
`,
  csharp: `using System;

public class Program {
    public static void Main() {
        Console.WriteLine("Hello, world!");
    }
}
`,
  go: `package main

import "fmt"

func main() {
    fmt.Println("Hello, world!")
}
`,
  java17: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, world!");
    }
}
`,
  node22: `console.log("Hello, world!");
`,
  kotlin: `fun main() {
    println("Hello, world!")
}
`,
  nasm64: `section .data
    msg db "Hello, world!", 10
    len equ $ - msg

section .text
    global _start

_start:
    mov rax, 1
    mov rdi, 1
    mov rsi, msg
    mov rdx, len
    syscall

    mov rax, 60
    xor rdi, rdi
    syscall
`,
  ocaml: `let () =
  print_endline "Hello, world!"
`,
  php: `<?php
echo "Hello, world!\\n";
`,
  pypy3: `def solution():
    print("Hello, world!")


if __name__ == "__main__":
    solution()
`,
  python3: `def solution():
    print("Hello, world!")


if __name__ == "__main__":
    solution()
`,
  ruby: `puts "Hello, world!"
`,
  rust: `fn main() {
    println!("Hello, world!");
}
`,
  swift: `print("Hello, world!")
`,
  text: `Hello, world!
`,
  'typescript-node22': `console.log("Hello, world!");
`,
  umjunsik: buildUmjunsikOutputTemplate('Hello, world!\n'),
}

function buildBrainfuckOutputTemplate(output: string) {
  const bytes = new TextEncoder().encode(output)
  const code: string[] = []
  let current = 0

  for (const byte of bytes) {
    const diff = (byte - current + 256) % 256
    code.push(diff <= 128 ? '+'.repeat(diff) : '-'.repeat(256 - diff))
    code.push('.')
    current = byte
  }

  return code.join('')
}

function buildUmjunsikOutputTemplate(output: string) {
  const lines = Array.from(output, (char) => {
    const expression = factorize(char.codePointAt(0) ?? 0)
      .map((factor) => '.'.repeat(factor))
      .join(' ')
    return `식${expression}ㅋ`
  })

  return `어떻게
${lines.join('\n')}
이 사람이름이냐ㅋㅋ
`
}

function factorize(value: number) {
  const factors: number[] = []
  let rest = value
  let divisor = 2

  while (divisor * divisor <= rest) {
    while (rest % divisor === 0) {
      factors.push(divisor)
      rest /= divisor
    }
    divisor += 1
  }
  if (rest > 1) {
    factors.push(rest)
  }
  return factors
}

export function getLanguageTemplate(languageKey?: string | null) {
  return LANGUAGE_TEMPLATES[languageKey || ''] || ''
}

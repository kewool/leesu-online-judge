export const DEFAULT_LANGUAGE_KEY = 'python3'

export const LANGUAGE_LABELS: Record<string, string> = {
  c: 'C',
  cpp17: 'C++17',
  csharp: 'C#',
  go: 'Go',
  java17: 'Java 17',
  javascript: 'JavaScript',
  kotlin: 'Kotlin',
  php: 'PHP',
  pypy3: 'PyPy 3',
  python3: 'Python 3',
  ruby: 'Ruby',
  rust: 'Rust',
  swift: 'Swift',
  typescript: 'TypeScript',
}

const LANGUAGE_TEMPLATES: Record<string, string> = {
  c: `#include <stdio.h>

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
  javascript: `console.log("Hello, world!");
`,
  kotlin: `fun main() {
    println("Hello, world!")
}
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
  typescript: `console.log("Hello, world!");
`,
}

export function getLanguageTemplate(languageKey?: string | null) {
  return LANGUAGE_TEMPLATES[languageKey || ''] || ''
}

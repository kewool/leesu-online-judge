import { createHash } from 'crypto';
import { SubmissionVerdict } from '@prisma/client';

export const SUBMISSION_SIMILARITY_DETECTOR_VERSION = 1;
export const MIN_SIMILARITY_DIFFICULTY = 10;
export const MAX_SIMILARITY_REVIEWS_PER_SUBMISSION = 5;

const MIN_TOKEN_COUNT = 24;
const MIN_SHINGLE_COUNT = 8;
const SHINGLE_SIZE = 5;
const HIGH_OVERLAP_THRESHOLD = 0.92;
const HIGH_SIMILARITY_THRESHOLD = 0.85;
const MODERATE_OVERLAP_THRESHOLD = 0.88;
const MODERATE_SIMILARITY_THRESHOLD = 0.78;
const MIN_SHARED_FINGERPRINTS = 10;

type LanguageCommentConfig = {
  slashLine: boolean;
  hashLine: boolean;
  block: boolean;
  tripleQuotes: boolean;
  backtick: boolean;
};

export type SubmissionSimilarityProfile = {
  detectorVersion: number;
  tokenCount: number;
  normalizedLength: number;
  normalizedHash: string;
  shingleHashes: string[];
};

export type SubmissionSimilarityMatch = {
  similarityScore: number;
  overlapScore: number;
  sharedFingerprintCount: number;
  exactNormalizedMatch: boolean;
};

const UNIVERSAL_KEYWORDS = new Set([
  'abstract',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'auto',
  'bool',
  'boolean',
  'break',
  'byte',
  'case',
  'catch',
  'char',
  'class',
  'const',
  'constexpr',
  'continue',
  'def',
  'default',
  'delete',
  'do',
  'double',
  'echo',
  'elif',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'final',
  'finally',
  'float',
  'fn',
  'for',
  'foreach',
  'from',
  'func',
  'function',
  'global',
  'goto',
  'if',
  'implements',
  'import',
  'in',
  'include',
  'inline',
  'instanceof',
  'int',
  'interface',
  'internal',
  'is',
  'lambda',
  'let',
  'long',
  'match',
  'module',
  'mutable',
  'namespace',
  'new',
  'nil',
  'none',
  'not',
  'null',
  'object',
  'operator',
  'or',
  'out',
  'override',
  'package',
  'private',
  'protected',
  'public',
  'raise',
  'redo',
  'repeat',
  'return',
  'sealed',
  'self',
  'short',
  'signed',
  'sizeof',
  'static',
  'strictfp',
  'string',
  'struct',
  'super',
  'switch',
  'template',
  'then',
  'this',
  'throw',
  'throws',
  'trait',
  'true',
  'try',
  'type',
  'typeof',
  'union',
  'unsigned',
  'use',
  'using',
  'var',
  'virtual',
  'void',
  'volatile',
  'when',
  'while',
  'with',
  'yield',
]);

export function shouldAnalyzeSubmissionSimilarity(input: {
  difficulty: number | null;
  verdict: SubmissionVerdict;
}) {
  return (
    input.verdict === SubmissionVerdict.ACCEPTED &&
    input.difficulty !== null &&
    input.difficulty >= MIN_SIMILARITY_DIFFICULTY
  );
}

export function buildSubmissionSimilarityProfile(
  sourceCode: string,
  languageKey: string,
): SubmissionSimilarityProfile | null {
  const stripped = stripCommentsAndStrings(sourceCode, languageKey);
  const normalizedTokens = normalizeTokens(tokenize(stripped));

  if (normalizedTokens.length < MIN_TOKEN_COUNT) {
    return null;
  }

  const shingleHashes = buildShingleHashes(normalizedTokens);
  if (shingleHashes.length < MIN_SHINGLE_COUNT) {
    return null;
  }

  const normalizedSource = normalizedTokens.join(' ');

  return {
    detectorVersion: SUBMISSION_SIMILARITY_DETECTOR_VERSION,
    tokenCount: normalizedTokens.length,
    normalizedLength: normalizedSource.length,
    normalizedHash: hashText(normalizedSource),
    shingleHashes,
  };
}

export function compareSubmissionSimilarityProfiles(
  left: SubmissionSimilarityProfile,
  right: SubmissionSimilarityProfile,
): SubmissionSimilarityMatch {
  const leftSet = new Set(left.shingleHashes);
  const rightSet = new Set(right.shingleHashes);

  let intersection = 0;
  for (const fingerprint of leftSet) {
    if (rightSet.has(fingerprint)) {
      intersection += 1;
    }
  }

  const union = leftSet.size + rightSet.size - intersection;
  const similarityScore = union > 0 ? intersection / union : 0;
  const overlapScore =
    Math.min(leftSet.size, rightSet.size) > 0
      ? intersection / Math.min(leftSet.size, rightSet.size)
      : 0;

  return {
    similarityScore,
    overlapScore,
    sharedFingerprintCount: intersection,
    exactNormalizedMatch: left.normalizedHash === right.normalizedHash,
  };
}

export function isSubmissionSimilaritySuspicious(
  left: SubmissionSimilarityProfile,
  right: SubmissionSimilarityProfile,
  match: SubmissionSimilarityMatch,
) {
  if (match.exactNormalizedMatch) {
    return true;
  }

  if (match.sharedFingerprintCount < MIN_SHARED_FINGERPRINTS) {
    return false;
  }

  const enoughTokens =
    Math.min(left.tokenCount, right.tokenCount) >= MIN_TOKEN_COUNT;
  if (!enoughTokens) {
    return false;
  }

  return (
    (match.overlapScore >= HIGH_OVERLAP_THRESHOLD &&
      match.similarityScore >= MODERATE_SIMILARITY_THRESHOLD) ||
    (match.similarityScore >= HIGH_SIMILARITY_THRESHOLD &&
      match.overlapScore >= MODERATE_OVERLAP_THRESHOLD)
  );
}

function buildShingleHashes(tokens: string[]) {
  const fingerprints = new Set<string>();

  for (let index = 0; index <= tokens.length - SHINGLE_SIZE; index += 1) {
    const shingle = tokens.slice(index, index + SHINGLE_SIZE).join(' ');
    fingerprints.add(hashText(shingle).slice(0, 16));
  }

  return Array.from(fingerprints).sort();
}

function tokenize(sourceCode: string) {
  return sourceCode.match(
    /[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|==|!=|<=|>=|&&|\|\||<<|>>|\+\+|--|\+=|-=|\*=|\/=|%=|->|=>|::|[{}()[\];,.?:~+\-*/%<>=!&|^]/g,
  ) ?? [];
}

function normalizeTokens(tokens: string[]) {
  const identifierMap = new Map<string, string>();
  let identifierIndex = 0;

  return tokens.map((token) => {
    if (/^\d/.test(token)) {
      return 'NUM';
    }

    if (/^[A-Za-z_]/.test(token)) {
      const lowered = token.toLowerCase();
      if (lowered === 'str' || lowered === 'num') {
        return lowered.toUpperCase();
      }

      if (UNIVERSAL_KEYWORDS.has(lowered)) {
        return lowered;
      }

      const mapped = identifierMap.get(lowered);
      if (mapped) {
        return mapped;
      }

      identifierIndex += 1;
      const next = `id${identifierIndex}`;
      identifierMap.set(lowered, next);
      return next;
    }

    return token;
  });
}

function stripCommentsAndStrings(sourceCode: string, languageKey: string) {
  const config = getCommentConfig(languageKey);
  const source = sourceCode.replace(/\r\n?/g, '\n');
  let output = '';
  let index = 0;
  let state:
    | 'code'
    | 'lineComment'
    | 'blockComment'
    | 'singleQuote'
    | 'doubleQuote'
    | 'backtick'
    | 'tripleSingle'
    | 'tripleDouble' = 'code';

  while (index < source.length) {
    const current = source[index];
    const next = source[index + 1];
    const nextTwo = source[index + 2];

    if (state === 'lineComment') {
      if (current === '\n') {
        output += '\n';
        state = 'code';
      }
      index += 1;
      continue;
    }

    if (state === 'blockComment') {
      if (current === '*' && next === '/') {
        state = 'code';
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }

    if (state === 'singleQuote') {
      if (current === '\\') {
        index += 2;
        continue;
      }
      if (current === '\'') {
        state = 'code';
      }
      index += 1;
      continue;
    }

    if (state === 'doubleQuote') {
      if (current === '\\') {
        index += 2;
        continue;
      }
      if (current === '"') {
        state = 'code';
      }
      index += 1;
      continue;
    }

    if (state === 'backtick') {
      if (current === '\\') {
        index += 2;
        continue;
      }
      if (current === '`') {
        state = 'code';
      }
      index += 1;
      continue;
    }

    if (state === 'tripleSingle') {
      if (current === '\'' && next === '\'' && nextTwo === '\'') {
        state = 'code';
        index += 3;
        continue;
      }
      index += 1;
      continue;
    }

    if (state === 'tripleDouble') {
      if (current === '"' && next === '"' && nextTwo === '"') {
        state = 'code';
        index += 3;
        continue;
      }
      index += 1;
      continue;
    }

    if (config.block && current === '/' && next === '*') {
      state = 'blockComment';
      index += 2;
      continue;
    }

    if (config.slashLine && current === '/' && next === '/') {
      state = 'lineComment';
      index += 2;
      continue;
    }

    if (config.hashLine && current === '#') {
      state = 'lineComment';
      index += 1;
      continue;
    }

    if (
      config.tripleQuotes &&
      current === '\'' &&
      next === '\'' &&
      nextTwo === '\''
    ) {
      output += ' STR ';
      state = 'tripleSingle';
      index += 3;
      continue;
    }

    if (
      config.tripleQuotes &&
      current === '"' &&
      next === '"' &&
      nextTwo === '"'
    ) {
      output += ' STR ';
      state = 'tripleDouble';
      index += 3;
      continue;
    }

    if (current === '\'') {
      output += ' STR ';
      state = 'singleQuote';
      index += 1;
      continue;
    }

    if (current === '"') {
      output += ' STR ';
      state = 'doubleQuote';
      index += 1;
      continue;
    }

    if (config.backtick && current === '`') {
      output += ' STR ';
      state = 'backtick';
      index += 1;
      continue;
    }

    output += current;
    index += 1;
  }

  return output;
}

function getCommentConfig(languageKey: string): LanguageCommentConfig {
  if (languageKey === 'python3' || languageKey === 'pypy3') {
    return {
      slashLine: false,
      hashLine: true,
      block: false,
      tripleQuotes: true,
      backtick: false,
    };
  }

  if (languageKey === 'ruby') {
    return {
      slashLine: false,
      hashLine: true,
      block: false,
      tripleQuotes: false,
      backtick: false,
    };
  }

  if (languageKey === 'node22' || languageKey === 'typescript-node22') {
    return {
      slashLine: true,
      hashLine: false,
      block: true,
      tripleQuotes: false,
      backtick: true,
    };
  }

  if (languageKey === 'go') {
    return {
      slashLine: true,
      hashLine: false,
      block: true,
      tripleQuotes: false,
      backtick: true,
    };
  }

  if (languageKey === 'php') {
    return {
      slashLine: true,
      hashLine: true,
      block: true,
      tripleQuotes: false,
      backtick: false,
    };
  }

  return {
    slashLine: true,
    hashLine: false,
    block: true,
    tripleQuotes: false,
    backtick: false,
  };
}

function hashText(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

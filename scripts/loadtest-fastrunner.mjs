#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const options = parseArgs(process.argv.slice(2));
const url = stripTrailingSlash(options.url ?? process.env.FAST_RUNNER_URL ?? 'http://127.0.0.1:4020');
const authToken = options.authToken ?? process.env.FAST_RUNNER_AUTH_TOKEN;
const jobs = positiveInt(options.jobs, 24, 'jobs');
const concurrency = positiveInt(options.concurrency, 8, 'concurrency');
const casesPerJob = positiveInt(options.cases, 50, 'cases');
const timeLimitMs = positiveInt(options.timeLimitMs, 2000, 'timeLimitMs');
const memoryLimitKb = positiveInt(options.memoryLimitKb, 262144, 'memoryLimitKb');
const languageKey = options.language ?? 'cpp17';
const pollMs = positiveInt(options.pollMs, 100, 'pollMs');
const timeoutMs = positiveInt(options.timeoutMs, 180000, 'timeoutMs');

const startedAt = performance.now();
const results = [];
let nextJob = 0;

await Promise.all(
  Array.from({ length: Math.min(concurrency, jobs) }, async () => {
    while (nextJob < jobs) {
      const jobIndex = nextJob++;
      results.push(await runOne(jobIndex));
    }
  }),
);

const totalMs = performance.now() - startedAt;
const sortedLatencies = results.map((item) => item.latencyMs).sort((a, b) => a - b);
const accepted = results.filter((item) => item.verdict === 'ACCEPTED').length;
const failed = results.length - accepted;
const totalCases = results.reduce((total, item) => total + item.completedCases, 0);
const maxRunnerRuntimeMs = Math.max(...results.map((item) => item.runtimeMs));
const maxMemoryKb = Math.max(...results.map((item) => item.memoryKb));

console.log(JSON.stringify({
  url,
  languageKey,
  jobs,
  concurrency,
  casesPerJob,
  accepted,
  failed,
  totalCases,
  totalMs: round(totalMs),
  throughputJobsPerSec: round((jobs / totalMs) * 1000),
  throughputCasesPerSec: round((totalCases / totalMs) * 1000),
  latencyMs: {
    min: round(sortedLatencies[0] ?? 0),
    p50: round(percentile(sortedLatencies, 0.5)),
    p95: round(percentile(sortedLatencies, 0.95)),
    p99: round(percentile(sortedLatencies, 0.99)),
    max: round(sortedLatencies.at(-1) ?? 0),
  },
  maxRunnerRuntimeMs,
  maxMemoryKb,
}, null, 2));

if (failed > 0) {
  console.error('Non-AC jobs:', results.filter((item) => item.verdict !== 'ACCEPTED'));
  process.exitCode = 1;
}

async function runOne(jobIndex) {
  const request = buildRequest(jobIndex);
  const start = performance.now();
  const submitted = await postJson('/v1/jobs', request);
  const snapshot = await pollJob(submitted.jobId);
  const response = snapshot.response ?? {};
  return {
    jobIndex,
    jobId: submitted.jobId,
    status: snapshot.status,
    verdict: response.verdict ?? snapshot.status,
    latencyMs: performance.now() - start,
    runtimeMs: Number(response.runtimeMs ?? 0),
    memoryKb: Number(response.memoryKb ?? 0),
    completedCases: Array.isArray(response.cases) ? response.cases.length : 0,
    error: snapshot.error,
  };
}

function buildRequest(jobIndex) {
  const source = sourceForLanguage(languageKey);
  return {
    submissionId: `loadtest-${process.pid}-${Date.now()}-${jobIndex}`,
    languageKey,
    source: {
      contentBase64: Buffer.from(source).toString('base64'),
      sha256: sha256(source),
    },
    limits: {
      timeLimitMs,
      memoryLimitKb,
      outputLimitKb: 65536,
      wallTimeMultiplier: 2,
    },
    checker: {
      type: 'default',
      policy: 'loj-default-v1',
    },
    cases: Array.from({ length: casesPerJob }, (_, index) => {
      const value = jobIndex * casesPerJob + index + 1;
      const input = `${value}\n`;
      const output = `${value * value}\n`;
      return {
        index,
        score: 1,
        inputContentBase64: Buffer.from(input).toString('base64'),
        inputSha256: sha256(input),
        outputContentBase64: Buffer.from(output).toString('base64'),
        outputSha256: sha256(output),
        timeLimitMs,
        memoryLimitKb,
      };
    }),
  };
}

async function pollJob(jobId) {
  const start = performance.now();
  while (true) {
    const snapshot = await getJson(`/v1/jobs/${encodeURIComponent(jobId)}`);
    if (snapshot.status === 'COMPLETED') {
      return snapshot;
    }
    if (snapshot.status === 'FAILED' || snapshot.status === 'CANCELED') {
      return snapshot;
    }
    if (performance.now() - start > timeoutMs) {
      throw new Error(`Timed out polling ${jobId}`);
    }
    await sleep(pollMs);
  }
}

function sourceForLanguage(language) {
  if (language === 'c17') {
    return [
      '#include <stdio.h>',
      'int main(void) {',
      '  long long x;',
      '  if (scanf("%lld", &x) == 1) printf("%lld\\n", x * x);',
      '  return 0;',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'cpp17' || language === 'cpp26') {
    return [
      '#include <bits/stdc++.h>',
      'using namespace std;',
      'int main(){',
      '  ios::sync_with_stdio(false);',
      '  cin.tie(nullptr);',
      '  long long x;',
      '  if (cin >> x) cout << x * x << "\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'csharp') {
    return [
      'using System;',
      'public class Program {',
      '  public static void Main() {',
      '    var input = Console.ReadLine();',
      '    if (long.TryParse(input, out var x)) Console.WriteLine(x * x);',
      '  }',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'go') {
    return [
      'package main',
      'import "fmt"',
      'func main() {',
      '  var x int64',
      '  if _, err := fmt.Scan(&x); err == nil {',
      '    fmt.Println(x * x)',
      '  }',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'java17') {
    return [
      'import java.util.Scanner;',
      'public class Main {',
      '  public static void main(String[] args) {',
      '    Scanner scanner = new Scanner(System.in);',
      '    if (scanner.hasNextLong()) {',
      '      long x = scanner.nextLong();',
      '      System.out.println(x * x);',
      '    }',
      '  }',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'node22') {
    return [
      "const fs = require('fs');",
      "const input = fs.readFileSync(0, 'utf8').trim();",
      'if (input.length > 0) {',
      '  const x = BigInt(input);',
      '  console.log((x * x).toString());',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'kotlin') {
    return [
      'fun main() {',
      '  val line = readLine()',
      '  if (!line.isNullOrBlank()) {',
      '    val x = line.trim().toLong()',
      '    println(x * x)',
      '  }',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'php') {
    return [
      '<?php',
      '$input = trim(stream_get_contents(STDIN));',
      "if ($input !== '') {",
      '  $x = intval($input);',
      '  echo ($x * $x), PHP_EOL;',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'python3' || language === 'pypy3') {
    return 'x=int(input())\nprint(x*x)\n';
  }
  if (language === 'ruby') {
    return [
      'input = STDIN.read.strip',
      'unless input.empty?',
      '  x = input.to_i',
      '  puts x * x',
      'end',
      '',
    ].join('\n');
  }
  if (language === 'rust') {
    return [
      'use std::io::{self, Read};',
      'fn main() {',
      '  let mut input = String::new();',
      '  io::stdin().read_to_string(&mut input).unwrap();',
      '  if let Ok(x) = input.trim().parse::<i64>() {',
      '    println!("{}", x * x);',
      '  }',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'swift') {
    return [
      'import Foundation',
      'if let line = readLine(), let x = Int64(line.trimmingCharacters(in: .whitespacesAndNewlines)) {',
      '  print(x * x)',
      '}',
      '',
    ].join('\n');
  }
  if (language === 'typescript-node22') {
    return [
      'declare function require(name: string): any;',
      "const fs = require('fs');",
      "const input = fs.readFileSync(0, 'utf8').trim();",
      'if (input.length > 0) {',
      '  const x = BigInt(input);',
      '  console.log((x * x).toString());',
      '}',
      'export {};',
      '',
    ].join('\n');
  }
  throw new Error(`loadtest source template is not defined for ${language}`);
}

async function postJson(path, body) {
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${path} failed with ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

async function getJson(path) {
  const response = await fetch(`${url}${path}`, { headers: jsonHeaders() });
  if (!response.ok) {
    throw new Error(`${path} failed with ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

function parseArgs(args) {
  const parsed = {};
  const positionals = [];
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const [key, inlineValue] = arg.slice(2).split('=', 2);
    parsed[key] = inlineValue ?? args[++index];
  }
  const positionalKeys = ['jobs', 'concurrency', 'cases', 'language'];
  for (const [index, key] of positionalKeys.entries()) {
    if (parsed[key] === undefined && positionals[index] !== undefined) {
      parsed[key] = positionals[index];
    }
  }
  return parsed;
}

function positiveInt(value, fallback, name) {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function percentile(sorted, ratio) {
  if (sorted.length === 0) {
    return 0;
  }
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1);
  return sorted[index];
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function jsonHeaders() {
  return {
    'Content-Type': 'application/json',
    ...(authToken ? { 'X-Fast-Runner-Token': authToken } : {}),
  };
}

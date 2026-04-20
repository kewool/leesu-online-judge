#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const url = stripTrailingSlash(process.env.FAST_RUNNER_URL ?? 'http://127.0.0.1:4020');
const authToken = process.env.FAST_RUNNER_AUTH_TOKEN;

const sources = {
  c: '#include <stdio.h>\nint main(){ printf("1\\n"); return 0; }\n',
  cpp17: '#include <bits/stdc++.h>\nusing namespace std; int main(){ cout << "1\\n"; }\n',
  csharp: 'using System; class MainClass { static void Main() { Console.WriteLine(1); } }\n',
  go: 'package main\nimport "fmt"\nfunc main(){ fmt.Println(1) }\n',
  java17: 'public class Main { public static void main(String[] args){ System.out.println(1); } }\n',
  javascript: 'console.log(1);\n',
  kotlin: 'fun main() { println(1) }\n',
  php: '<?php echo "1\\n";\n',
  pypy3: 'print(1)\n',
  python3: 'print(1)\n',
  ruby: 'puts 1\n',
  rust: 'fn main() { println!("1"); }\n',
  swift: 'print(1)\n',
  typescript: 'console.log(1);\n',
};

const startedAt = performance.now();
const results = [];

for (const [languageKey, source] of Object.entries(sources)) {
  const submitted = await postJson('/v1/jobs', buildRequest(languageKey, source));
  const snapshot = await pollJob(submitted.jobId);
  const response = snapshot.response;
  const passed = snapshot.status === 'COMPLETED' && response?.verdict === 'ACCEPTED';

  results.push({
    languageKey,
    jobId: submitted.jobId,
    status: snapshot.status,
    verdict: response?.verdict ?? null,
    passed,
    message: response?.message,
    compileOutput: response?.compileOutput?.slice(0, 300),
  });
}

const failed = results.filter((result) => !result.passed);
console.log(JSON.stringify({
  url,
  totalMs: round(performance.now() - startedAt),
  passed: results.length - failed.length,
  failed: failed.length,
  results,
}, null, 2));

if (failed.length > 0) {
  process.exitCode = 1;
}

function buildRequest(languageKey, source) {
  const input = '1\n';
  const output = '1\n';
  const limits = {
    timeLimitMs: 3000,
    memoryLimitKb: 786432,
    outputLimitKb: 1024,
    wallTimeMultiplier: 3,
  };

  return {
    submissionId: `lang-smoke-${languageKey}-${Date.now()}`,
    languageKey,
    source: {
      contentBase64: Buffer.from(source, 'utf8').toString('base64'),
      sha256: sha256(source),
    },
    limits,
    checker: {
      type: 'default',
      policy: 'loj-default-v1',
    },
    cases: [
      {
        index: 0,
        score: 1,
        inputContentBase64: Buffer.from(input, 'utf8').toString('base64'),
        inputSha256: sha256(input),
        outputContentBase64: Buffer.from(output, 'utf8').toString('base64'),
        outputSha256: sha256(output),
        timeLimitMs: limits.timeLimitMs,
        memoryLimitKb: limits.memoryLimitKb,
      },
    ],
  };
}

async function pollJob(jobId) {
  const startedAt = performance.now();
  while (true) {
    const snapshot = await getJson(`/v1/jobs/${encodeURIComponent(jobId)}`);
    if (snapshot.status === 'COMPLETED' || snapshot.status === 'FAILED' || snapshot.status === 'CANCELED') {
      return snapshot;
    }
    if (performance.now() - startedAt > 180000) {
      throw new Error(`Timed out polling ${jobId}`);
    }
    await sleep(250);
  }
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

function jsonHeaders() {
  return {
    'content-type': 'application/json',
    ...(authToken ? { 'x-fast-runner-token': authToken } : {}),
  };
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function round(value) {
  return Math.round(value * 100) / 100;
}

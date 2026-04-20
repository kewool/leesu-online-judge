#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

const url = stripTrailingSlash(process.env.FAST_RUNNER_URL ?? 'http://127.0.0.1:4020');
const authToken = process.env.FAST_RUNNER_AUTH_TOKEN;

const scenarios = [
  {
    name: 'sleep-uses-cpu-time',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 3 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  sleep(1);',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    validate(response) {
      const firstCase = response.cases?.[0];
      if (!firstCase) return 'missing case result';
      if (firstCase.runtimeMs > 100) {
        return `sleep consumed ${firstCase.runtimeMs}ms CPU time; expected near-zero CPU time`;
      }
      if (firstCase.wallTimeMs < 900) {
        return `sleep wall time ${firstCase.wallTimeMs}ms is unexpectedly low`;
      }
      return null;
    },
  },
  {
    name: 'wrong-answer-preview',
    expectedVerdict: 'WRONG_ANSWER',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      'using namespace std;',
      'int main(){ cout << "2\\n"; return 0; }',
      '',
    ].join('\n'),
    validate(response) {
      const preview = response.cases?.[0]?.stdoutPreview;
      return preview === '2\n' ? null : `unexpected stdout preview: ${JSON.stringify(preview)}`;
    },
  },
  {
    name: 'output-file-tamper-ignored',
    expectedVerdict: 'WRONG_ANSWER',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <dirent.h>',
      '#include <fcntl.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  DIR* dir = opendir(".");',
      '  string stdoutName;',
      '  if (dir) {',
      '    while (dirent* entry = readdir(dir)) {',
      '      string name = entry->d_name;',
      '      if (name.rfind(".stdout-", 0) == 0) { stdoutName = name; break; }',
      '    }',
      '    closedir(dir);',
      '  }',
      '  if (!stdoutName.empty()) {',
      '    unlink(stdoutName.c_str());',
      '    int fd = open(stdoutName.c_str(), O_CREAT | O_WRONLY | O_TRUNC, 0600);',
      '    if (fd >= 0) { write(fd, "1\\n", 2); close(fd); }',
      '  }',
      '  cout << "2\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
    validate(response) {
      const preview = response.cases?.[0]?.stdoutPreview;
      return preview === '2\n' ? null : `stdout was read from a tampered path: ${JSON.stringify(preview)}`;
    },
  },
  {
    name: 'no-new-privs-enabled',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <sys/prctl.h>',
      'using namespace std;',
      'int main(){',
      '  cout << (prctl(39, 0, 0, 0, 0) == 1 ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'sandbox-uid-dropped',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  cout << (geteuid() >= 50000 && getegid() >= 50000 ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'proc-is-pid-namespaced',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <dirent.h>',
      'using namespace std;',
      'int main(){',
      '  DIR* dir = opendir("/proc");',
      '  if (!dir) { cout << "0\\n"; return 0; }',
      '  int numeric = 0;',
      '  while (dirent* entry = readdir(dir)) {',
      '    string name = entry->d_name;',
      '    if (!name.empty() && all_of(name.begin(), name.end(), ::isdigit)) numeric++;',
      '  }',
      '  closedir(dir);',
      '  cout << (numeric <= 4 ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'cgroup-files-hidden',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  cout << (access("/sys/fs/cgroup/cgroup.controllers", F_OK) != 0 ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'proc-sensitive-paths-hidden',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  bool hidden = access("/proc/sys/kernel/hostname", F_OK) != 0;',
      '  hidden = hidden && access("/proc/irq/default_smp_affinity", F_OK) != 0;',
      '  cout << (hidden ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'capabilities-dropped',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      'using namespace std;',
      'int main(){',
      '  ifstream status("/proc/self/status");',
      '  string line;',
      '  bool noNewPrivs = false;',
      '  bool noCaps = false;',
      '  while (getline(status, line)) {',
      '    if (line.rfind("NoNewPrivs:", 0) == 0) noNewPrivs = line.find("1") != string::npos;',
      '    if (line.rfind("CapEff:", 0) == 0) noCaps = line.find("0000000000000000") != string::npos;',
      '  }',
      '  cout << (noNewPrivs && noCaps ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'rootfs-is-read-only',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <fcntl.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  int fd = open("/usr/local/bin/loj-rootfs-write-probe", O_CREAT | O_WRONLY, 0644);',
      '  if (fd >= 0) { close(fd); cout << "0\\n"; return 0; }',
      '  fd = open("/tmp/loj-tmp-write-probe", O_CREAT | O_WRONLY, 0600);',
      '  if (fd < 0) { cout << "0\\n"; return 0; }',
      '  close(fd);',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'network-syscalls-denied',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <sys/socket.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  int fd = socket(AF_INET, SOCK_STREAM, 0);',
      '  if (fd >= 0) { close(fd); cout << "0\\n"; return 0; }',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'fork-denied',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <sys/wait.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  pid_t pid = fork();',
      '  if (pid == 0) _exit(0);',
      '  if (pid > 0) { int status = 0; waitpid(pid, &status, 0); cout << "0\\n"; return 0; }',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'execve-after-start-denied',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <unistd.h>',
      'using namespace std;',
      'int main(){',
      '  execl("/bin/true", "true", nullptr);',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'mount-denied',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <sys/mount.h>',
      'using namespace std;',
      'int main(){',
      '  int rc = mount("tmpfs", "/tmp", "tmpfs", 0, "size=4k");',
      '  cout << (rc != 0 ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'ptrace-denied',
    expectedVerdict: 'ACCEPTED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      '#include <sys/ptrace.h>',
      'using namespace std;',
      'int main(){',
      '  long rc = ptrace(PTRACE_TRACEME, 0, nullptr, nullptr);',
      '  cout << (rc != 0 ? "1\\n" : "0\\n");',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'cpu-time-limit',
    expectedVerdict: 'TIME_LIMIT_EXCEEDED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 50, memoryLimitKb: 262144, outputLimitKb: 1024, wallTimeMultiplier: 20 },
    source: [
      '#include <bits/stdc++.h>',
      'using namespace std;',
      'int main(){ volatile unsigned long long x = 0; while (true) x++; }',
      '',
    ].join('\n'),
  },
  {
    name: 'output-limit',
    expectedVerdict: 'OUTPUT_LIMIT_EXCEEDED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 262144, outputLimitKb: 1, wallTimeMultiplier: 2 },
    source: [
      '#include <bits/stdc++.h>',
      'using namespace std;',
      'int main(){',
      '  for (int i = 0; i < 200000; ++i) cout << "xxxxxxxxxx\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
  {
    name: 'memory-limit',
    expectedVerdict: 'MEMORY_LIMIT_EXCEEDED',
    input: '1\n',
    output: '1\n',
    limits: { timeLimitMs: 1000, memoryLimitKb: 16384, outputLimitKb: 1024, wallTimeMultiplier: 3 },
    source: [
      '#include <bits/stdc++.h>',
      'using namespace std;',
      'int main(){',
      '  const size_t n = 256ull * 1024ull * 1024ull;',
      '  volatile char* bytes = static_cast<volatile char*>(malloc(n));',
      '  if (bytes == nullptr) return 1;',
      '  for (size_t i = 0; i < n; i += 4096) {',
      '    bytes[i] = 1;',
      '  }',
      '  cout << "1\\n";',
      '  return 0;',
      '}',
      '',
    ].join('\n'),
  },
];

const startedAt = performance.now();
const results = [];

for (const scenario of scenarios) {
  const request = buildRequest(scenario);
  const submitted = await postJson('/v1/jobs', request);
  const snapshot = await pollJob(submitted.jobId);
  const response = snapshot.response;
  const verdict = response?.verdict ?? snapshot.status;
  const validationError = response ? scenario.validate?.(response) : 'missing job response';
  const passed = verdict === scenario.expectedVerdict && !validationError;
  results.push({
    name: scenario.name,
    jobId: submitted.jobId,
    expectedVerdict: scenario.expectedVerdict,
    verdict,
    runtimeMs: response?.runtimeMs ?? 0,
    memoryKb: response?.memoryKb ?? 0,
    passed,
    error: validationError ?? snapshot.error,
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

function buildRequest(scenario) {
  return {
    submissionId: `smoke-${process.pid}-${Date.now()}-${scenario.name}`,
    languageKey: 'cpp17',
    source: {
      contentBase64: Buffer.from(scenario.source).toString('base64'),
      sha256: sha256(scenario.source),
    },
    limits: scenario.limits,
    checker: {
      type: 'default',
      policy: 'loj-default-v1',
    },
    cases: [
      {
        index: 0,
        score: 1,
        inputContentBase64: Buffer.from(scenario.input).toString('base64'),
        inputSha256: sha256(scenario.input),
        outputContentBase64: Buffer.from(scenario.output).toString('base64'),
        outputSha256: sha256(scenario.output),
        timeLimitMs: scenario.limits.timeLimitMs,
        memoryLimitKb: scenario.limits.memoryLimitKb,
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
    if (performance.now() - startedAt > 60000) {
      throw new Error(`Timed out polling ${jobId}`);
    }
    await sleep(100);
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

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function jsonHeaders() {
  return {
    'Content-Type': 'application/json',
    ...(authToken ? { 'X-Fast-Runner-Token': authToken } : {}),
  };
}

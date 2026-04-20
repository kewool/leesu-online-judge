import fs from 'fs/promises';
import path from 'path';

const DEFAULT_BASE_URL = 'https://api.loj.kr';
const DEFAULT_RESULTS_DIR = path.join('tests', 'workbook-results');
const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_MIN_PROBLEMS = 3;
const DEFAULT_LIMIT_PER_WORKBOOK = 30;
const DEFAULT_TAG_MIN_PROBLEMS = 5;
const DEFAULT_TAG_LIMIT = 12;
const VALID_VISIBILITIES = new Set(['PUBLIC', 'PRIVATE']);
const VALID_MODES = new Set(['curated', 'tags', 'all']);
const VALID_EXISTING_ACTIONS = new Set(['update', 'skip', 'create']);
const TAG_DISPLAY_NAMES = new Map([
  ['dp', '동적 계획법'],
  ['bfs', '너비 우선 탐색'],
  ['dfs', '깊이 우선 탐색'],
  ['kmp', '문자열 탐색'],
  ['fenwick tree', '펜윅 트리'],
  ['union-find', '분리 집합'],
  ['disjoint set', '분리 집합'],
  ['scc', '강한 연결 요소'],
]);

const CURATED_WORKBOOKS = [
  {
    key: 'starter-implementation',
    title: '처음 시작하는 구현',
    description:
      '입출력, 조건문, 반복문, 문자열 처리처럼 기본기를 확인하기 좋은 쉬운 문제 모음입니다.',
    tags: [
      '구현',
      '사칙연산',
      '수학',
      '문자열',
      '입출력',
      '출력',
      '시뮬레이션',
    ],
    maxDifficulty: 7,
  },
  {
    key: 'math-patterns',
    title: '수학과 규칙 찾기',
    description:
      '간단한 수식, 규칙 관찰, 정수 처리, 조합적 사고가 필요한 문제 모음입니다.',
    tags: ['수학', '정수론', '조합론', '확률론', '사칙연산', '기하학'],
  },
  {
    key: 'strings-parsing',
    title: '문자열과 파싱',
    description:
      '문자열 탐색, 치환, 파싱, 형식 처리에 익숙해지기 위한 문제 모음입니다.',
    tags: ['문자열', '파싱', '정규 표현식', '해싱', '트라이'],
  },
  {
    key: 'bruteforce-simulation',
    title: '완전탐색과 시뮬레이션',
    description:
      '문제를 그대로 모델링하고 가능한 경우를 탐색하는 연습을 위한 문제 모음입니다.',
    tags: ['브루트포스 알고리즘', '시뮬레이션', '백트래킹', '구현'],
  },
  {
    key: 'sorting-searching',
    title: '정렬과 탐색',
    description:
      '정렬, 이분 탐색, 매개 변수 탐색처럼 기본 탐색 전략을 연습하는 문제 모음입니다.',
    tags: ['정렬', '이분 탐색', '매개 변수 탐색', '두 포인터'],
  },
  {
    key: 'data-structures',
    title: '자료구조 입문',
    description:
      '스택, 큐, 덱, 힙, 해시, 집합 등 기본 자료구조를 사용하는 문제 모음입니다.',
    tags: [
      '자료 구조',
      '스택',
      '큐',
      '덱',
      '해시를 사용한 집합과 맵',
      '우선순위 큐',
      '힙',
    ],
  },
  {
    key: 'graph-traversal',
    title: '그래프 탐색',
    description:
      '그래프 모델링과 BFS, DFS, 최단거리 사고를 연습하는 문제 모음입니다.',
    tags: [
      '그래프 이론',
      '그래프 탐색',
      '너비 우선 탐색',
      '깊이 우선 탐색',
      '최단 경로',
    ],
  },
  {
    key: 'dynamic-programming',
    title: '동적 계획법',
    description:
      '상태 정의와 점화식 설계를 연습하는 동적 계획법 문제 모음입니다.',
    tags: ['다이나믹 프로그래밍', 'dp', '배낭 문제', '트리에서의 다이나믹 프로그래밍'],
  },
  {
    key: 'greedy',
    title: '그리디와 결정',
    description:
      '매 순간의 선택이 전체 최적해로 이어지는지 판단하는 그리디 문제 모음입니다.',
    tags: ['그리디 알고리즘', '스위핑', '애드 혹'],
  },
];

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const client = new ApiClient(options.baseUrl);

  if (!options.dryRun) {
    assertAuthOptions(options);
    await client.login(options.identifier, options.password);
  } else if (options.identifier && options.password) {
    await client.login(options.identifier, options.password);
  }

  const problems =
    options.source && options.uploadResults
      ? await loadProblemsFromUploadResults(options.source, options.uploadResults)
      : await client.listAllProblems();
  if (!problems.length) {
    throw new Error('No public problems were found.');
  }

  const plans = buildWorkbookPlans(problems, options);
  if (!plans.length) {
    throw new Error(
      `No workbook plans matched at least ${options.minProblems} problems.`,
    );
  }

  printPlan(plans, problems, options);

  if (options.dryRun) {
    return;
  }

  await fs.mkdir(path.resolve(options.resultsDir), { recursive: true });
  const resultPath = path.resolve(
    options.resultsDir,
    `workbooks-${buildTimestamp(new Date())}.json`,
  );
  const resultDocument = {
    baseUrl: options.baseUrl,
    mode: options.mode,
    visibility: options.visibility,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    totals: {
      discoveredProblems: problems.length,
      plannedWorkbooks: plans.length,
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
    },
    results: [],
  };

  await writeJson(resultPath, resultDocument);

  for (const plan of plans) {
    const record = {
      key: plan.key,
      title: plan.title,
      problemCount: plan.problems.length,
      problemNumbers: plan.problems.map((problem) => problem.number),
      status: 'pending',
      workbookId: null,
      error: null,
    };

    try {
      const existing = await client.findMyWorkbookByTitle(plan.title);
      if (existing && options.existing === 'skip') {
        record.status = 'skipped';
        record.workbookId = existing.id;
        resultDocument.totals.skipped += 1;
        console.log(`Skipped "${plan.title}" because it already exists as #${existing.id}.`);
      } else if (existing && options.existing === 'update') {
        const response = await client.updateWorkbook(existing.id, toWorkbookPayload(plan, options));
        record.status = 'updated';
        record.workbookId = response.workbook.id;
        resultDocument.totals.updated += 1;
        console.log(`Updated "${plan.title}" as workbook #${record.workbookId}.`);
      } else {
        const response = await client.createWorkbook(toWorkbookPayload(plan, options));
        record.status = 'created';
        record.workbookId = response.workbook.id;
        resultDocument.totals.created += 1;
        console.log(`Created "${plan.title}" as workbook #${record.workbookId}.`);
      }
    } catch (error) {
      record.status = 'failed';
      record.error = formatError(error);
      resultDocument.totals.failed += 1;
      console.error(`Failed "${plan.title}": ${record.error}`);
    }

    resultDocument.results.push(record);
    resultDocument.finishedAt = new Date().toISOString();
    await writeJson(resultPath, resultDocument);
  }

  console.log(`Results saved to ${path.relative(process.cwd(), resultPath)}`);
}

class ApiClient {
  constructor(baseUrl) {
    this.baseUrl = stripTrailingSlash(baseUrl);
    this.cookieHeader = '';
    this.accessToken = '';
  }

  async login(identifier, password) {
    const response = await this.request('/auth/login', {
      method: 'POST',
      body: {
        handleOrEmail: identifier,
        password,
        rememberMe: true,
      },
    });
    this.updateAccessToken(response);
  }

  async listAllProblems() {
    const all = [];
    let page = 1;

    while (true) {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(DEFAULT_PAGE_SIZE),
        publicOnly: '1',
        sort: 'number_asc',
      });
      const response = await this.request(`/problems?${params.toString()}`);
      const items = Array.isArray(response?.items) ? response.items : [];
      all.push(...items);

      const pagination = response?.pagination;
      const total = Number(pagination?.total ?? all.length);
      const pageSize = Number(pagination?.pageSize ?? DEFAULT_PAGE_SIZE);
      if (all.length >= total || items.length < pageSize) {
        break;
      }
      page += 1;
    }

    return all;
  }

  async findMyWorkbookByTitle(title) {
    const params = new URLSearchParams({
      page: '1',
      pageSize: '50',
      mine: 'true',
      search: title,
    });
    const response = await this.request(`/workbooks?${params.toString()}`);
    const items = Array.isArray(response?.items) ? response.items : [];
    return items.find((item) => item.title === title) ?? null;
  }

  async createWorkbook(payload) {
    return this.request('/workbooks', {
      method: 'POST',
      body: payload,
    });
  }

  async updateWorkbook(id, payload) {
    return this.request(`/workbooks/${id}`, {
      method: 'PATCH',
      body: payload,
    });
  }

  async refresh() {
    const response = await this.request(
      '/auth/refresh',
      { method: 'POST' },
      true,
    );
    this.updateAccessToken(response);
    return response;
  }

  async request(pathname, options = {}, skipRefresh = false) {
    const hasBody = options.body != null;
    const response = await fetch(`${this.baseUrl}${pathname}`, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookieHeader ? { Cookie: this.cookieHeader } : {}),
        ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
      },
      body: hasBody ? JSON.stringify(options.body) : undefined,
    });

    this.updateCookies(response);

    const rawText = await response.text();
    const data = rawText ? safeJsonParse(rawText) : null;

    if (!response.ok) {
      if (
        response.status === 401 &&
        !skipRefresh &&
        !pathname.startsWith('/auth/')
      ) {
        await this.refresh();
        return this.request(pathname, options, true);
      }

      const error = new Error(
        extractErrorMessage(data) ??
          `${response.status} ${response.statusText}`.trim(),
      );
      error.status = response.status;
      error.response = data;
      throw error;
    }

    return data;
  }

  updateAccessToken(payload) {
    if (typeof payload?.accessToken === 'string' && payload.accessToken) {
      this.accessToken = payload.accessToken;
      return;
    }

    if (payload && Object.prototype.hasOwnProperty.call(payload, 'accessToken')) {
      this.accessToken = '';
    }
  }

  updateCookies(response) {
    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [];

    if (!setCookies.length) {
      return;
    }

    const jar = new Map();
    if (this.cookieHeader) {
      for (const chunk of this.cookieHeader.split(/;\s*/)) {
        const [name, ...rest] = chunk.split('=');
        if (!name || !rest.length) {
          continue;
        }
        jar.set(name, rest.join('='));
      }
    }

    for (const cookie of setCookies) {
      const [cookiePair] = cookie.split(';');
      const separator = cookiePair.indexOf('=');
      if (separator <= 0) {
        continue;
      }
      const name = cookiePair.slice(0, separator);
      const value = cookiePair.slice(separator + 1);
      jar.set(name, value);
    }

    this.cookieHeader = [...jar.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }
}

function buildWorkbookPlans(problems, options) {
  const plans = [];

  if (options.mode === 'curated' || options.mode === 'all') {
    plans.push(...buildCuratedPlans(problems, options));
  }

  if (options.mode === 'tags' || options.mode === 'all') {
    plans.push(...buildTagPlans(problems, options));
  }

  const seenTitles = new Set();
  return plans.filter((plan) => {
    if (seenTitles.has(plan.title)) {
      return false;
    }
    seenTitles.add(plan.title);
    return true;
  });
}

function buildCuratedPlans(problems, options) {
  return CURATED_WORKBOOKS.map((blueprint) => {
    const selected = problems
      .filter((problem) => matchesBlueprint(problem, blueprint))
      .sort(compareProblemsForWorkbook)
      .slice(0, options.limitPerWorkbook);

    return {
      key: blueprint.key,
      title: blueprint.title,
      description: blueprint.description,
      problems: selected,
    };
  }).filter((plan) => plan.problems.length >= options.minProblems);
}

function buildTagPlans(problems, options) {
  const byTag = new Map();

  for (const problem of problems) {
    for (const tag of getProblemTagNames(problem)) {
      const key = normalizeTagKey(tag);
      if (!key) {
        continue;
      }
      const entry = byTag.get(key) ?? { tag, problems: [] };
      entry.problems.push(problem);
      byTag.set(key, entry);
    }
  }

  return [...byTag.values()]
    .filter((entry) => entry.problems.length >= options.tagMinProblems)
    .sort((left, right) => {
      const countDiff = right.problems.length - left.problems.length;
      if (countDiff !== 0) {
        return countDiff;
      }
      return left.tag.localeCompare(right.tag, 'ko');
    })
    .slice(0, options.tagLimit)
    .map((entry) => ({
      key: `tag-${normalizeTagKey(entry.tag)}`,
      title: `${getTagDisplayName(entry.tag)} 문제 모음`,
      description: `${getTagDisplayName(entry.tag)} 태그가 붙은 공개 문제를 난이도와 번호 순으로 모은 문제집입니다.`,
      problems: entry.problems
        .sort(compareProblemsForWorkbook)
        .slice(0, options.limitPerWorkbook),
    }))
    .filter((plan) => plan.problems.length >= options.minProblems);
}

function matchesBlueprint(problem, blueprint) {
  const difficulty = normalizeOptionalInteger(problem.difficulty);
  if (
    typeof blueprint.minDifficulty === 'number' &&
    difficulty !== null &&
    difficulty < blueprint.minDifficulty
  ) {
    return false;
  }

  if (
    typeof blueprint.maxDifficulty === 'number' &&
    difficulty !== null &&
    difficulty > blueprint.maxDifficulty
  ) {
    return false;
  }

  const problemTags = new Set(getProblemTagNames(problem).map(normalizeTagKey));
  return blueprint.tags.some((tag) => problemTags.has(normalizeTagKey(tag)));
}

function toWorkbookPayload(plan, options) {
  return {
    title: plan.title,
    description: plan.description,
    visibility: options.visibility,
    problems: plan.problems.map((problem, index) => ({
      problemNumber: problem.number,
      order: index + 1,
    })),
  };
}

function getProblemTagNames(problem) {
  const tags = [];

  if (Array.isArray(problem.tags)) {
    for (const tag of problem.tags) {
      if (typeof tag?.name === 'string') {
        tags.push(tag.name);
      } else if (typeof tag === 'string') {
        tags.push(tag);
      }
    }
  }

  if (Array.isArray(problem.categories)) {
    for (const category of problem.categories) {
      if (typeof category === 'string') {
        tags.push(category);
      }
    }
  }

  return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
}

function compareProblemsForWorkbook(left, right) {
  const leftDifficulty = normalizeDifficulty(left.difficulty);
  const rightDifficulty = normalizeDifficulty(right.difficulty);
  if (leftDifficulty !== rightDifficulty) {
    return leftDifficulty - rightDifficulty;
  }
  return Number(left.number) - Number(right.number);
}

function normalizeDifficulty(value) {
  return Number.isInteger(value) ? value : 999;
}

function normalizeTagKey(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function getTagDisplayName(value) {
  const normalized = normalizeTagKey(value);
  return TAG_DISPLAY_NAMES.get(normalized) ?? String(value).trim();
}

function printPlan(plans, problems, options) {
  console.log(
    `Loaded ${problems.length} public problems. Planned ${plans.length} workbooks (${options.mode}).`,
  );
  if (options.source && options.uploadResults) {
    console.log(`Problem source: ${path.resolve(options.source)}`);
    console.log(`Upload results: ${path.resolve(options.uploadResults)}`);
  }

  for (const plan of plans) {
    const preview = plan.problems
      .slice(0, 8)
      .map((problem) => `#${problem.number}`)
      .join(', ');
    const suffix = plan.problems.length > 8 ? ', ...' : '';
    console.log(
      `- ${plan.title}: ${plan.problems.length} problems (${preview}${suffix})`,
    );
  }
}

function parseArgs(argv) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    source: '',
    uploadResults: '',
    identifier: process.env.LOJ_ADMIN_IDENTIFIER ?? '',
    password: process.env.LOJ_ADMIN_PASSWORD ?? '',
    visibility: 'PUBLIC',
    mode: 'curated',
    existing: 'update',
    minProblems: DEFAULT_MIN_PROBLEMS,
    limitPerWorkbook: DEFAULT_LIMIT_PER_WORKBOOK,
    tagMinProblems: DEFAULT_TAG_MIN_PROBLEMS,
    tagLimit: DEFAULT_TAG_LIMIT,
    resultsDir: DEFAULT_RESULTS_DIR,
    dryRun: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--':
        break;
      case '--base-url':
        options.baseUrl = requireValue(argv, ++index, arg);
        break;
      case '--source':
        options.source = requireValue(argv, ++index, arg);
        break;
      case '--upload-results':
        options.uploadResults = requireValue(argv, ++index, arg);
        break;
      case '--identifier':
        options.identifier = requireValue(argv, ++index, arg);
        break;
      case '--password':
        options.password = requireValue(argv, ++index, arg);
        break;
      case '--visibility':
        options.visibility = requireValue(argv, ++index, arg).toUpperCase();
        break;
      case '--mode':
        options.mode = requireValue(argv, ++index, arg);
        break;
      case '--existing':
        options.existing = requireValue(argv, ++index, arg);
        break;
      case '--min-problems':
        options.minProblems = parsePositiveInteger(
          requireValue(argv, ++index, arg),
          arg,
        );
        break;
      case '--limit-per-workbook':
        options.limitPerWorkbook = parsePositiveInteger(
          requireValue(argv, ++index, arg),
          arg,
        );
        break;
      case '--tag-min-problems':
        options.tagMinProblems = parsePositiveInteger(
          requireValue(argv, ++index, arg),
          arg,
        );
        break;
      case '--tag-limit':
        options.tagLimit = parsePositiveInteger(requireValue(argv, ++index, arg), arg);
        break;
      case '--results-dir':
        options.resultsDir = requireValue(argv, ++index, arg);
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--help':
        printHelp();
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!VALID_VISIBILITIES.has(options.visibility)) {
    throw new Error(`--visibility must be one of: ${[...VALID_VISIBILITIES].join(', ')}`);
  }

  if (!VALID_MODES.has(options.mode)) {
    throw new Error(`--mode must be one of: ${[...VALID_MODES].join(', ')}`);
  }

  if (!VALID_EXISTING_ACTIONS.has(options.existing)) {
    throw new Error(`--existing must be one of: ${[...VALID_EXISTING_ACTIONS].join(', ')}`);
  }

  return options;
}

function assertAuthOptions(options) {
  if (!options.identifier || !options.password) {
    throw new Error('Pass --identifier and --password, or set LOJ_ADMIN_IDENTIFIER and LOJ_ADMIN_PASSWORD.');
  }
}

function requireValue(argv, index, flag) {
  const value = argv[index];
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}.`);
  }
  return value;
}

function parsePositiveInteger(value, label) {
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return parsed;
}

async function loadProblemsFromUploadResults(sourceDir, uploadResultsPath) {
  const sourceRoot = path.resolve(sourceDir);
  const resultPath = await resolveUploadResultPath(uploadResultsPath);
  const resultDocument = JSON.parse(stripBom(await fs.readFile(resultPath, 'utf8')));
  if (!Array.isArray(resultDocument?.results)) {
    throw new Error(`Upload results file does not contain results: ${resultPath}`);
  }

  const problems = [];
  for (const entry of resultDocument.results) {
    if (
      entry?.status !== 'uploaded' ||
      typeof entry?.problemNumber !== 'number' ||
      entry.published === false
    ) {
      continue;
    }

    const bundlePath = resolveBundlePathForUploadEntry(sourceRoot, entry.file);
    const bundle = JSON.parse(stripBom(await fs.readFile(bundlePath, 'utf8')));
    problems.push({
      id: String(entry.problemNumber),
      number: entry.problemNumber,
      title:
        normalizeOptionalString(entry.title) ??
        normalizeOptionalString(bundle?.statement?.title) ??
        normalizeOptionalString(bundle?.source_title) ??
        path.basename(bundlePath, path.extname(bundlePath)),
      difficulty: normalizeOptionalInteger(bundle?.difficulty),
      problemTier: null,
      problemTierGroup: null,
      tags: normalizeTagList(bundle?.tags).map((name) => ({ name })),
      categories: normalizeTagList(bundle?.tags),
    });
  }

  return problems.sort(compareProblemsForWorkbook);
}

async function resolveUploadResultPath(uploadResultsPath) {
  const resolved = path.resolve(uploadResultsPath);
  const stat = await fs.stat(resolved);
  if (stat.isFile()) {
    return resolved;
  }

  if (!stat.isDirectory()) {
    throw new Error(`Upload results path is neither a file nor directory: ${resolved}`);
  }

  const entries = await fs.readdir(resolved, { withFileTypes: true });
  const resultFiles = entries
    .filter((entry) => entry.isFile() && /^upload-.+\.json$/i.test(entry.name))
    .map((entry) => path.join(resolved, entry.name))
    .sort((left, right) => right.localeCompare(left, 'en'));

  if (!resultFiles.length) {
    throw new Error(`No upload-*.json files found in ${resolved}`);
  }

  return resultFiles[0];
}

function resolveBundlePathForUploadEntry(sourceRoot, storedFile) {
  if (typeof storedFile !== 'string' || !storedFile.trim()) {
    throw new Error('Upload result entry is missing file.');
  }

  const direct = path.resolve(storedFile);
  if (direct.startsWith(sourceRoot)) {
    return direct;
  }

  return path.join(sourceRoot, path.basename(storedFile));
}

function normalizeTagList(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return [...new Set(
    value
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean),
  )];
}

function normalizeOptionalString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeOptionalInteger(value) {
  return Number.isInteger(value) ? value : null;
}

function printHelp() {
  console.log(`Create/update LOJ workbooks from public problems.

Usage:
  npm run tests:workbooks -- -- --base-url https://api.loj.kr --identifier <id> --password <password>
  npm run tests:workbooks -- -- --source tests\\creative_problem_bundle_exports_latest --upload-results tests\\upload-results --identifier <id> --password <password>

Options:
  --base-url <url>              API base URL (default: ${DEFAULT_BASE_URL})
  --source <path>               Optional local problem bundle directory
  --upload-results <path>       Optional upload result file or directory paired with --source
  --identifier <id>             Login handle or email
  --password <password>         Login password
  --visibility <PUBLIC|PRIVATE> Workbook visibility (default: PUBLIC)
  --mode <curated|tags|all>     Workbook generation mode (default: curated)
  --existing <update|skip|create>
                                What to do when my workbook with the same title exists (default: update)
  --min-problems <n>            Skip plans with fewer problems (default: ${DEFAULT_MIN_PROBLEMS})
  --limit-per-workbook <n>      Max problems per workbook (default: ${DEFAULT_LIMIT_PER_WORKBOOK})
  --tag-min-problems <n>        Min problems per tag workbook (default: ${DEFAULT_TAG_MIN_PROBLEMS})
  --tag-limit <n>               Max tag workbooks in tag/all mode (default: ${DEFAULT_TAG_LIMIT})
  --results-dir <path>          Result directory (default: ${DEFAULT_RESULTS_DIR})
  --dry-run                     Print plan without creating/updating
`);
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function buildTimestamp(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function stripTrailingSlash(value) {
  return value.replace(/\/+$/, '');
}

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function stripBom(value) {
  return value.charCodeAt(0) === 0xfeff ? value.slice(1) : value;
}

function extractErrorMessage(data) {
  const message = data?.message;
  if (Array.isArray(message)) {
    return message.join('; ');
  }
  if (typeof message === 'string') {
    return message;
  }
  if (typeof data?.error === 'string') {
    return data.error;
  }
  return null;
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error);
}

main().catch((error) => {
  console.error(formatError(error));
  process.exit(1);
});

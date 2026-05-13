<script setup lang="ts">
definePageMeta({ titleText: { ko: "채점 현황", en: "Judging Monitor" } });

const { user: sessionUser, fetchMe } = useSession();
const { text } = useLocale();
const { formatDateTime, getLanguageLabel, getVerdictClass, getVerdictLabel } =
  useUi();
const { connectSse } = useSseStream();

await fetchMe();

if (!sessionUser.value) {
  await navigateToLoginRedirect();
}

if (
  sessionUser.value?.role !== "ADMIN" &&
  sessionUser.value?.role !== "MODERATOR"
) {
  await navigateTo("/");
}

const recentPage = ref(1);
const recentPageSize = 20;
const recentKindFilter = ref("ALL");
const recentVerdictFilter = ref("ALL");

const recentKindOptions = computed(() => [
  { value: "ALL", label: text("전체", "All") },
  { value: "NORMAL", label: text("일반 제출", "Normal") },
  { value: "VERIFICATION", label: text("검증 제출", "Verification") },
]);

const recentVerdictOptions = computed(() => [
  { value: "ALL", label: text("전체 판정", "All verdicts") },
  { value: "CHECKER_ERROR", label: text("체커 에러", "Checker Error") },
  { value: "ACCEPTED", label: text("정답", "Accepted") },
  { value: "WRONG_ANSWER", label: text("오답", "Wrong Answer") },
  { value: "PARTIAL", label: text("부분 점수", "Partial") },
  { value: "COMPILATION_ERROR", label: text("컴파일 에러", "Compilation Error") },
  { value: "RUNTIME_ERROR", label: text("런타임 에러", "Runtime Error") },
  { value: "TIME_LIMIT_EXCEEDED", label: text("시간 초과", "Time Limit") },
  { value: "MEMORY_LIMIT_EXCEEDED", label: text("메모리 초과", "Memory Limit") },
  { value: "OUTPUT_LIMIT_EXCEEDED", label: text("출력 초과", "Output Limit") },
  { value: "PRESENTATION_ERROR", label: text("출력 형식", "Presentation Error") },
  { value: "SYSTEM_ERROR", label: text("시스템 에러", "System Error") },
]);

function buildJudgingQueryString() {
  const params = new URLSearchParams({
    recentPage: String(recentPage.value),
    recentPageSize: String(recentPageSize),
  });

  if (recentKindFilter.value !== "ALL") {
    params.set("recentKind", recentKindFilter.value);
  }

  if (recentVerdictFilter.value !== "ALL") {
    params.set("recentVerdict", recentVerdictFilter.value);
  }

  return params.toString();
}

const { data, refresh, status } = await useAsyncData(
  "admin-judging-overview",
  () =>
    useApi<any>(
      `/admin/submissions/judging?${buildJudgingQueryString()}`,
    ),
);

const counts = computed(
  () =>
    data.value?.counts ?? {
      active: 0,
      queued: 0,
      running: 0,
      verificationQueued: 0,
      verificationRunning: 0,
    },
);
const activeItems = computed(() => data.value?.activeItems ?? []);
const recentItems = computed(() => data.value?.recentItems ?? []);
const recentTotal = computed(() => data.value?.recentPagination?.total ?? 0);
const rejudgeProblemNumber = ref("");
const rejudgeSubmitting = ref(false);
const rejudgeAllSubmitting = ref(false);
const rejudgingSubmissionIds = ref(new Set<string>());
const rejudgeMessage = ref("");
const rejudgeError = ref("");

function formatRejudgeStartedMessage(
  label: string,
  response: any,
  fallbackCount = 0,
) {
  const queuedCount = Number(
    response?.dispatch?.queued ?? response?.task?.targetCount ?? fallbackCount,
  );
  const taskId = response?.task?.id ? String(response.task.id) : "";

  return text(
    "{label} 재채점을 시작했습니다. 대상 제출 {count}개{taskSuffix}",
    "Started rejudging {label}. Target submissions: {count}{taskSuffix}",
    {
      label,
      count: queuedCount,
      taskSuffix: taskId ? ` · task ${taskId}` : "",
    },
  );
}

async function submitProblemRejudge() {
  const rawProblemNumber = rejudgeProblemNumber.value.trim();
  const problemNumber = Number(rawProblemNumber);

  rejudgeMessage.value = "";
  rejudgeError.value = "";

  if (!Number.isInteger(problemNumber) || problemNumber < 1) {
    rejudgeError.value = text(
      "올바른 문제 번호를 입력하세요.",
      "Enter a valid problem number.",
    );
    return;
  }

  rejudgeSubmitting.value = true;

  try {
    const response = await useApi<any>(
      `/admin/problems/${problemNumber}/rejudge`,
      {
        method: "POST",
      },
    );
    const queuedCount = Number(
      response?.dispatch?.queued ?? response?.task?.targetCount ?? 0,
    );
    const taskId = response?.task?.id ? String(response.task.id) : "";

    rejudgeMessage.value = text(
      "#{problemNumber}번 문제 재채점을 시작했습니다. 대상 제출 {count}개{taskSuffix}",
      "Started rejudging problem #{problemNumber}. Target submissions: {count}{taskSuffix}",
      {
        problemNumber,
        count: queuedCount,
        taskSuffix: taskId ? ` · task ${taskId}` : "",
      },
    );
    rejudgeProblemNumber.value = "";
    await refresh();
    connectJudgingStream();
  } catch (error: any) {
    rejudgeError.value =
      error?.data?.message ??
      text("재채점을 시작하지 못했습니다.", "Failed to start rejudging.");
  } finally {
    rejudgeSubmitting.value = false;
  }
}

async function submitAllRejudge() {
  rejudgeMessage.value = "";
  rejudgeError.value = "";

  if (
    !window.confirm(
      text(
        "완료/실패 상태의 일반 제출만 다시 채점합니다. 검증 제출은 제외됩니다. 계속할까요?",
        "Rejudge every completed or failed normal submission. Verification submissions are excluded. Continue?",
      ),
    )
  ) {
    return;
  }

  rejudgeAllSubmitting.value = true;

  try {
    const response = await useApi<any>("/admin/submissions/rejudge-all", {
      method: "POST",
    });
    rejudgeMessage.value = formatRejudgeStartedMessage(
      text("일반 제출 전체", "all normal submissions"),
      response,
    );
    await refresh();
    connectJudgingStream();
  } catch (error: any) {
    rejudgeError.value =
      error?.data?.message ??
      text("전체 재채점을 시작하지 못했습니다.", "Failed to start full rejudge.");
  } finally {
    rejudgeAllSubmitting.value = false;
  }
}

async function submitSingleRejudge(item: any) {
  const submissionId = String(item?.id ?? "");
  if (!submissionId || rejudgingSubmissionIds.value.has(submissionId)) {
    return;
  }

  rejudgeMessage.value = "";
  rejudgeError.value = "";
  rejudgingSubmissionIds.value = new Set([
    ...rejudgingSubmissionIds.value,
    submissionId,
  ]);

  try {
    const response = await useApi<any>(
      `/admin/submissions/${submissionId}/rejudge`,
      {
        method: "POST",
      },
    );
    rejudgeMessage.value = formatRejudgeStartedMessage(
      `#${item?.problem?.number ?? "-"} ${item?.problem?.title ?? ""}`.trim(),
      response,
      1,
    );
    await refresh();
    connectJudgingStream();
  } catch (error: any) {
    rejudgeError.value =
      error?.data?.message ??
      text("제출 재채점을 시작하지 못했습니다.", "Failed to start submission rejudge.");
  } finally {
    const next = new Set(rejudgingSubmissionIds.value);
    next.delete(submissionId);
    rejudgingSubmissionIds.value = next;
  }
}

function getKindLabel(kind?: string) {
  if (kind === "VERIFICATION") {
    return text("검증", "Verification");
  }

  return text("일반", "Normal");
}

function getKindClass(kind?: string) {
  return kind === "VERIFICATION"
    ? "border-blue-500/20 bg-blue-500/10 text-blue-700"
    : "border-slate-500/20 bg-slate-500/10 text-slate-700";
}

function isDeletedProblem(problem: any) {
  return problem?.isDeleted === true;
}

function getProgressPercent(item: any) {
  return Math.max(
    0,
    Math.min(100, Number(item?.judgingProgress?.percent ?? 0)),
  );
}

function getProgressText(item: any) {
  const progress = item?.judgingProgress;
  if (!progress) {
    return "";
  }

  const fragments: string[] = [];

  if (progress.totalCases > 0) {
    fragments.push(
      text("완료 {completed} / {total}", "Completed {completed} / {total}", {
        completed: progress.completedCases,
        total: progress.totalCases,
      }),
    );
  }

  if (progress.currentCase) {
    fragments.push(
      text("현재 케이스 {caseIndex}", "Current case {caseIndex}", {
        caseIndex: progress.currentCase,
      }),
    );
  }

  if (progress.currentStatusDescription) {
    fragments.push(String(progress.currentStatusDescription));
  }

  return fragments.join(" · ");
}

let stopJudgingEvents: (() => void) | null = null;

function stopJudgingStream() {
  stopJudgingEvents?.();
  stopJudgingEvents = null;
}

function applyJudgingEvent(payload: any) {
  if (!payload) {
    return;
  }

  data.value = payload;
}

function connectJudgingStream() {
  if (!import.meta.client) {
    return;
  }

  stopJudgingStream();
  stopJudgingEvents = connectSse(
    `/admin/submissions/judging/events?${buildJudgingQueryString()}`,
    {
      "judge.snapshot": applyJudgingEvent,
    },
  );
}

watch(recentPage, async () => {
  await refresh();
  connectJudgingStream();
});

watch([recentKindFilter, recentVerdictFilter], async () => {
  if (recentPage.value !== 1) {
    recentPage.value = 1;
    return;
  }

  await refresh();
  connectJudgingStream();
});

onMounted(() => {
  connectJudgingStream();
});

onBeforeUnmount(() => {
  stopJudgingStream();
});
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="mb-2 text-3xl font-bold">
            {{ text("채점 현황", "Judging Monitor") }}
          </h1>
          <p class="text-muted-foreground">
            {{
              text(
                "일반 제출과 검증 제출을 모두 포함한 실시간 채점 상태를 확인합니다.",
                "Monitor both normal and verification submissions in real time.",
              )
            }}
          </p>
        </div>

        <button
          type="button"
          class="ui-button ui-button-outline"
          @click="refresh()"
        >
          {{ text("새로고침", "Refresh") }}
        </button>
      </div>

      <AdminNav current="judging" />

      <section class="ui-card mb-6">
        <div class="ui-card-header">
          <div class="ui-card-title">
            {{ text("문제 재채점", "Problem rejudge") }}
          </div>
          <div class="ui-card-description">
            {{
              text(
                "해당 문제의 완료/실패 상태인 모든 제출을 다시 채점합니다.",
                "Rejudge every completed or failed submission for the selected problem.",
              )
            }}
          </div>
        </div>
        <div class="ui-card-content space-y-4">
          <form
            class="flex flex-col gap-3 sm:flex-row"
            @submit.prevent="submitProblemRejudge"
          >
            <label class="sr-only" for="rejudge-problem-number">
              {{ text("문제 번호", "Problem number") }}
            </label>
            <input
              id="rejudge-problem-number"
              v-model="rejudgeProblemNumber"
              class="ui-input sm:max-w-48"
              inputmode="numeric"
              min="1"
              pattern="[0-9]*"
              placeholder="1013"
              type="number"
            />
            <button
              class="ui-button"
              :disabled="rejudgeSubmitting"
              type="submit"
            >
              {{
                rejudgeSubmitting
                  ? text("재채점 시작 중...", "Starting rejudge...")
                  : text("재채점 시작", "Start rejudge")
              }}
            </button>
          </form>

          <div v-if="rejudgeError" class="ui-alert ui-alert-destructive">
            {{ rejudgeError }}
          </div>
          <div v-if="rejudgeMessage" class="ui-alert">
            {{ rejudgeMessage }}
          </div>
        </div>
      </section>

      <section class="ui-card mb-6 border-destructive/30">
        <div class="ui-card-header">
          <div class="ui-card-title">
            {{ text("전체 재채점", "Full rejudge") }}
          </div>
          <div class="ui-card-description">
            {{
              text(
                "완료/실패 상태의 일반 제출만 다시 채점합니다. 검증 제출은 제외됩니다.",
                "Rejudge every completed or failed normal submission. Verification submissions are excluded.",
              )
            }}
          </div>
        </div>
        <div class="ui-card-content">
          <button
            type="button"
            class="ui-button ui-button-destructive"
            :disabled="rejudgeAllSubmitting"
            @click="submitAllRejudge"
          >
            {{
              rejudgeAllSubmitting
                ? text("전체 재채점 시작 중...", "Starting full rejudge...")
                : text("전체 재채점 시작", "Start full rejudge")
            }}
          </button>
        </div>
      </section>

      <section class="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("전체 활성 제출", "Active jobs") }}
            </div>
            <div class="ui-card-title text-2xl font-mono">
              {{ counts.active }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("대기", "Queued") }}
            </div>
            <div class="ui-card-title text-2xl font-mono">
              {{ counts.queued }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("실행 중", "Running") }}
            </div>
            <div class="ui-card-title text-2xl font-mono">
              {{ counts.running }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("검증 대기", "Verification queued") }}
            </div>
            <div class="ui-card-title text-2xl font-mono">
              {{ counts.verificationQueued }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("검증 실행 중", "Verification running") }}
            </div>
            <div class="ui-card-title text-2xl font-mono">
              {{ counts.verificationRunning }}
            </div>
          </div>
        </div>
      </section>

      <div class="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <section class="space-y-4">
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-xl font-semibold">
              {{ text("진행 중인 채점", "Active judging") }}
            </h2>
            <span class="text-sm text-muted-foreground">
              {{
                status === "pending"
                  ? text("불러오는 중...", "Loading...")
                  : text("{count}건", "{count} jobs", {
                      count: activeItems.length,
                    })
              }}
            </span>
          </div>

          <div v-if="activeItems.length === 0" class="ui-card">
            <div
              class="ui-card-content py-10 text-center text-sm text-muted-foreground"
            >
              {{
                text(
                  "현재 진행 중인 채점이 없습니다.",
                  "No submissions are currently being judged.",
                )
              }}
            </div>
          </div>

          <div v-else class="space-y-4">
            <article v-for="item in activeItems" :key="item.id" class="ui-card">
              <div class="ui-card-content space-y-4 pt-6">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0">
                    <NuxtLink
                      :to="`/submissions/${item.id}`"
                      class="font-semibold hover:underline"
                    >
                      #{{ item.problem.number }} {{ item.problem.title }}
                    </NuxtLink>
                    <span
                      v-if="isDeletedProblem(item.problem)"
                      class="mt-1 inline-flex ui-badge ui-badge-outline border-destructive/30 bg-destructive/10 text-destructive"
                    >
                      {{ text('삭제된 문제', 'Deleted problem') }}
                    </span>
                    <div class="mt-1 text-sm text-muted-foreground">
                      {{ item.user.displayName }} (@{{ item.user.handle }}) ·
                      {{ getLanguageLabel(item.languageKey) }} ·
                      {{ formatDateTime(item.submittedAt) }}
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getKindClass(item.kind),
                      ]"
                    >
                      {{ getKindLabel(item.kind) }}
                    </span>
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getVerdictClass(item.status, item.verdict),
                      ]"
                    >
                      {{ getVerdictLabel(item.status, item.verdict) }}
                    </span>
                    <button
                      v-if="item.status === 'COMPLETED' || item.status === 'FAILED'"
                      type="button"
                      class="ui-button ui-button-outline h-8 px-3 text-xs"
                      :disabled="rejudgingSubmissionIds.has(item.id)"
                      @click="submitSingleRejudge(item)"
                    >
                      {{
                        rejudgingSubmissionIds.has(item.id)
                          ? text("요청 중...", "Requesting...")
                          : text("재채점", "Rejudge")
                      }}
                    </button>
                  </div>
                </div>

                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-3 text-sm">
                    <span class="font-medium text-muted-foreground">
                      {{ getProgressText(item) || text("대기 중", "Waiting") }}
                    </span>
                    <span class="font-mono text-muted-foreground">
                      {{ getProgressPercent(item) }}%
                    </span>
                  </div>
                  <div class="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      class="h-full bg-primary transition-all duration-300"
                      :style="{ width: `${getProgressPercent(item)}%` }"
                    />
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>

        <section class="space-y-4">
          <div
            class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <h2 class="text-xl font-semibold">
                {{ text("최근 완료", "Recently finished") }}
              </h2>
              <p class="mt-1 text-sm text-muted-foreground">
                {{
                  text(
                    "검증 여부와 판정으로 최근 완료 채점을 필터링합니다.",
                    "Filter recently finished judging by kind and verdict.",
                  )
                }}
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <label class="sr-only" for="recent-kind-filter">
                {{ text("제출 종류", "Submission kind") }}
              </label>
              <select
                id="recent-kind-filter"
                v-model="recentKindFilter"
                class="ui-select w-full sm:w-36"
              >
                <option
                  v-for="option in recentKindOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>

              <label class="sr-only" for="recent-verdict-filter">
                {{ text("판정", "Verdict") }}
              </label>
              <select
                id="recent-verdict-filter"
                v-model="recentVerdictFilter"
                class="ui-select w-full sm:w-44"
              >
                <option
                  v-for="option in recentVerdictOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
            </div>
          </div>

          <div class="space-y-3">
            <article v-for="item in recentItems" :key="item.id" class="ui-card">
              <div class="ui-card-content space-y-3 pt-6">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0">
                    <NuxtLink
                      :to="`/submissions/${item.id}`"
                      class="font-medium hover:underline"
                    >
                      #{{ item.problem.number }} {{ item.problem.title }}
                    </NuxtLink>
                    <span
                      v-if="isDeletedProblem(item.problem)"
                      class="mt-1 inline-flex ui-badge ui-badge-outline border-destructive/30 bg-destructive/10 text-destructive"
                    >
                      {{ text('삭제된 문제', 'Deleted problem') }}
                    </span>
                    <div class="mt-1 text-sm text-muted-foreground">
                      {{ item.user.displayName }} (@{{ item.user.handle }}) ·
                      {{ getLanguageLabel(item.languageKey) }}
                    </div>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getKindClass(item.kind),
                      ]"
                    >
                      {{ getKindLabel(item.kind) }}
                    </span>
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getVerdictClass(item.status, item.verdict),
                      ]"
                    >
                      {{ getVerdictLabel(item.status, item.verdict) }}
                    </span>
                    <button
                      type="button"
                      class="ui-button ui-button-outline h-8 px-3 text-xs"
                      :disabled="rejudgingSubmissionIds.has(item.id)"
                      @click="submitSingleRejudge(item)"
                    >
                      {{
                        rejudgingSubmissionIds.has(item.id)
                          ? text("요청 중...", "Requesting...")
                          : text("재채점", "Rejudge")
                      }}
                    </button>
                  </div>
                </div>

                <div class="space-y-1 text-sm text-muted-foreground">
                  <div class="whitespace-nowrap">
                    {{ text("종료 시각", "Finished at") }}:
                    {{ item.finishedAt ? formatDateTime(item.finishedAt) : "-" }}
                  </div>
                  <div class="flex flex-wrap gap-x-4 gap-y-1">
                    <span class="whitespace-nowrap">
                      {{ text("점수", "Score") }}: {{ item.score }}
                    </span>
                    <span class="whitespace-nowrap">
                      {{ text("실행 시간", "Runtime") }}:
                      {{ formatRuntimeMs(item.runtimeMs, item.verdict) }}
                    </span>
                    <span class="whitespace-nowrap">
                      {{ text("메모리", "Memory") }}:
                      {{ formatMemoryKb(item.memoryKb, item.verdict) }}
                    </span>
                  </div>
                </div>
              </div>
            </article>
          </div>

          <PaginationControls
            v-model:page="recentPage"
            :page-size="recentPageSize"
            :total="recentTotal"
          />
        </section>
      </div>
    </main>
  </div>
</template>

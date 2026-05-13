<script setup lang="ts">
definePageMeta({ titleText: { ko: "제출 상세", en: "Submission Detail" } });

import { defineAsyncComponent } from "vue";

const AsyncCodeEditor = defineAsyncComponent(
  () => import("~/components/CodeEditor.client.vue"),
);

const route = useRoute();
const { user, fetchMe } = useSession();
const { text } = useLocale();
const {
  formatDateTime,
  formatSourceLength,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi();
const { connectSse } = useSseStream();
const { getProblemDisplayNumber, getProblemPath, rememberProblemReturn } = useProblemNavigation();

const submissionId = computed(() => String(route.params.id ?? ""));

await fetchMe();

if (!user.value) {
  await navigateToLoginRedirect();
}

const { data, refresh } = await useAsyncData(
  () => `submission-detail-${submissionId.value}`,
  () => useApi<any>(`/submissions/${submissionId.value}`),
  {
    watch: [submissionId],
  },
);

const submission = computed(() => data.value?.submission ?? null);
const canViewSource = computed(
  () => typeof submission.value?.sourceCode === "string",
);
const testcaseResults = computed(() => submission.value?.testcaseResults ?? []);
const subtaskResults = computed(() => submission.value?.subtaskResults ?? []);
const expandedCaseOutputKeys = ref(new Set<string>());
const testcaseDisplayOffset = computed(() => {
  const indexes = testcaseResults.value
    .map((item: any) => item?.caseIndex)
    .filter((caseIndex: unknown): caseIndex is number =>
      Number.isInteger(caseIndex),
    );
  return indexes.includes(0) ? 1 : 0;
});
const judgingProgress = computed(
  () => submission.value?.judgingProgress ?? null,
);
const isSubmissionPending = computed(() =>
  ["QUEUED", "RUNNING", "PENDING"].includes(
    submission.value?.status || submission.value?.verdict || "",
  ),
);
const judgingProgressPercent = computed(() =>
  Math.max(0, Math.min(100, Number(judgingProgress.value?.percent ?? 0))),
);
const judgingProgressMeta = computed(() => {
  if (!judgingProgress.value) {
    return "";
  }

  const fragments: string[] = [];
  const completed = Number(judgingProgress.value.completedCases ?? 0);
  const total = Number(judgingProgress.value.totalCases ?? 0);
  const processing = Number(judgingProgress.value.processingCases ?? 0);

  if (total > 0) {
    fragments.push(
      text("완료 {completed} / {total}", "Completed {completed} / {total}", {
        completed,
        total,
      }),
    );
  }

  if (processing > 0) {
    fragments.push(
      text("진행 {count}건", "{count} running", {
        count: processing,
      }),
    );
  }

  if (
    judgingProgress.value.queueDepth &&
    submission.value?.status === "QUEUED"
  ) {
    fragments.push(
      text("현재 대기열 {count}건", "{count} jobs in queue", {
        count: judgingProgress.value.queueDepth,
      }),
    );
  }

  return fragments.join(" · ");
});
const sourceLineCount = computed(() =>
  canViewSource.value
    ? Math.max(
        1,
        String(submission.value?.sourceCode ?? "").split(/\r\n|\r|\n/).length,
      )
    : 0,
);

function isDeletedProblem(problem: any) {
  return problem?.isDeleted === true;
}

let stopSubmissionEvents: (() => void) | null = null;
let completionReconcileTimer: ReturnType<typeof setTimeout> | null = null;

function stopSubmissionStream() {
  stopSubmissionEvents?.();
  stopSubmissionEvents = null;
}

function clearCompletionReconcileTimer() {
  if (!completionReconcileTimer) {
    return;
  }

  clearTimeout(completionReconcileTimer);
  completionReconcileTimer = null;
}

function scheduleCompletionReconcile() {
  if (completionReconcileTimer) {
    return;
  }

  completionReconcileTimer = setTimeout(() => {
    completionReconcileTimer = null;
    void refresh()
      .then(() => invalidateAfterTerminalSubmission(submission.value))
      .catch(() => undefined);
  }, 750);
}

function applySubmissionEvent(payload: any) {
  if (!payload?.submission) {
    return;
  }

  data.value = payload;
  if (!isSubmissionPending.value) {
    clearCompletionReconcileTimer();
    stopSubmissionStream();
    void invalidateAfterTerminalSubmission(payload.submission);
    return;
  }

  if (judgingProgressPercent.value >= 100) {
    scheduleCompletionReconcile();
  }
}

function connectSubmissionStream(id: string) {
  if (!import.meta.client) {
    return;
  }

  stopSubmissionStream();
  stopSubmissionEvents = connectSse(`/submissions/${id}/events`, {
    "submission.snapshot": applySubmissionEvent,
    "submission.progress": applySubmissionEvent,
    "submission.finished": applySubmissionEvent,
  });
}

function caseOutputKey(item: any) {
  return String(item?.id ?? item?.caseIndex ?? "");
}

function hasCaseOutput(item: any) {
  return Boolean(item?.stdoutPreview || item?.stderrPreview || hasVisibleCheckerMessage(item));
}

function hasVisibleCheckerMessage(item: any) {
  return Boolean(item?.checkerMessage && item?.verdict !== "ACCEPTED");
}

function isCaseOutputExpanded(item: any) {
  return expandedCaseOutputKeys.value.has(caseOutputKey(item));
}

function toggleCaseOutput(item: any) {
  const key = caseOutputKey(item);
  if (!key) {
    return;
  }

  const next = new Set(expandedCaseOutputKeys.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  expandedCaseOutputKeys.value = next;
}

function getCaseDisplayNumber(item: any) {
  const caseIndex = Number(item?.caseIndex);
  if (!Number.isInteger(caseIndex)) {
    return "-";
  }
  return caseIndex + testcaseDisplayOffset.value;
}

watch(
  () => [submissionId.value, isSubmissionPending.value] as const,
  ([id, pending]) => {
    if (pending) {
      connectSubmissionStream(id);
    } else {
      stopSubmissionStream();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  clearCompletionReconcileTimer();
  stopSubmissionStream();
});
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="submission" class="page-container space-y-6">
      <div>
        <NuxtLink
          to="/submissions"
          class="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          {{ text("제출 현황으로 돌아가기", "Back to submissions") }}
        </NuxtLink>

        <div
          class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"
        >
          <div>
            <h1 class="text-3xl font-bold">
              {{ text("제출 상세", "Submission Detail") }}
            </h1>
            <p class="mt-2 font-mono text-sm text-muted-foreground">
              {{ submission.id }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span
              :class="[
                'ui-badge ui-badge-outline',
                getVerdictClass(submission.status, submission.verdict),
              ]"
            >
              {{ getVerdictLabel(submission.status, submission.verdict) }}
            </span>
            <span class="ui-badge ui-badge-secondary">{{
              getLanguageLabel(submission.languageKey)
            }}</span>
            <span class="ui-badge ui-badge-outline">{{
              formatSourceLength(submission.sourceLength)
            }}</span>
          </div>
        </div>
      </div>

      <section class="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("문제", "Problem") }}
            </div>
            <NuxtLink
              v-if="!isDeletedProblem(submission.problem)"
              :to="getProblemPath(submission.problem)"
              class="ui-card-title text-lg hover:underline"
              @click="rememberProblemReturn(submission.problem)"
            >
              #{{ getProblemDisplayNumber(submission.problem) }} {{ submission.problem.title }}
            </NuxtLink>
            <div v-else class="ui-card-title text-lg">
              #{{ getProblemDisplayNumber(submission.problem) }} {{ submission.problem.title }}
            </div>
            <span
              v-if="isDeletedProblem(submission.problem)"
              class="ui-badge ui-badge-outline w-fit border-destructive/30 bg-destructive/10 text-destructive"
            >
              {{ text('삭제된 문제', 'Deleted problem') }}
            </span>
            <ProblemVisibilityBadge :visibility="submission.problem.visibility" />
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("사용자", "User") }}
            </div>
            <NuxtLink
              :to="`/profile/${submission.user.handle}`"
              class="ui-card-title text-lg hover:underline"
            >
              {{ submission.user.displayName }}
            </NuxtLink>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("제출 시각", "Submitted at") }}
            </div>
            <div class="ui-card-title text-lg">
              {{ formatDateTime(submission.submittedAt) }}
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("채점 완료", "Finished at") }}
            </div>
            <div class="ui-card-title text-lg">
              {{
                submission.finishedAt
                  ? formatDateTime(submission.finishedAt)
                  : "-"
              }}
            </div>
          </div>
        </div>
      </section>

      <section class="grid gap-4 md:grid-cols-3">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("점수", "Score") }}
            </div>
            <div class="ui-card-title text-xl font-mono">
              {{ submission.score }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("실행 시간", "Runtime") }}
            </div>
            <div class="ui-card-title text-xl font-mono">
              {{ formatRuntimeMs(submission.runtimeMs, submission.verdict) }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">
              {{ text("메모리", "Memory") }}
            </div>
            <div class="ui-card-title text-xl font-mono">
              {{ formatMemoryKb(submission.memoryKb, submission.verdict) }}
            </div>
          </div>
        </div>
      </section>

      <section v-if="judgingProgress && isSubmissionPending" class="ui-card">
        <div class="ui-card-header pb-2">
          <div class="ui-card-title text-lg">
            {{ text("채점 진행 상황", "Judging progress") }}
          </div>
        </div>
        <div class="ui-card-content space-y-3">
          <div class="flex items-center justify-between gap-3 text-sm">
            <span class="font-medium">
              {{ getVerdictLabel(submission.status, submission.verdict) }}
            </span>
            <span class="font-mono text-muted-foreground">
              {{ judgingProgressPercent }}%
            </span>
          </div>
          <div class="h-2 overflow-hidden rounded-full bg-muted">
            <div
              class="h-full bg-primary transition-all duration-300"
              :style="{ width: `${judgingProgressPercent}%` }"
            />
          </div>
          <div
            class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground"
          >
            <span v-if="false && judgingProgress.totalCases > 0">
              {{
                text(
                  "완료 {completed} / {total}",
                  "Completed {completed} / {total}",
                  {
                    completed: judgingProgress.completedCases,
                    total: judgingProgress.totalCases,
                  },
                )
              }}
            </span>
            <span v-if="judgingProgress.currentCase">
              {{
                text("현재 케이스 {caseIndex}", "Current case {caseIndex}", {
                  caseIndex: judgingProgress.currentCase,
                })
              }}
            </span>
            <span
              v-if="
                false &&
                judgingProgress.queueDepth &&
                judgingProgress.state === 'QUEUED'
              "
            >
              {{
                text("현재 대기열 {count}건", "{count} jobs in queue", {
                  count: judgingProgress.queueDepth,
                })
              }}
            </span>
          </div>
        </div>
      </section>

      <section v-if="subtaskResults.length > 0" class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">
            {{ text("부분문제 결과", "Subtask results") }}
          </div>
        </div>
        <div class="ui-card-content">
          <div class="overflow-x-auto border border-border">
            <table class="w-full caption-bottom text-sm">
              <thead>
                <tr class="border-b">
                  <th
                    class="h-12 w-24 px-4 text-left align-middle font-medium text-muted-foreground"
                  >
                    #
                  </th>
                  <th
                    class="h-12 px-4 text-left align-middle font-medium text-muted-foreground"
                  >
                    {{ text("부분문제", "Subtask") }}
                  </th>
                  <th
                    class="h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground"
                  >
                    {{ text("결과", "Result") }}
                  </th>
                  <th
                    class="h-12 w-28 px-4 text-right align-middle font-medium text-muted-foreground"
                  >
                    {{ text("점수", "Score") }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="item in subtaskResults"
                  :key="item.subtaskIndex"
                  class="border-b transition-colors hover:bg-muted/50"
                >
                  <td class="p-4 align-middle font-mono">
                    {{ item.subtaskIndex }}
                  </td>
                  <td class="p-4 align-middle">
                    <div class="font-medium">
                      {{ item.title || text("부분문제", "Subtask") }}
                    </div>
                    <div class="mt-1 font-mono text-xs text-muted-foreground">
                      cases {{ item.caseIndexes.join(", ") }}
                    </div>
                  </td>
                  <td class="p-4 align-middle">
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getVerdictClass(null, item.verdict),
                      ]"
                    >
                      {{ getVerdictLabel(null, item.verdict) }}
                    </span>
                  </td>
                  <td
                    class="p-4 text-right align-middle font-mono text-muted-foreground"
                  >
                    {{ item.score }} / {{ item.maxScore }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">
            {{ text("소스 코드", "Source code") }}
          </div>
        </div>
        <div class="ui-card-content">
          <div
            v-if="canViewSource"
            class="overflow-hidden border border-border bg-card shadow-sm"
          >
            <div
              class="flex items-center justify-between border-b border-border bg-muted px-4 py-2 text-xs text-muted-foreground"
            >
              <span class="font-medium">{{
                getLanguageLabel(submission.languageKey)
              }}</span>
              <span class="font-mono">
                {{
                  text("줄 수 {count}", "{count} lines", {
                    count: sourceLineCount,
                  })
                }}
              </span>
            </div>

            <ClientOnly>
              <AsyncCodeEditor
                :model-value="submission.sourceCode"
                :language-key="submission.languageKey"
                readonly
              />
              <template #fallback>
                <pre
                  class="max-h-[400px] overflow-auto bg-muted px-4 py-3 font-mono text-sm leading-6 whitespace-pre"
                  >{{ submission.sourceCode }}</pre
                >
              </template>
            </ClientOnly>
          </div>
          <div v-else class="text-sm text-muted-foreground">
            {{
              text(
                "코드는 작성자와 운영진만 볼 수 있습니다.",
                "Only the author and staff can view the source code.",
              )
            }}
          </div>
        </div>
      </section>

      <section
        v-if="submission.compilerOutput"
        class="grid gap-4"
      >
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">
              {{
                submission.verdict === "CHECKER_ERROR"
                  ? text("체커 메시지", "Checker message")
                  : text("컴파일 출력", "Compiler output")
              }}
            </div>
          </div>
          <div class="ui-card-content">
            <pre
              class="max-h-[280px] overflow-auto border border-border bg-muted p-4 font-mono text-xs leading-6 whitespace-pre"
              >{{ submission.compilerOutput }}</pre
            >
          </div>
        </div>

      </section>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">
            {{ text("테스트케이스 결과", "Test case results") }}
          </div>
        </div>
        <div class="ui-card-content">
          <div
            v-if="testcaseResults.length === 0"
            class="text-sm text-muted-foreground"
          >
            {{
              text(
                "표시할 테스트케이스 결과가 없습니다.",
                "There are no test case results to show.",
              )
            }}
          </div>
          <div v-else class="overflow-x-auto border border-border">
            <table class="w-full caption-bottom text-sm">
              <thead>
                <tr class="border-b">
                  <th
                    class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground"
                  >
                    #
                  </th>
                  <th
                    class="h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground"
                  >
                    {{ text("결과", "Result") }}
                  </th>
                  <th
                    class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground"
                  >
                    {{ text("시간", "Runtime") }}
                  </th>
                  <th
                    class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground"
                  >
                    {{ text("메모리", "Memory") }}
                  </th>
                  <th
                    class="h-12 w-28 px-4 text-right align-middle font-medium text-muted-foreground"
                  >
                    stdout/stderr
                  </th>
                </tr>
              </thead>
              <tbody>
                <template
                  v-for="item in testcaseResults"
                  :key="item.id"
                >
                  <tr class="border-b transition-colors hover:bg-muted/50">
                    <td class="p-4 align-middle font-mono">
                      {{ getCaseDisplayNumber(item) }}
                    </td>
                    <td class="p-4 align-middle">
                      <span
                        :class="[
                          'ui-badge ui-badge-outline',
                          getVerdictClass(null, item.verdict),
                        ]"
                      >
                        {{ getVerdictLabel(null, item.verdict) }}
                      </span>
                    </td>
                    <td
                      class="p-4 text-right align-middle font-mono text-muted-foreground"
                    >
                      {{ formatRuntimeMs(item.runtimeMs, item.verdict) }}
                    </td>
                    <td
                      class="p-4 text-right align-middle font-mono text-muted-foreground"
                    >
                      {{ formatMemoryKb(item.memoryKb, item.verdict) }}
                    </td>
                    <td class="p-4 text-right align-middle">
                      <button
                        v-if="hasCaseOutput(item)"
                        type="button"
                        class="ui-button ui-button-outline ui-button-size-sm"
                        @click="toggleCaseOutput(item)"
                      >
                        {{
                          isCaseOutputExpanded(item)
                            ? text("접기", "Hide")
                            : text("보기", "View")
                        }}
                      </button>
                      <span v-else class="font-mono text-muted-foreground">
                        -
                      </span>
                    </td>
                  </tr>
                  <tr
                    v-if="hasCaseOutput(item) && isCaseOutputExpanded(item)"
                    class="border-b bg-muted/30"
                  >
                    <td colspan="5" class="p-4">
                      <div class="grid gap-4 lg:grid-cols-2">
                        <div v-if="hasVisibleCheckerMessage(item)">
                          <div
                            class="mb-2 text-xs font-semibold text-muted-foreground"
                          >
                            checker
                          </div>
                          <pre
                            class="max-h-[260px] overflow-auto border border-border bg-background p-4 font-mono text-xs leading-6 whitespace-pre"
                            >{{ item.checkerMessage }}</pre
                          >
                        </div>
                        <div v-if="item.stdoutPreview">
                          <div
                            class="mb-2 text-xs font-semibold text-muted-foreground"
                          >
                            stdout
                          </div>
                          <pre
                            class="max-h-[260px] overflow-auto border border-border bg-background p-4 font-mono text-xs leading-6 whitespace-pre"
                            >{{ item.stdoutPreview }}</pre
                          >
                        </div>
                        <div v-if="item.stderrPreview">
                          <div
                            class="mb-2 text-xs font-semibold text-muted-foreground"
                          >
                            stderr
                          </div>
                          <pre
                            class="max-h-[260px] overflow-auto border border-border bg-background p-4 font-mono text-xs leading-6 whitespace-pre"
                            >{{ item.stderrPreview }}</pre
                          >
                        </div>
                      </div>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">
        {{ text("제출을 찾을 수 없습니다.", "Submission not found.") }}
      </div>
    </main>
  </div>
</template>

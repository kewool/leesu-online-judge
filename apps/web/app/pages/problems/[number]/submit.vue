<script setup lang="ts">
import { Play } from "lucide-vue-next";
import { defineAsyncComponent } from "vue";
import {
  DEFAULT_LANGUAGE_KEY,
  getLanguageTemplate,
} from "~/composables/useLanguageCatalog";

const AsyncCodeEditor = defineAsyncComponent(
  () => import("~/components/CodeEditor.client.vue"),
);
const AsyncTurnstileWidget = defineAsyncComponent(
  () => import("~/components/TurnstileWidget.client.vue"),
);

definePageMeta({
  titleText: { ko: "코드 제출", en: "Submit Code" },
  alias: ["/ai-ml/problems/:number/submit"],
  validate: (route) => /^\d+$/.test(String(route.params.number ?? "")),
});

const route = useRoute();
const { user, fetchMe } = useSession();
const { text } = useLocale();
const {
  getTierClass,
  hasProblemTier,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi();
const { connectSse } = useSseStream();
const { getProblemDisplayNumber, getProblemPath } = useProblemNavigation();

const problemNumber = computed(() => String(route.params.number));
const isAiMlProblemRoute = computed(() => route.path.startsWith("/ai-ml/problems/"));
const problemDetailEndpoint = computed(() =>
  isAiMlProblemRoute.value
    ? `/problems/track/AI_ML/${problemNumber.value}`
    : `/problems/track/ALGORITHM/${problemNumber.value}`,
);

await fetchMe();

if (!user.value) {
  await navigateToLoginRedirect();
}

const [{ data: problemData }, { data: languagesData }] = await Promise.all([
  useAsyncData(
    () => `submit-problem-${isAiMlProblemRoute.value ? "ai-ml" : "algorithm"}-${problemNumber.value}`,
    () => useApi<any>(problemDetailEndpoint.value),
  ),
  useAsyncData("submit-languages", () => useApi<any>("/languages")),
]);

const problem = computed(() => problemData.value?.problem);
const problemBasePath = computed(() => {
  if (!problem.value) {
    return isAiMlProblemRoute.value
      ? `/ai-ml/problems/${problemNumber.value}`
      : `/problems/${problemNumber.value}`;
  }

  return getProblemPath(problem.value);
});
const problemNumberLabel = computed(() =>
  problem.value ? `#${getProblemDisplayNumber(problem.value)}` : `#${problemNumber.value}`,
);
const languages = computed(() => languagesData.value?.items ?? []);
const isOwnPublishedProblem = computed(
  () =>
    !!user.value &&
    !!problem.value &&
    problem.value.visibility === "PUBLIC" &&
    problem.value.createdBy?.id === user.value.id,
);

const languageKey = ref(DEFAULT_LANGUAGE_KEY);
const sourceCode = ref(getLanguageTemplate(DEFAULT_LANGUAGE_KEY));
const isSubmitting = ref(false);
const result = ref<any>(null);
const initializedDefaultLanguage = ref(false);
const errorMessage = ref("");
const captchaRequired = ref(false);
const captchaSiteKey = ref("");
const captchaToken = ref("");
const turnstileWidget = ref<{ reset?: () => void } | null>(null);
const isResultPending = computed(() =>
  ["QUEUED", "RUNNING", "PENDING"].includes(
    result.value?.status || result.value?.verdict || "",
  ),
);
const isSubmitLocked = computed(
  () => isSubmitting.value || isResultPending.value,
);
const judgingProgress = computed(() => result.value?.judgingProgress ?? null);
const judgingProgressPercent = computed(() =>
  Math.max(0, Math.min(100, Number(judgingProgress.value?.percent ?? 0))),
);
const judgingProgressLabel = computed(() => {
  if (!judgingProgress.value) {
    return "";
  }

  if (judgingProgress.value.state === "QUEUED") {
    return text("대기 중", "Queued");
  }

  if (judgingProgress.value.state === "RUNNING") {
    return text("채점 중", "Running");
  }

  return getVerdictLabel(result.value?.status, result.value?.verdict);
});

const editorLineCount = computed(() =>
  Math.max(1, sourceCode.value.split(/\r\n|\r|\n/).length),
);

watch(
  languages,
  (items) => {
    if (!items.length) return;
    const preferredKey = user.value?.preferredLanguage || DEFAULT_LANGUAGE_KEY;
    const initialKey =
      items.find((item: any) => item.key === preferredKey)?.key || items[0].key;
    if (!initializedDefaultLanguage.value) {
      languageKey.value = initialKey;
      sourceCode.value = getLanguageTemplate(initialKey);
      initializedDefaultLanguage.value = true;
      return;
    }
    if (!items.find((item: any) => item.key === languageKey.value)) {
      languageKey.value = initialKey;
      sourceCode.value = getLanguageTemplate(initialKey);
    }
  },
  { immediate: true },
);

watch(languageKey, (value) => {
  if (!result.value) {
    sourceCode.value = getLanguageTemplate(value) || sourceCode.value;
  }
});

async function fetchSubmission(id: string) {
  const detail = await useApi<any>(`/submissions/${id}`);
  result.value = detail.submission;
  void invalidateAfterTerminalSubmission(detail.submission);
  return detail.submission;
}

let stopResultEvents: (() => void) | null = null;
let completionReconcileTimer: ReturnType<typeof setTimeout> | null = null;

function stopResultStream() {
  stopResultEvents?.();
  stopResultEvents = null;
}

function clearCompletionReconcileTimer() {
  if (!completionReconcileTimer) {
    return;
  }

  clearTimeout(completionReconcileTimer);
  completionReconcileTimer = null;
}

function scheduleCompletionReconcile(submissionId: string) {
  if (completionReconcileTimer) {
    return;
  }

  completionReconcileTimer = setTimeout(() => {
    completionReconcileTimer = null;
    void fetchSubmission(submissionId).catch(() => undefined);
  }, 750);
}

function applySubmissionEvent(payload: any) {
  if (!payload?.submission) {
    return;
  }

  result.value = payload.submission;
  if (!isResultPending.value) {
    clearCompletionReconcileTimer();
    stopResultStream();
    void invalidateAfterTerminalSubmission(payload.submission);
    return;
  }

  if (judgingProgressPercent.value >= 100) {
    scheduleCompletionReconcile(payload.submission.id);
  }
}

function connectResultStream(submissionId: string) {
  if (!import.meta.client) {
    return;
  }

  stopResultStream();
  stopResultEvents = connectSse(`/submissions/${submissionId}/events`, {
    "submission.snapshot": applySubmissionEvent,
    "submission.progress": applySubmissionEvent,
    "submission.finished": applySubmissionEvent,
  });
}

watch(
  () => result.value?.id,
  (submissionId) => {
    if (submissionId) {
      connectResultStream(submissionId);
    } else {
      stopResultStream();
    }
  },
);

onBeforeUnmount(() => {
  clearCompletionReconcileTimer();
  stopResultStream();
});

async function submitCode() {
  if (!problem.value) return;
  if (isSubmitLocked.value) return;

  if (isOwnPublishedProblem.value) {
    errorMessage.value = text(
      "작성한 공개 문제는 제출할 수 없습니다.",
      "You cannot submit your own published problem.",
    );
    return;
  }

  isSubmitting.value = true;
  errorMessage.value = "";
  result.value = null;

  try {
    const response = await useApi<any>("/submissions", {
      method: "POST",
      body: {
        problemNumber: problem.value.number,
        sourceCode: sourceCode.value,
        languageKey: languageKey.value,
        captchaToken: captchaToken.value || undefined,
      },
    });

    captchaRequired.value = false;
    captchaSiteKey.value = "";
    captchaToken.value = "";
    result.value = response.submission;
    watchSubmissionProgressForInvalidation(response.submission);
    await fetchSubmission(response.submission.id);
  } catch (error: any) {
    const code = error?.data?.code;
    if (code === "captcha_required" || code === "captcha_invalid") {
      captchaRequired.value = true;
      captchaSiteKey.value = error?.data?.captchaSiteKey ?? "";
      captchaToken.value = "";
      errorMessage.value =
        error?.data?.message ??
        text("추가 확인이 필요합니다.", "Additional verification is required.");
      await nextTick();
      turnstileWidget.value?.reset?.();
      return;
    }

    errorMessage.value =
      error?.data?.message ?? text("제출하지 못했습니다.", "Failed to submit.");
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="problem" class="page-container">
      <NuxtLink
        :to="problemBasePath"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        {{ text("문제로 돌아가기", "Back to problem") }}
      </NuxtLink>

      <div class="grid gap-6 lg:grid-cols-3">
        <div class="lg:col-span-1">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="mb-2 flex items-center gap-2">
                <span class="font-mono text-sm text-muted-foreground"
                  >{{ problemNumberLabel }}</span
                >
              </div>
              <div class="flex items-start justify-between gap-3">
                <div class="ui-card-title">{{ problem.title }}</div>
                <span
                  v-if="hasProblemTier(problem.problemTier)"
                  :class="[
                    'ui-badge ui-badge-outline shrink-0',
                    getTierClass(problem.problemTier),
                  ]"
                >
                  {{ problem.problemTier }}
                </span>
              </div>
              <div class="ui-card-description">
                {{
                  text(
                    "시간: {time} | 메모리: {memory}",
                    "Time: {time} | Memory: {memory}",
                    { time: problem.timeLimit, memory: problem.memoryLimit },
                  )
                }}
              </div>
            </div>
            <div class="ui-card-content">
              <h4 class="mb-2 font-medium">
                {{ text("문제 설명", "Statement") }}
              </h4>
              <div
                class="ui-markdown line-clamp-6"
                v-html="
                  useMarkdown(
                    problem.summary ||
                      problem.description ||
                      problem.statementMd,
                    { math: true },
                  )
                "
              />
            </div>
          </div>
        </div>

        <div class="space-y-4 lg:col-span-2">
          <div
            class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <select v-model="languageKey" class="ui-select w-full sm:w-40">
              <option
                v-for="language in languages"
                :key="language.key"
                :value="language.key"
              >
                {{ language.label }}
              </option>
            </select>

            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              :disabled="
                isOwnPublishedProblem ||
                isSubmitLocked ||
                (captchaRequired && !!captchaSiteKey && !captchaToken)
              "
              @click="submitCode"
            >
              <Play class="h-4 w-4" />
              {{
                isSubmitting
                  ? text("채점 중...", "Judging...")
                  : isResultPending
                    ? text("채점 대기 중...", "Waiting...")
                    : text("제출", "Submit")
              }}
            </button>
          </div>

          <div
            v-if="isOwnPublishedProblem"
            class="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
          >
            {{
              text(
                "작성한 공개 문제는 제출하거나 점수에 반영할 수 없습니다.",
                "You cannot submit your own published problem or gain score from it.",
              )
            }}
          </div>

          <div
            v-if="errorMessage"
            class="rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            {{ errorMessage }}
          </div>

          <div class="overflow-hidden border border-border bg-card shadow-sm">
            <div
              class="flex items-center justify-between border-b border-border bg-muted px-4 py-2 text-xs text-muted-foreground"
            >
              <span class="font-medium">{{
                getLanguageLabel(languageKey)
              }}</span>
              <span class="font-mono">
                {{
                  text("줄 수 {count}", "{count} lines", {
                    count: editorLineCount,
                  })
                }}
              </span>
            </div>

            <ClientOnly>
              <AsyncCodeEditor
                v-model="sourceCode"
                :language-key="languageKey"
                :placeholder="
                  text('코드를 작성하세요...', 'Write your code...')
                "
              />
              <template #fallback>
                <textarea
                  v-model="sourceCode"
                  class="min-h-[320px] w-full resize-none border-0 bg-transparent px-4 py-3 font-mono text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground md:min-h-[400px]"
                  :placeholder="
                    text('코드를 작성하세요...', 'Write your code...')
                  "
                  spellcheck="false"
                  autocapitalize="off"
                  autocomplete="off"
                  autocorrect="off"
                  wrap="off"
                  style="tab-size: 2"
                />
              </template>
            </ClientOnly>
          </div>

          <div v-if="captchaRequired" class="ui-card">
            <div class="ui-card-header pb-2">
              <div class="ui-card-title text-base">
                {{ text("추가 확인", "Additional verification") }}
              </div>
              <div class="ui-card-description">
                {{
                  text(
                    "제출을 계속하려면 아래 확인을 완료하세요.",
                    "Complete the check below to continue your submission.",
                  )
                }}
              </div>
            </div>
            <div class="ui-card-content">
              <AsyncTurnstileWidget
                v-if="captchaSiteKey"
                ref="turnstileWidget"
                v-model:token="captchaToken"
                :site-key="captchaSiteKey"
              />
              <div v-else class="text-sm text-muted-foreground">
                {{
                  text(
                    "확인 도구가 아직 설정되지 않았습니다.",
                    "Verification is not configured yet.",
                  )
                }}
              </div>
            </div>
          </div>

          <div v-if="result" class="ui-card">
            <div class="ui-card-header pb-2">
              <div class="ui-card-title flex items-center gap-2 text-lg">
                {{ text("결과:", "Result:") }}
                <span
                  :class="[
                    'ui-badge ui-badge-outline',
                    getVerdictClass(result.status, result.verdict),
                  ]"
                >
                  {{ getVerdictLabel(result.status, result.verdict) }}
                </span>
              </div>
            </div>
            <div class="ui-card-content">
              <div
                v-if="judgingProgress && isResultPending"
                class="mb-4 space-y-3"
              >
                <div class="flex items-center justify-between gap-3 text-sm">
                  <span class="font-medium">
                    {{ judgingProgressLabel }}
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
                  <span v-if="judgingProgress.currentCase">
                    {{
                      text(
                        "현재 케이스 {caseIndex}",
                        "Current case {caseIndex}",
                        {
                          caseIndex: judgingProgress.currentCase,
                        },
                      )
                    }}
                  </span>
                  <span
                    v-if="
                      judgingProgress.estimatedWaitMs &&
                      judgingProgress.state === 'QUEUED'
                    "
                  >
                    {{
                      text(
                        "예상 대기 약 {seconds}초",
                        "About {seconds}s wait",
                        {
                          seconds: Math.max(
                            1,
                            Math.round(judgingProgress.estimatedWaitMs / 1000),
                          ),
                        },
                      )
                    }}
                  </span>
                </div>
              </div>

              <div class="flex flex-wrap gap-4 text-sm">
                <div>
                  <span class="text-muted-foreground">{{
                    text("언어:", "Language:")
                  }}</span>
                  <span class="font-mono">{{
                    getLanguageLabel(result.languageKey)
                  }}</span>
                </div>
                <div>
                  <span class="text-muted-foreground">{{
                    text("실행 시간:", "Runtime:")
                  }}</span>
                  <span class="font-mono">{{
                    formatRuntimeMs(result.runtimeMs, result.verdict)
                  }}</span>
                </div>
                <div>
                  <span class="text-muted-foreground">{{
                    text("메모리:", "Memory:")
                  }}</span>
                  <span class="font-mono">
                    {{ formatMemoryKb(result.memoryKb, result.verdict) }}
                  </span>
                </div>
              </div>
              <div class="mt-4 flex flex-wrap gap-2">
                <NuxtLink
                  :to="`/submissions/${result.id}`"
                  class="ui-button ui-button-default ui-button-size-sm"
                >
                  {{ text("제출 상세 보기", "View submission") }}
                </NuxtLink>
                <NuxtLink
                  to="/submissions"
                  class="ui-button ui-button-outline ui-button-size-sm"
                >
                  {{ text("제출 목록 보기", "View submissions") }}
                </NuxtLink>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">
        {{ text("문제를 찾을 수 없습니다.", "Problem not found.") }}
      </div>
    </main>
  </div>
</template>

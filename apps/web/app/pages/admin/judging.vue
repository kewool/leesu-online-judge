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

const { data, refresh, status } = await useAsyncData(
  "admin-judging-overview",
  () =>
    useApi<any>(
      `/admin/submissions/judging?recentPage=${recentPage.value}&recentPageSize=${recentPageSize}`,
    ),
  {
    watch: [recentPage],
  },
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
  const params = new URLSearchParams({
    recentPage: String(recentPage.value),
    recentPageSize: String(recentPageSize),
  });
  stopJudgingEvents = connectSse(
    `/admin/submissions/judging/events?${params.toString()}`,
    {
      "judge.snapshot": applyJudgingEvent,
    },
  );
}

watch(recentPage, async () => {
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
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-xl font-semibold">
              {{ text("최근 완료", "Recently finished") }}
            </h2>
            <span class="text-sm text-muted-foreground">
              {{ text("검증 포함", "Includes verification") }}
            </span>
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

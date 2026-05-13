<script setup lang="ts">
definePageMeta({ titleText: { ko: '제출 현황', en: 'Submissions' } })

const { getLanguageLabel, getVerdictClass, getVerdictLabel, formatDateTime, formatSourceLength } = useUi()
const { text } = useLocale()
const { connectSse } = useSseStream()
const { getProblemDisplayNumber, getProblemPath, rememberProblemReturn } = useProblemNavigation()

const search = ref('')
const statusFilter = ref('all')
const languageFilter = ref('all')
const page = ref(1)
const pageSize = 20

watch([search, statusFilter, languageFilter], () => {
  page.value = 1
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (search.value.trim()) {
    params.set('search', search.value.trim())
  }

  if (statusFilter.value !== 'all') {
    params.set('verdict', statusFilter.value)
  }

  if (languageFilter.value !== 'all') {
    params.set('languageKey', languageFilter.value)
  }

  return params.toString()
})

const [{ data, refresh }, { data: languagesData }] = await Promise.all([
  useAsyncData(
    () => `submissions-page-${queryString.value}`,
    () => useApi<any>(`/submissions?${queryString.value}`),
    { watch: [queryString] },
  ),
  useAsyncData('submissions-languages', () => useApi<{ items: Array<{ key: string; label: string }> }>('/languages')),
])

const submissions = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })
const languages = computed(() => languagesData.value?.items ?? [])
const pendingSubmissionStreamIds = computed(
  () => submissions.value
    .filter((submission: any) => isSubmissionPending(submission) && canViewSubmissionDetail(submission))
    .map((submission: any) => String(submission.id))
    .filter(Boolean),
)

const submissionStreams = new Map<string, () => void>()
const completionReconcileTimers = new Map<string, ReturnType<typeof setTimeout>>()

function isSubmissionPending(submission: any) {
  return ['QUEUED', 'RUNNING', 'PENDING'].includes(submission?.status || submission?.verdict || '')
}

function canViewSubmissionDetail(submission: any) {
  return submission?.canViewDetail === true
}

function isDeletedProblem(problem: any) {
  return problem?.isDeleted === true
}

async function openSubmissionDetail(submission: any) {
  if (!canViewSubmissionDetail(submission)) {
    return
  }

  await navigateTo(`/submissions/${submission.id}`)
}

function applySubmissionEvent(payload: any) {
  const updated = payload?.submission
  if (!updated?.id || !Array.isArray(data.value?.items)) {
    return
  }

  data.value = {
    ...data.value,
    items: data.value.items.map((submission: any) =>
      submission.id === updated.id
        ? {
            ...submission,
            status: updated.status,
            verdict: updated.verdict,
            score: updated.score,
            runtimeMs: updated.runtimeMs,
            memoryKb: updated.memoryKb,
            finishedAt: updated.finishedAt,
            judgingProgress: updated.judgingProgress,
          }
        : submission,
    ),
  }

  if (!isSubmissionPending(updated)) {
    clearCompletionReconcileTimer(String(updated.id))
    stopSubmissionStream(String(updated.id))
    void invalidateAfterTerminalSubmission(updated)
    return
  }

  if (Number(updated.judgingProgress?.percent ?? 0) >= 100) {
    scheduleCompletionReconcile(String(updated.id))
  }
}

function clearCompletionReconcileTimer(id: string) {
  const timer = completionReconcileTimers.get(id)
  if (!timer) {
    return
  }

  clearTimeout(timer)
  completionReconcileTimers.delete(id)
}

function scheduleCompletionReconcile(id: string) {
  if (completionReconcileTimers.has(id)) {
    return
  }

  const timer = setTimeout(() => {
    completionReconcileTimers.delete(id)
    void refresh().catch(() => undefined)
  }, 750)
  completionReconcileTimers.set(id, timer)
}

function stopSubmissionStream(id: string) {
  const stop = submissionStreams.get(id)
  if (!stop) {
    return
  }

  stop()
  submissionStreams.delete(id)
}

function stopAllSubmissionStreams() {
  for (const id of submissionStreams.keys()) {
    stopSubmissionStream(id)
  }
  for (const id of completionReconcileTimers.keys()) {
    clearCompletionReconcileTimer(id)
  }
}

function syncSubmissionStreams(ids: string[]) {
  if (!import.meta.client) {
    return
  }

  const activeIds = new Set(ids)
  for (const id of submissionStreams.keys()) {
    if (!activeIds.has(id)) {
      stopSubmissionStream(id)
    }
  }

  for (const id of activeIds) {
    if (submissionStreams.has(id)) {
      continue
    }

    const stop = connectSse(`/submissions/${id}/events`, {
      'submission.snapshot': applySubmissionEvent,
      'submission.progress': applySubmissionEvent,
      'submission.finished': applySubmissionEvent,
      error: () => stopSubmissionStream(id),
    })
    submissionStreams.set(id, stop)
  }
}

watch(
  pendingSubmissionStreamIds,
  (ids) => syncSubmissionStreams(ids),
  { immediate: true },
)

onBeforeUnmount(() => {
  stopAllSubmissionStreams()
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="page-header-responsive">
        <div>
          <h1 class="mb-2 text-3xl font-bold">{{ text('제출 현황', 'Submissions') }}</h1>
          <p class="text-muted-foreground">{{ text('전체 제출 기록을 확인할 수 있습니다.', 'Browse all submission records.') }}</p>
        </div>
        <button
          type="button"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
          @click="refresh"
        >
          {{ text('새로고침', 'Refresh') }}
        </button>
      </div>

      <div class="mb-6 flex flex-col gap-4 sm:flex-row">
        <div class="flex-1">
          <input
            v-model="search"
            type="search"
            :placeholder="text('문제 또는 사용자 검색', 'Search by problem or user')"
            class="ui-input"
          />
        </div>
        <select v-model="statusFilter" class="ui-select w-full sm:w-44">
          <option value="all">{{ text('전체 상태', 'All statuses') }}</option>
          <option value="CHECKER_ERROR">{{ text("체커 에러", "Checker error") }}</option>
          <option value="ACCEPTED">{{ text('정답', 'Accepted') }}</option>
          <option value="WRONG_ANSWER">{{ text('오답', 'Wrong answer') }}</option>
          <option value="PARTIAL">{{ text('부분 점수', 'Partial score') }}</option>
          <option value="TIME_LIMIT_EXCEEDED">{{ text('시간 초과', 'Time limit exceeded') }}</option>
          <option value="RUNTIME_ERROR">{{ text('런타임 에러', 'Runtime error') }}</option>
        </select>
        <select v-model="languageFilter" class="ui-select w-full sm:w-48">
          <option value="all">{{ text('전체 언어', 'All languages') }}</option>
          <option v-for="language in languages" :key="language.key" :value="language.key">
            {{ language.label }}
          </option>
        </select>
      </div>

      <div class="space-y-3 md:hidden">
        <div v-if="submissions.length === 0" class="border border-border py-8 text-center text-muted-foreground">
          {{ text('제출 기록이 없습니다.', 'No submissions found.') }}
        </div>

        <div
          v-for="submission in submissions"
          :key="submission.id"
          :class="[
            'block border border-border p-4 transition-colors',
            canViewSubmissionDetail(submission) ? 'cursor-pointer hover:bg-muted/50' : 'cursor-default',
          ]"
          @click="openSubmissionDetail(submission)"
        >
          <div class="mb-3 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="break-keep font-medium leading-6 [overflow-wrap:anywhere]">
                {{ submission.problem.title }}
              </div>
              <span
                v-if="isDeletedProblem(submission.problem)"
                class="mt-1 inline-flex ui-badge ui-badge-outline border-destructive/30 bg-destructive/10 text-[10px] text-destructive"
              >
                {{ text('삭제된 문제', 'Deleted problem') }}
              </span>
              <div class="mt-1 text-xs text-muted-foreground">#{{ getProblemDisplayNumber(submission.problem) }}</div>
            </div>
            <span
              :class="[
                'ui-badge ui-badge-outline',
                getVerdictClass(submission.status, submission.verdict),
              ]"
            >
              {{ getVerdictLabel(submission.status, submission.verdict) }}
            </span>
          </div>

          <div class="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
            <div>
              <div>{{ text('사용자', 'User') }}</div>
              <div class="mt-1 flex min-w-0 items-center gap-1.5">
                <span class="truncate font-medium text-foreground">
                  {{ submission.user.displayName }}
                </span>
                <span
                  v-if="submission.user.excludeFromSubmissionStatus"
                  :aria-label="text('가려진 유저', 'Hidden user')"
                  class="ui-badge ui-badge-outline shrink-0 border-sky-500/20 bg-sky-500/10 px-1.5 py-0 text-[10px] text-sky-700"
                  :title="text('가려진 유저', 'Hidden user')"
                >
                  {{ text('가림', 'Hidden') }}
                </span>
              </div>
            </div>
            <div>
              <div>{{ text('언어', 'Language') }}</div>
              <div class="mt-1 font-mono font-medium text-foreground">{{ getLanguageLabel(submission.languageKey) }}</div>
            </div>
            <div>
              <div>{{ text('실행 시간', 'Runtime') }}</div>
              <div class="mt-1 font-mono text-foreground">{{ formatRuntimeMs(submission.runtimeMs, submission.verdict) }}</div>
            </div>
            <div>
              <div>{{ text('메모리', 'Memory') }}</div>
              <div class="mt-1 font-mono text-foreground">{{ formatMemoryKb(submission.memoryKb, submission.verdict) }}</div>
            </div>
            <div class="col-span-2">
              <div>{{ text('제출 시각', 'Submitted at') }}</div>
              <div class="mt-1 font-mono text-foreground">{{ formatDateTime(submission.submittedAt) }}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="hidden overflow-x-auto border border-border md:block">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="hidden h-12 w-44 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">{{ text('제출 시각', 'Submitted at') }}</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('문제', 'Problem') }}</th>
              <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('사용자', 'User') }}</th>
              <th class="h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('언어', 'Language') }}</th>
              <th class="h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('결과', 'Result') }}</th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">{{ text('실행 시간', 'Runtime') }}</th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell">{{ text('메모리', 'Memory') }}</th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell">{{ text('코드 길이', 'Code length') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="submissions.length === 0">
              <td colspan="8" class="py-8 text-center text-muted-foreground">{{ text('제출 기록이 없습니다.', 'No submissions found.') }}</td>
            </tr>
            <tr
              v-for="submission in submissions"
              :key="submission.id"
              class="border-b transition-colors hover:bg-muted/50"
            >
              <td class="hidden p-4 align-middle md:table-cell">
                <span class="font-mono text-xs text-foreground">{{ formatDateTime(submission.submittedAt) }}</span>
              </td>
              <td class="p-4 align-middle">
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <NuxtLink
                    v-if="!isDeletedProblem(submission.problem)"
                    :to="getProblemPath(submission.problem)"
                    class="break-keep font-medium hover:underline [overflow-wrap:anywhere]"
                    @click="rememberProblemReturn(submission.problem)"
                  >
                    {{ submission.problem.title }}
                  </NuxtLink>
                  <span v-else class="break-keep font-medium [overflow-wrap:anywhere]">
                    {{ submission.problem.title }}
                  </span>
                  <span
                    v-if="isDeletedProblem(submission.problem)"
                    class="ui-badge ui-badge-outline border-destructive/30 bg-destructive/10 text-destructive"
                  >
                    {{ text('삭제된 문제', 'Deleted problem') }}
                  </span>
                  <ProblemVisibilityBadge :visibility="submission.problem.visibility" />
                </div>
              </td>
              <td class="p-4 align-middle">
                <div class="flex min-w-0 items-center gap-1.5">
                  <NuxtLink :to="`/profile/${submission.user.handle}`" class="truncate text-muted-foreground hover:underline">
                    {{ submission.user.displayName }}
                  </NuxtLink>
                  <span
                    v-if="submission.user.excludeFromSubmissionStatus"
                    :aria-label="text('가려진 유저', 'Hidden user')"
                    class="ui-badge ui-badge-outline shrink-0 border-sky-500/20 bg-sky-500/10 px-1.5 py-0 text-[10px] text-sky-700"
                    :title="text('가려진 유저', 'Hidden user')"
                  >
                    {{ text('가림', 'Hidden') }}
                  </span>
                </div>
              </td>
              <td class="p-4 align-middle">
                <span class="ui-badge ui-badge-secondary font-mono text-xs">
                  {{ getLanguageLabel(submission.languageKey) }}
                </span>
              </td>
              <td class="p-4 align-middle">
                <NuxtLink v-if="canViewSubmissionDetail(submission)" :to="`/submissions/${submission.id}`" class="inline-flex">
                  <span
                    :class="[
                      'ui-badge ui-badge-outline',
                      getVerdictClass(submission.status, submission.verdict),
                    ]"
                  >
                    {{ getVerdictLabel(submission.status, submission.verdict) }}
                  </span>
                </NuxtLink>
                <span
                  v-else
                  :class="[
                    'ui-badge ui-badge-outline cursor-default',
                    getVerdictClass(submission.status, submission.verdict),
                  ]"
                >
                  {{ getVerdictLabel(submission.status, submission.verdict) }}
                </span>
              </td>
              <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground md:table-cell">
                {{ formatRuntimeMs(submission.runtimeMs, submission.verdict) }}
              </td>
              <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                {{ formatMemoryKb(submission.memoryKb, submission.verdict) }}
              </td>
              <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                {{ formatSourceLength(submission.sourceLength) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationControls
        v-model:page="page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
      />
    </main>
  </div>
</template>

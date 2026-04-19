<script setup lang="ts">
import { LoaderCircle, Trophy } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '대전 기록', en: 'Match history' } })

type DuelSubmission = {
  id: string
  languageKey: string
  status: string
  verdict: string
  score: number
  runtimeMs: number | null
  memoryKb: number | null
  submittedAt: string | Date
  finishedAt: string | Date | null
}

type DuelSubmissionHistory = {
  me: DuelSubmission[]
  opponent: DuelSubmission[]
}

const { user, fetchMe } = useSession()
const { text } = useLocale()
const {
  getLanguageLabel,
  getTierClass,
  getVerdictClass,
  getVerdictLabel,
  formatDateTime,
} = useUi()

const sessionPromise = fetchMe()
const authResolved = ref(false)

const { data, status, refresh } = useLazyAsyncData('duels-history-page', async () => {
  try {
    return await useApi<any>('/duels/me')
  }
  catch (error: any) {
    if (error?.response?.status === 401) {
      return null
    }
    throw error
  }
})

void sessionPromise.finally(() => {
  authResolved.value = true
})

const recentMatches = computed(() => data.value?.recentMatches ?? [])
const submissionHistories = ref<Record<string, DuelSubmissionHistory>>({})
const submissionHistoryLoading = ref<Record<string, boolean>>({})
const submissionHistoryErrors = ref<Record<string, string>>({})

watch(
  () => [authResolved.value, status.value, user.value?.id ?? '', data.value] as const,
  async ([resolved, asyncStatus, userId, payload]) => {
    if (!resolved || asyncStatus === 'pending') {
      return
    }

    if (!userId || payload === null) {
      await navigateToLoginRedirect()
    }
  },
  { immediate: true },
)

async function loadSubmissionHistory(matchId: string) {
  if (submissionHistoryLoading.value[matchId] || submissionHistories.value[matchId]) {
    return
  }

  submissionHistoryLoading.value = {
    ...submissionHistoryLoading.value,
    [matchId]: true,
  }
  submissionHistoryErrors.value = {
    ...submissionHistoryErrors.value,
    [matchId]: '',
  }

  try {
    const response = await useApi<{ submissions: DuelSubmissionHistory }>(`/duels/${matchId}/submissions`)
    submissionHistories.value = {
      ...submissionHistories.value,
      [matchId]: response.submissions ?? { me: [], opponent: [] },
    }
  }
  catch (error: any) {
    submissionHistoryErrors.value = {
      ...submissionHistoryErrors.value,
      [matchId]: error?.data?.message || error?.message || text('제출 내역을 불러오지 못했습니다.', 'Failed to load submission history.'),
    }
  }
  finally {
    submissionHistoryLoading.value = {
      ...submissionHistoryLoading.value,
      [matchId]: false,
    }
  }
}

function onSubmissionHistoryToggle(matchId: string, event: Event) {
  const element = event.currentTarget as HTMLDetailsElement | null
  if (element?.open) {
    void loadSubmissionHistory(matchId)
  }
}

function getSubmissionHistory(matchId: string) {
  return submissionHistories.value[matchId] ?? { me: [], opponent: [] }
}

function getSubmissionHistorySummaryLabel(matchId: string) {
  if (submissionHistoryLoading.value[matchId]) {
    return text('불러오는 중...', 'Loading...')
  }

  const history = submissionHistories.value[matchId]
  if (!history) {
    return text('펼치면 요청합니다.', 'Loads on expand.')
  }

  const totalCount = history.me.length + history.opponent.length
  return text('{count}개 제출', '{count} submissions', { count: totalCount })
}

function getRecentResultLabel(match: any) {
  if (match.isDraw) return text('무승부', 'Draw')
  if (match.didWin) return text('승리', 'Win')
  if (match.didLose) return text('패배', 'Loss')
  return text('종료', 'Finished')
}

function getRecentResultClass(match: any) {
  if (match.isDraw) return 'bg-slate-500/10 text-slate-600 border-slate-500/20'
  if (match.didWin) return 'bg-green-500/10 text-green-600 border-green-500/20'
  if (match.didLose) return 'bg-red-500/10 text-red-600 border-red-500/20'
  return 'bg-muted text-muted-foreground border-border'
}

function formatRuntime(runtimeMs?: number | null, verdict?: string | null) {
  if (verdict === 'TIME_LIMIT_EXCEEDED') {
    return '-'
  }

  return runtimeMs == null ? '-' : `${runtimeMs} ms`
}

function formatMemory(memoryKb?: number | null, verdict?: string | null) {
  return memoryKb == null || verdict === 'TIME_LIMIT_EXCEEDED' ? '-' : `${memoryKb} KB`
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container space-y-6">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 class="text-3xl font-bold">{{ text('대전 기록', 'Match history') }}</h1>
          <p class="text-sm text-muted-foreground">
            {{ text('완료된 1vs1 대전 결과와 서로의 제출 기록을 확인할 수 있습니다.', 'Review completed 1vs1 matches and both players’ submission history.') }}
          </p>
        </div>

        <div class="flex flex-col gap-2 sm:flex-row">
          <NuxtLink to="/duels" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
            {{ text('1vs1으로 돌아가기', 'Back to 1vs1') }}
          </NuxtLink>
          <button
            type="button"
            class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
            @click="refresh"
          >
            {{ text('새로고침', 'Refresh') }}
          </button>
        </div>
      </div>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title flex items-center gap-2">
            <Trophy class="h-5 w-5" />
            {{ text('최근 대전', 'Recent matches') }}
          </div>
        </div>
        <div class="ui-card-content">
          <div v-if="status === 'pending' && recentMatches.length === 0" class="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle class="h-4 w-4 animate-spin" />
            {{ text('대전 기록을 불러오는 중입니다.', 'Loading match history.') }}
          </div>
          <div v-else-if="recentMatches.length === 0" class="text-sm text-muted-foreground">
            {{ text('아직 완료된 대전 기록이 없습니다.', 'There are no completed matches yet.') }}
          </div>
          <div v-else class="space-y-3">
            <div
              v-for="match in recentMatches"
              :key="match.id"
              class="rounded-md border border-border p-4"
            >
              <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div class="space-y-1">
                  <div class="flex items-center gap-2">
                    <span :class="['ui-badge ui-badge-outline', getRecentResultClass(match)]">
                      {{ getRecentResultLabel(match) }}
                    </span>
                    <NuxtLink :to="`/problems/${match.problem.number}`" class="font-medium hover:underline">
                      #{{ match.problem.number }} {{ match.problem.title }}
                    </NuxtLink>
                  </div>
                  <div class="text-sm text-muted-foreground">
                    {{ text('상대', 'Opponent') }}: {{ match.opponent.displayName }}
                    ·
                    {{ text('종료', 'Finished') }}: {{ formatDateTime(match.finishedAt || match.startedAt) }}
                  </div>
                </div>
                <div class="text-sm md:text-right">
                  <div class="font-mono font-bold">
                    {{ match.me.ratingAfter ?? match.me.ratingBefore }}
                    <span
                      :class="[
                        match.me.ratingDelta > 0 ? 'text-green-600' : match.me.ratingDelta < 0 ? 'text-red-600' : 'text-muted-foreground',
                      ]"
                    >
                      ({{ match.me.ratingDelta > 0 ? '+' : '' }}{{ match.me.ratingDelta ?? 0 }})
                    </span>
                  </div>
                  <div class="text-muted-foreground">{{ match.me.duelTier }}</div>
                </div>
              </div>

              <details class="mt-4 rounded-md border border-border" @toggle="onSubmissionHistoryToggle(match.id, $event)">
                <summary class="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium">
                  <span>{{ text('이 대전의 제출 기록', 'Submission history for this match') }}</span>
                  <span class="text-xs text-muted-foreground">{{ getSubmissionHistorySummaryLabel(match.id) }}</span>
                </summary>
                <div class="border-t border-border p-4">
                  <div v-if="submissionHistoryErrors[match.id]" class="ui-alert border-red-500/20 bg-red-500/10 text-red-600">
                    {{ submissionHistoryErrors[match.id] }}
                  </div>
                  <div v-else-if="submissionHistoryLoading[match.id]" class="flex items-center gap-2 text-sm text-muted-foreground">
                    <LoaderCircle class="h-4 w-4 animate-spin" />
                    {{ text('제출 내역을 불러오는 중입니다.', 'Loading submission history.') }}
                  </div>
                  <div v-else class="grid gap-4 lg:grid-cols-2">
                    <div class="space-y-3">
                      <h3 class="font-semibold">{{ text('내 제출', 'My submissions') }}</h3>
                      <div v-if="getSubmissionHistory(match.id).me.length === 0" class="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                        {{ text('제출 기록이 없습니다.', 'There are no submissions.') }}
                      </div>
                      <div v-else class="space-y-2">
                        <div
                          v-for="submission in getSubmissionHistory(match.id).me"
                          :key="submission.id"
                          class="rounded-md border border-border p-3"
                        >
                          <div class="flex flex-wrap items-center gap-2">
                            <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(submission.languageKey) }}</span>
                            <span :class="['ui-badge ui-badge-outline', getVerdictClass(submission.status, submission.verdict)]">
                              {{ getVerdictLabel(submission.status, submission.verdict) }}
                            </span>
                            <span class="text-sm font-medium">{{ text('{score}점', '{score} pts', { score: submission.score }) }}</span>
                          </div>
                          <div class="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-3">
                            <div>{{ text('제출', 'Submitted') }}: {{ formatDateTime(submission.submittedAt) }}</div>
                            <div>{{ text('실행 시간', 'Runtime') }}: {{ formatRuntime(submission.runtimeMs, submission.verdict) }}</div>
                            <div>{{ text('메모리', 'Memory') }}: {{ formatMemory(submission.memoryKb, submission.verdict) }}</div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div class="space-y-3">
                      <h3 class="font-semibold">{{ text('상대 제출', 'Opponent submissions') }}</h3>
                      <div v-if="getSubmissionHistory(match.id).opponent.length === 0" class="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                        {{ text('제출 기록이 없습니다.', 'There are no submissions.') }}
                      </div>
                      <div v-else class="space-y-2">
                        <div
                          v-for="submission in getSubmissionHistory(match.id).opponent"
                          :key="submission.id"
                          class="rounded-md border border-border p-3"
                        >
                          <div class="flex flex-wrap items-center gap-2">
                            <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(submission.languageKey) }}</span>
                            <span :class="['ui-badge ui-badge-outline', getVerdictClass(submission.status, submission.verdict)]">
                              {{ getVerdictLabel(submission.status, submission.verdict) }}
                            </span>
                            <span class="text-sm font-medium">{{ text('{score}점', '{score} pts', { score: submission.score }) }}</span>
                          </div>
                          <div class="mt-2 grid gap-1 text-xs text-muted-foreground sm:grid-cols-3">
                            <div>{{ text('제출', 'Submitted') }}: {{ formatDateTime(submission.submittedAt) }}</div>
                            <div>{{ text('실행 시간', 'Runtime') }}: {{ formatRuntime(submission.runtimeMs, submission.verdict) }}</div>
                            <div>{{ text('메모리', 'Memory') }}: {{ formatMemory(submission.memoryKb, submission.verdict) }}</div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </details>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

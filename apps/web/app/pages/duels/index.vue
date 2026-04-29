<script setup lang="ts">
import { LoaderCircle, RefreshCw, Swords } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '1vs1', en: '1vs1' } })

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
  hasProblemTier,
  formatDateTime,
} = useUi()
const { connect, disconnect } = useRealtime()
const { getProblemDisplayNumber, getProblemPath } = useProblemNavigation()

const sessionPromise = fetchMe()
const authResolved = ref(false)

const { data, status, refresh } = useLazyAsyncData('duels-page', async () => {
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

const state = computed(() => data.value)
const profile = computed(() => state.value?.profile ?? null)
const queueEntry = computed(() => state.value?.queueEntry ?? null)
const activeMatch = computed(() => state.value?.activeMatch ?? null)
const recentMatches = computed(() => state.value?.recentMatches ?? [])
const queueStats = computed(() => state.value?.queueStats ?? { waitingCount: 0 })
const queueWaitingCount = computed(() => Number(queueStats.value.waitingCount ?? 0))

const isMutating = ref(false)
const statusMessage = ref('')
const submissionHistories = ref<Record<string, DuelSubmissionHistory>>({})
const submissionHistoryLoading = ref<Record<string, boolean>>({})
const submissionHistoryErrors = ref<Record<string, string>>({})
const expandedSubmissionHistories = ref<Record<string, boolean>>({})

const nowMs = ref(Date.now())
let elapsedTimer: ReturnType<typeof setInterval> | null = null
let statusMessageTimer: ReturnType<typeof setTimeout> | null = null
const hasInitializedState = ref(false)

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

function clearElapsedTimer() {
  if (!elapsedTimer) return
  clearInterval(elapsedTimer)
  elapsedTimer = null
}

function clearStatusMessageTimer() {
  if (!statusMessageTimer) return
  clearTimeout(statusMessageTimer)
  statusMessageTimer = null
}

function showStatusMessage(message: string) {
  statusMessage.value = message
  clearStatusMessageTimer()
  statusMessageTimer = setTimeout(() => {
    statusMessage.value = ''
    statusMessageTimer = null
  }, 8000)
}

async function loadSubmissionHistory(matchId: string, force = false) {
  if (submissionHistoryLoading.value[matchId]) {
    return
  }

  if (!force && submissionHistories.value[matchId]) {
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

function getSubmissionHistory(matchId: string) {
  return submissionHistories.value[matchId] ?? { me: [], opponent: [] }
}

function onSubmissionHistoryToggle(matchId: string, event: Event) {
  const element = event.currentTarget as HTMLDetailsElement | null
  const isOpen = Boolean(element?.open)

  expandedSubmissionHistories.value = {
    ...expandedSubmissionHistories.value,
    [matchId]: isOpen,
  }

  if (isOpen) {
    void loadSubmissionHistory(matchId)
  }
}

function syncPolling() {
  if (!import.meta.client) return
  clearElapsedTimer()

  if (queueEntry.value || activeMatch.value) {
    nowMs.value = Date.now()
    elapsedTimer = setInterval(() => {
      nowMs.value = Date.now()
    }, 1000)
  }
}

watch([queueEntry, activeMatch], () => {
  syncPolling()
}, { immediate: true })

watch(
  activeMatch,
  (next, prev) => {
    const previousId = prev?.id ?? null
    const nextId = next?.id ?? null
    if (!hasInitializedState.value) {
      hasInitializedState.value = true
      if (nextId) {
        void loadSubmissionHistory(nextId)
      }
      return
    }

    if (!previousId && nextId) {
      showStatusMessage(
        text(
          '1vs1 매칭이 성사됐습니다. 바로 제출할 수 있습니다.',
          'A 1vs1 match has been found. You can submit right away.',
        ),
      )
    }

    if (nextId) {
      void loadSubmissionHistory(nextId)
    }
  },
)

onMounted(async () => {
  const socket = await connect()

  socket.on('duel.updated', async (payload: { matchId?: string } = {}) => {
    const previousMatchId = activeMatch.value?.id ?? payload.matchId ?? null
    await Promise.all([refresh(), fetchMe({ force: true })])
    const matchId = activeMatch.value?.id ?? previousMatchId
    if (matchId) {
      expandedSubmissionHistories.value = {
        ...expandedSubmissionHistories.value,
        [matchId]: true,
      }
      await loadSubmissionHistory(matchId, true)
    }
  })

  socket.on('duel.matched', async (payload: { problem?: { number?: number; title?: string } }) => {
    const title = payload?.problem?.title
    showStatusMessage(
      title
        ? text('매칭됐습니다. 문제: {title}', 'Match found. Problem: {title}', { title })
        : text('매칭됐습니다.', 'Match found.'),
    )
    await Promise.all([refresh(), fetchMe({ force: true })])
  })
})

onBeforeUnmount(() => {
  clearElapsedTimer()
  clearStatusMessageTimer()
  disconnect()
})

async function runAction(action: () => Promise<unknown>) {
  if (isMutating.value) return
  isMutating.value = true

  try {
    await action()
    await Promise.all([refresh(), fetchMe({ force: true })])
  }
  finally {
    isMutating.value = false
  }
}

async function startQueue() {
  await runAction(() => useApi('/duels/queue', { method: 'POST' }))
}

async function cancelQueue() {
  await runAction(() => useApi('/duels/queue', { method: 'DELETE' }))
}

async function requestDraw() {
  await runAction(() => useApi('/duels/draw-request', { method: 'POST' }))
}

async function cancelDrawRequest() {
  await runAction(() => useApi('/duels/draw-request', { method: 'DELETE' }))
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

function formatElapsedFrom(value?: string | Date | null) {
  if (!value) {
    return '-'
  }

  const diffMs = Math.max(0, nowMs.value - new Date(value).getTime())
  const totalSeconds = Math.floor(diffMs / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  if (hours > 0) {
    return text('{hours}시간 {minutes}분', '{hours}h {minutes}m', {
      hours,
      minutes,
    })
  }

  if (minutes > 0) {
    return text('{minutes}분 {seconds}초', '{minutes}m {seconds}s', {
      minutes,
      seconds,
    })
  }

  return text('{seconds}초', '{seconds}s', { seconds })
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
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container space-y-6">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 class="text-3xl font-bold">1vs1</h1>
          <p class="text-sm text-muted-foreground">
            {{
              text(
                '먼저 정답을 맞힌 사람이 승리합니다. 양쪽 모두 무승부를 요청하면 무승부로 종료됩니다.',
                'The first person to solve the problem wins. If both players request a draw, the match ends as a draw.',
              )
            }}
          </p>
        </div>

        <button
          type="button"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
          :disabled="isMutating"
          @click="refresh"
        >
          <RefreshCw class="h-4 w-4" />
          {{ text('새로고침', 'Refresh') }}
        </button>
      </div>

      <div v-if="statusMessage" class="ui-alert border-green-500/20 bg-green-500/10 text-green-600">
        {{ statusMessage }}
      </div>

      <section v-if="status === 'pending' && !profile" class="ui-card">
        <div class="ui-card-content flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <LoaderCircle class="h-4 w-4 animate-spin" />
          {{ text('1vs1 상태를 불러오는 중입니다.', 'Loading 1vs1 status.') }}
        </div>
      </section>

      <section v-if="profile" class="grid gap-4 md:grid-cols-4">
        <div class="ui-card md:col-span-2">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Swords class="h-5 w-5" />
              {{ text('내 1vs1 전적', 'My 1vs1 record') }}
            </div>
          </div>
          <div class="ui-card-content grid gap-4 sm:grid-cols-4">
            <div>
              <p class="text-xs text-muted-foreground">{{ text('티어', 'Tier') }}</p>
              <span :class="['ui-badge ui-badge-outline mt-1', getTierClass(profile.duelTier)]">
                {{ profile.duelTier }}
              </span>
            </div>
            <div>
              <p class="text-xs text-muted-foreground">{{ text('레이팅', 'Rating') }}</p>
              <p class="font-mono text-lg font-bold">{{ profile.duelRating }}</p>
            </div>
            <div>
              <p class="text-xs text-muted-foreground">{{ text('승/패', 'Wins/Losses') }}</p>
              <p class="font-mono text-lg font-bold">{{ profile.duelWins }} / {{ profile.duelLosses }}</p>
            </div>
            <div>
              <p class="text-xs text-muted-foreground">{{ text('무승부', 'Draws') }}</p>
              <p class="font-mono text-lg font-bold">{{ profile.duelDraws }}</p>
            </div>
          </div>
        </div>

        <div class="ui-card md:col-span-2">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('매치 상태', 'Match status') }}</div>
          </div>
          <div class="ui-card-content">
            <template v-if="activeMatch">
              <div class="space-y-3">
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <p class="text-xs text-muted-foreground">{{ text('상대', 'Opponent') }}</p>
                    <NuxtLink :to="`/profile/${activeMatch.opponent.handle}`" class="font-medium hover:underline">
                      {{ activeMatch.opponent.displayName }}
                    </NuxtLink>
                  </div>
                  <span :class="['ui-badge ui-badge-outline', getTierClass(activeMatch.opponent.duelTier)]">
                    {{ activeMatch.opponent.duelTier }}
                  </span>
                </div>
                <div class="text-sm text-muted-foreground">
                  {{ text('시작', 'Started') }}: {{ formatDateTime(activeMatch.startedAt) }}
                </div>
                <div class="text-sm text-muted-foreground">
                  {{ text('진행 시간', 'Elapsed') }}: {{ formatElapsedFrom(activeMatch.startedAt) }}
                </div>
                <div class="text-sm text-muted-foreground">
                  {{ text('무승부 상태', 'Draw status') }}:
                  <span class="text-foreground">
                    {{ activeMatch.drawRequestedByMe ? text('내 요청 완료', 'Requested by me') : text('내 요청 없음', 'Not requested by me') }}
                  </span>
                  /
                  <span class="text-foreground">
                    {{ activeMatch.drawRequestedByOpponent ? text('상대 요청 완료', 'Requested by opponent') : text('상대 요청 없음', 'No opponent request') }}
                  </span>
                </div>
              </div>
            </template>
            <template v-else-if="queueEntry">
              <div class="space-y-2">
                <p class="font-medium">{{ text('매치 대기 중', 'Waiting for a match') }}</p>
                <p class="text-sm text-muted-foreground">{{ text('현재 대기 인원', 'Players waiting') }}: {{ queueWaitingCount }}</p>
                <p class="text-sm text-muted-foreground">{{ text('대기 시작', 'Queued at') }}: {{ formatDateTime(queueEntry.joinedAt) }}</p>
                <p class="text-sm text-muted-foreground">{{ text('대기 시간', 'Elapsed') }}: {{ formatElapsedFrom(queueEntry.joinedAt) }}</p>
              </div>
            </template>
            <template v-else>
              <div class="space-y-2">
                <p class="font-medium">{{ text('현재 진행 중인 매치가 없습니다.', 'There is no active match right now.') }}</p>
              </div>
            </template>
          </div>
        </div>
      </section>

      <section v-if="activeMatch" class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title flex items-center justify-between gap-3">
            <span>{{ text('진행 중 매치', 'Active match') }}</span>
            <span
              v-if="hasProblemTier(activeMatch.problem.problemTier)"
              :class="['ui-badge ui-badge-outline', getTierClass(activeMatch.problem.problemTier)]"
            >
              {{ activeMatch.problem.problemTier }}
            </span>
          </div>
        </div>
        <div class="ui-card-content space-y-4">
          <div class="rounded-md border border-border p-4">
            <div class="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
              <span class="font-mono">#{{ getProblemDisplayNumber(activeMatch.problem) }}</span>
            </div>
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p class="text-lg font-semibold">{{ activeMatch.problem.title }}</p>
                <p class="text-sm text-muted-foreground">
                  {{ text('상대', 'Opponent') }}: {{ activeMatch.opponent.displayName }} ({{ activeMatch.opponent.duelRating }})
                </p>
              </div>
              <NuxtLink
                :to="getProblemPath(activeMatch.problem, '/submit')"
                class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              >
                {{ text('제출하러 가기', 'Go submit') }}
              </NuxtLink>
            </div>
          </div>

          <div class="rounded-md border border-border">
            <div class="flex items-center justify-between gap-3 border-b border-border px-4 py-3 text-sm font-medium">
              <span>{{ text('서로의 제출 내역', 'Submission history') }}</span>
              <span class="text-xs text-muted-foreground">{{ getSubmissionHistorySummaryLabel(activeMatch.id) }}</span>
            </div>
            <div class="p-4">
              <div v-if="submissionHistoryErrors[activeMatch.id]" class="ui-alert border-red-500/20 bg-red-500/10 text-red-600">
                {{ submissionHistoryErrors[activeMatch.id] }}
              </div>
              <div v-else-if="submissionHistoryLoading[activeMatch.id]" class="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle class="h-4 w-4 animate-spin" />
                {{ text('제출 내역을 불러오는 중입니다.', 'Loading submission history.') }}
              </div>
              <div v-else class="grid gap-4 lg:grid-cols-2">
                <div class="space-y-3">
                  <h3 class="font-semibold">{{ text('내 제출', 'My submissions') }}</h3>
                  <div v-if="getSubmissionHistory(activeMatch.id).me.length === 0" class="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                    {{ text('아직 제출이 없습니다.', 'There are no submissions yet.') }}
                  </div>
                  <div v-else class="space-y-2">
                    <div
                      v-for="submission in getSubmissionHistory(activeMatch.id).me"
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
                        <div>{{ text('실행 시간', 'Runtime') }}: {{ formatRuntimeMs(submission.runtimeMs, submission.verdict) }}</div>
                        <div>{{ text('메모리', 'Memory') }}: {{ formatMemoryKb(submission.memoryKb, submission.verdict) }}</div>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="space-y-3">
                  <h3 class="font-semibold">{{ text('상대 제출', 'Opponent submissions') }}</h3>
                  <div v-if="getSubmissionHistory(activeMatch.id).opponent.length === 0" class="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                    {{ text('아직 제출이 없습니다.', 'There are no submissions yet.') }}
                  </div>
                  <div v-else class="space-y-2">
                    <div
                      v-for="submission in getSubmissionHistory(activeMatch.id).opponent"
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
                        <div>{{ text('실행 시간', 'Runtime') }}: {{ formatRuntimeMs(submission.runtimeMs, submission.verdict) }}</div>
                        <div>{{ text('메모리', 'Memory') }}: {{ formatMemoryKb(submission.memoryKb, submission.verdict) }}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="flex flex-col gap-3 sm:flex-row">
            <button
              v-if="!activeMatch.drawRequestedByMe"
              type="button"
              class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              :disabled="isMutating"
              @click="requestDraw"
            >
              {{ text('무승부 요청', 'Request draw') }}
            </button>
            <button
              v-else
              type="button"
              class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              :disabled="isMutating"
              @click="cancelDrawRequest"
            >
              {{ text('무승부 요청 취소', 'Cancel draw request') }}
            </button>
            <div class="flex items-center text-sm text-muted-foreground">
              {{
                activeMatch.drawRequestedByOpponent
                  ? text('상대도 무승부를 요청했습니다.', 'Your opponent has also requested a draw.')
                  : text('상대가 아직 무승부를 요청하지 않았습니다.', 'Your opponent has not requested a draw yet.')
              }}
            </div>
          </div>
        </div>
      </section>

      <section v-else-if="queueEntry" class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('매치 대기 중', 'Waiting for a match') }}</div>
        </div>
        <div class="ui-card-content flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            <div>{{ text('매치를 찾는 동안 페이지를 닫아도 다시 들어오면 상태가 이어집니다.', 'You can leave the page and return later while matchmaking continues.') }}</div>
            <div class="mt-1">{{ text('현재 대기 인원', 'Players waiting') }}: {{ queueWaitingCount }}</div>
            <div class="mt-1">{{ text('현재 대기 시간', 'Current wait') }}: {{ formatElapsedFrom(queueEntry.joinedAt) }}</div>
          </div>
          <button
            type="button"
            class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
            :disabled="isMutating"
            @click="cancelQueue"
          >
            {{ text('대기 취소', 'Cancel queue') }}
          </button>
        </div>
      </section>

      <section v-else class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('매치 시작', 'Start matchmaking') }}</div>
        </div>
        <div class="ui-card-content flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            {{ text('현재 대기 인원', 'Players waiting') }}: {{ queueWaitingCount }}
          </div>
          <button
            type="button"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="isMutating"
            @click="startQueue"
          >
            <LoaderCircle v-if="isMutating" class="h-4 w-4 animate-spin" />
            <Swords v-else class="h-4 w-4" />
            {{ text('매치 시작', 'Start matchmaking') }}
          </button>
        </div>
      </section>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('대전 기록', 'Match history') }}</div>
        </div>
        <div class="ui-card-content flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            {{
              recentMatches.length > 0
                ? text('최근 완료된 대전 {count}개를 기록 페이지에서 볼 수 있습니다.', 'You can view {count} recent completed matches on the history page.', { count: recentMatches.length })
                : text('완료된 대전 기록은 기록 페이지에 모아집니다.', 'Completed matches are collected on the history page.')
            }}
          </div>
          <NuxtLink
            to="/duels/history"
            class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
          >
            {{ text('대전 기록 보기', 'View match history') }}
          </NuxtLink>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { LoaderCircle, RefreshCw, Swords, Trophy } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '1vs1', en: '1vs1' } })

const { user, fetchMe } = useSession()
const { text } = useLocale()
const { getTierClass, hasProblemTier, formatDateTime } = useUi()
const { connect, disconnect } = useRealtime()

await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const { data, refresh } = await useAsyncData('duels-page', () => useApi<any>('/duels/me'))

const state = computed(() => data.value)
const profile = computed(() => state.value?.profile ?? null)
const queueEntry = computed(() => state.value?.queueEntry ?? null)
const activeMatch = computed(() => state.value?.activeMatch ?? null)
const recentMatches = computed(() => state.value?.recentMatches ?? [])

const isMutating = ref(false)
const statusMessage = ref('')
let pollTimer: ReturnType<typeof setInterval> | null = null
const nowMs = ref(Date.now())
let elapsedTimer: ReturnType<typeof setInterval> | null = null
let statusMessageTimer: ReturnType<typeof setTimeout> | null = null
const hasInitializedState = ref(false)

function clearPoll() {
  if (!pollTimer) return
  clearInterval(pollTimer)
  pollTimer = null
}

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

function syncPolling() {
  if (!import.meta.client) return
  clearPoll()
  clearElapsedTimer()

  if (queueEntry.value || activeMatch.value) {
    nowMs.value = Date.now()
    pollTimer = setInterval(() => {
      refresh()
    }, 5000)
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
      return
    }

    if (!previousId && nextId) {
      showStatusMessage(
        text('1vs1 매칭이 성사되었습니다. 바로 제출하실 수 있습니다.', 'A 1vs1 match has been found. You can submit right away.'),
      )
    }
  },
)

onMounted(() => {
  const socket = connect()

  socket.on('duel.updated', async () => {
    await Promise.all([refresh(), fetchMe()])
  })

  socket.on('duel.matched', async (payload: { problem?: { number?: number; title?: string } }) => {
    const title = payload?.problem?.title
    showStatusMessage(
      title
        ? text('매칭되었습니다. 문제: {title}', 'Match found. Problem: {title}', { title })
        : text('매칭되었습니다.', 'Match found.'),
    )
    await Promise.all([refresh(), fetchMe()])
  })
})

onBeforeUnmount(() => {
  clearPoll()
  clearElapsedTimer()
  clearStatusMessageTimer()
  disconnect()
})

async function runAction(action: () => Promise<unknown>) {
  if (isMutating.value) return
  isMutating.value = true

  try {
    await action()
    await Promise.all([refresh(), fetchMe()])
  } finally {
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
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container space-y-6">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 class="text-3xl font-bold">1vs1</h1>
          <p class="text-sm text-muted-foreground">
            {{ text('먼저 정답을 받은 사람이 이깁니다. 양쪽 모두 무승부를 신청하면 무승부로 종료됩니다.', 'The first person to solve the problem wins. If both players request a draw, the match ends as a draw.') }}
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
          <div class="ui-card-title">{{ text('매칭 상태', 'Match status') }}</div>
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
                    {{ activeMatch.drawRequestedByMe ? text('내 신청 완료', 'Requested by me') : text('내 신청 없음', 'Not requested by me') }}
                  </span>
                  /
                  <span class="text-foreground">
                    {{ activeMatch.drawRequestedByOpponent ? text('상대 신청 완료', 'Requested by opponent') : text('상대 신청 없음', 'No opponent request') }}
                  </span>
                </div>
              </div>
            </template>
            <template v-else-if="queueEntry">
              <div class="space-y-2">
                <p class="font-medium">{{ text('매칭 대기 중', 'Waiting for a match') }}</p>
                <p class="text-sm text-muted-foreground">{{ text('대기 시작', 'Queued at') }}: {{ formatDateTime(queueEntry.joinedAt) }}</p>
                <p class="text-sm text-muted-foreground">{{ text('대기 시간', 'Elapsed') }}: {{ formatElapsedFrom(queueEntry.joinedAt) }}</p>
              </div>
            </template>
            <template v-else>
              <div class="space-y-2">
                <p class="font-medium">{{ text('현재 진행 중인 매치가 없습니다.', 'There is no active match right now.') }}</p>
                <p class="text-sm text-muted-foreground">{{ text('가능하면 아직 풀지 않은 문제를 우선 배정합니다.', 'Unsolved problems are preferred whenever possible.') }}</p>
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
              <span class="font-mono">#{{ activeMatch.problem.number }}</span>
            </div>
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p class="text-lg font-semibold">{{ activeMatch.problem.title }}</p>
                <p class="text-sm text-muted-foreground">
                  {{ text('상대', 'Opponent') }}: {{ activeMatch.opponent.displayName }} ({{ activeMatch.opponent.duelRating }})
                </p>
              </div>
              <NuxtLink
                :to="`/problems/${activeMatch.problem.number}/submit`"
                class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              >
                {{ text('제출하러 가기', 'Go submit') }}
              </NuxtLink>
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
              {{ text('무승부 신청', 'Request draw') }}
            </button>
            <button
              v-else
              type="button"
              class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              :disabled="isMutating"
              @click="cancelDrawRequest"
            >
              {{ text('무승부 신청 취소', 'Cancel draw request') }}
            </button>
            <div class="flex items-center text-sm text-muted-foreground">
              {{ activeMatch.drawRequestedByOpponent ? text('상대도 무승부를 신청했습니다.', 'Your opponent has also requested a draw.') : text('상대가 아직 무승부를 신청하지 않았습니다.', 'Your opponent has not requested a draw yet.') }}
            </div>
          </div>
        </div>
      </section>

      <section v-else-if="queueEntry" class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('매칭 대기 중', 'Waiting for a match') }}</div>
        </div>
        <div class="ui-card-content flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            <div>{{ text('매칭을 찾는 동안 페이지를 닫아도 다시 들어오면 상태가 이어집니다.', 'You can leave the page and return later while matchmaking continues.') }}</div>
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
          <div class="ui-card-title">{{ text('매칭 시작', 'Start matchmaking') }}</div>
        </div>
        <div class="ui-card-content flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            {{ text('두 사람 평균 점수대 문제를 우선 고르고, 없으면 더 쉬운 문제나 이미 푼 문제까지 순서대로 사용합니다.', 'The system first targets a problem near your average rating, then falls back to easier or previously solved problems if needed.') }}
          </div>
          <button
            type="button"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="isMutating"
            @click="startQueue"
          >
            <LoaderCircle v-if="isMutating" class="h-4 w-4 animate-spin" />
            <Swords v-else class="h-4 w-4" />
            {{ text('매칭 시작', 'Start matchmaking') }}
          </button>
        </div>
      </section>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title flex items-center gap-2">
            <Trophy class="h-5 w-5" />
            {{ text('최근 1vs1 결과', 'Recent 1vs1 results') }}
          </div>
        </div>
        <div class="ui-card-content">
          <div v-if="recentMatches.length === 0" class="text-sm text-muted-foreground">
            {{ text('아직 완료된 1vs1 기록이 없습니다.', 'There are no completed 1vs1 matches yet.') }}
          </div>
          <div v-else class="space-y-3">
            <div
              v-for="match in recentMatches"
              :key="match.id"
              class="flex flex-col gap-3 rounded-md border border-border p-4 md:flex-row md:items-center md:justify-between"
            >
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
                  {{ text('상대', 'Opponent') }}: {{ match.opponent.displayName }} · {{ text('종료', 'Finished') }}: {{ formatDateTime(match.finishedAt || match.startedAt) }}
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
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

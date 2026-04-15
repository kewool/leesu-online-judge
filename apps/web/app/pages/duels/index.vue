<script setup lang="ts">
import { LoaderCircle, RefreshCw, Swords, Trophy } from 'lucide-vue-next'

definePageMeta({ title: '1vs1' })

const { user, fetchMe } = useSession()
const { getTierClass, formatDateTime } = useUi()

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
let pollTimer: ReturnType<typeof setInterval> | null = null

function clearPoll() {
  if (!pollTimer) return
  clearInterval(pollTimer)
  pollTimer = null
}

function syncPolling() {
  if (!import.meta.client) return
  clearPoll()

  if (queueEntry.value || activeMatch.value) {
    pollTimer = setInterval(() => {
      refresh()
    }, 5000)
  }
}

watch([queueEntry, activeMatch], () => {
  syncPolling()
}, { immediate: true })

onBeforeUnmount(() => {
  clearPoll()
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
  if (match.isDraw) return '무승부'
  if (match.didWin) return '승리'
  if (match.didLose) return '패배'
  return '종료'
}

function getRecentResultClass(match: any) {
  if (match.isDraw) return 'bg-slate-500/10 text-slate-600 border-slate-500/20'
  if (match.didWin) return 'bg-green-500/10 text-green-600 border-green-500/20'
  if (match.didLose) return 'bg-red-500/10 text-red-600 border-red-500/20'
  return 'bg-muted text-muted-foreground border-border'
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
            먼저 정답을 받은 사람이 이깁니다. 양쪽 모두 무승부를 신청하면 무승부로 종료됩니다.
          </p>
        </div>

        <button
          type="button"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
          :disabled="isMutating"
          @click="refresh"
        >
          <RefreshCw class="h-4 w-4" />
          새로고침
        </button>
      </div>

      <section v-if="profile" class="grid gap-4 md:grid-cols-4">
        <div class="ui-card md:col-span-2">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Swords class="h-5 w-5" />
              내 1vs1 전적
            </div>
          </div>
          <div class="ui-card-content grid gap-4 sm:grid-cols-4">
            <div>
              <p class="text-xs text-muted-foreground">티어</p>
              <span :class="['ui-badge ui-badge-outline mt-1', getTierClass(profile.duelTier)]">
                {{ profile.duelTier }}
              </span>
            </div>
            <div>
              <p class="text-xs text-muted-foreground">레이팅</p>
              <p class="font-mono text-lg font-bold">{{ profile.duelRating }}</p>
            </div>
            <div>
              <p class="text-xs text-muted-foreground">승/패</p>
              <p class="font-mono text-lg font-bold">{{ profile.duelWins }} / {{ profile.duelLosses }}</p>
            </div>
            <div>
              <p class="text-xs text-muted-foreground">무승부</p>
              <p class="font-mono text-lg font-bold">{{ profile.duelDraws }}</p>
            </div>
          </div>
        </div>

        <div class="ui-card md:col-span-2">
          <div class="ui-card-header">
            <div class="ui-card-title">매칭 상태</div>
          </div>
          <div class="ui-card-content">
            <template v-if="activeMatch">
              <div class="space-y-3">
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <p class="text-xs text-muted-foreground">상대</p>
                    <NuxtLink :to="`/profile/${activeMatch.opponent.handle}`" class="font-medium hover:underline">
                      {{ activeMatch.opponent.displayName }}
                    </NuxtLink>
                  </div>
                  <span :class="['ui-badge ui-badge-outline', getTierClass(activeMatch.opponent.duelTier)]">
                    {{ activeMatch.opponent.duelTier }}
                  </span>
                </div>
                <div class="text-sm text-muted-foreground">
                  시작: {{ formatDateTime(activeMatch.startedAt) }}
                </div>
                <div class="text-sm text-muted-foreground">
                  무승부 상태:
                  <span class="text-foreground">
                    {{ activeMatch.drawRequestedByMe ? '내 신청 완료' : '내 신청 없음' }}
                  </span>
                  /
                  <span class="text-foreground">
                    {{ activeMatch.drawRequestedByOpponent ? '상대 신청 완료' : '상대 신청 없음' }}
                  </span>
                </div>
              </div>
            </template>
            <template v-else-if="queueEntry">
              <div class="space-y-2">
                <p class="font-medium">매칭 대기 중</p>
                <p class="text-sm text-muted-foreground">대기 시작: {{ formatDateTime(queueEntry.joinedAt) }}</p>
              </div>
            </template>
            <template v-else>
              <div class="space-y-2">
                <p class="font-medium">현재 진행 중인 매치가 없습니다.</p>
                <p class="text-sm text-muted-foreground">이미 푼 문제는 매칭 대상에서 제외됩니다.</p>
              </div>
            </template>
          </div>
        </div>
      </section>

      <section v-if="activeMatch" class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title flex items-center justify-between gap-3">
            <span>진행 중 매치</span>
            <span :class="['ui-badge ui-badge-outline', getTierClass(activeMatch.problem.problemTier)]">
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
                  상대: {{ activeMatch.opponent.displayName }} ({{ activeMatch.opponent.duelRating }})
                </p>
              </div>
              <NuxtLink
                :to="`/problems/${activeMatch.problem.number}/submit`"
                class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              >
                제출하러 가기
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
              무승부 신청
            </button>
            <button
              v-else
              type="button"
              class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              :disabled="isMutating"
              @click="cancelDrawRequest"
            >
              무승부 신청 취소
            </button>
            <div class="flex items-center text-sm text-muted-foreground">
              {{ activeMatch.drawRequestedByOpponent ? '상대도 무승부를 신청했습니다.' : '상대가 아직 무승부를 신청하지 않았습니다.' }}
            </div>
          </div>
        </div>
      </section>

      <section v-else-if="queueEntry" class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">매칭 대기 중</div>
        </div>
        <div class="ui-card-content flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            매칭을 찾는 동안 페이지를 닫아도 다시 들어오면 상태가 이어집니다.
          </div>
          <button
            type="button"
            class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
            :disabled="isMutating"
            @click="cancelQueue"
          >
            대기 취소
          </button>
        </div>
      </section>

      <section v-else class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">매칭 시작</div>
        </div>
        <div class="ui-card-content flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            내 점수대에 맞는 아직 풀지 않은 공개 문제 하나로 매칭됩니다.
          </div>
          <button
            type="button"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="isMutating"
            @click="startQueue"
          >
            <LoaderCircle v-if="isMutating" class="h-4 w-4 animate-spin" />
            <Swords v-else class="h-4 w-4" />
            매칭 시작
          </button>
        </div>
      </section>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title flex items-center gap-2">
            <Trophy class="h-5 w-5" />
            최근 1vs1 결과
          </div>
        </div>
        <div class="ui-card-content">
          <div v-if="recentMatches.length === 0" class="text-sm text-muted-foreground">
            아직 완료된 1vs1 기록이 없습니다.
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
                  상대: {{ match.opponent.displayName }} · 종료: {{ formatDateTime(match.finishedAt || match.startedAt) }}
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

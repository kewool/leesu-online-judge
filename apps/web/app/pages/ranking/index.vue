<script setup lang="ts">
import { BrainCircuit, Swords, Trophy } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '랭킹', en: 'Ranking' } })

const { user } = useSession()
const { text } = useLocale()
const { getTierClass } = useUi()

const rankingMode = ref<'problem' | 'aiMl' | 'duel'>('problem')
const search = ref('')
const page = ref(1)
const pageSize = 20

watch([search, rankingMode], () => {
  page.value = 1
})

function buildQueryString(mode: 'problem' | 'aiMl' | 'duel') {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (mode === 'aiMl') {
    params.set('track', 'AI_ML')
  }

  if (search.value.trim()) {
    params.set('search', search.value.trim())
  }

  if (user.value?.handle) {
    params.set('currentHandle', user.value.handle)
  }

  return params.toString()
}

const problemQuery = computed(() => buildQueryString('problem'))
const aiMlQuery = computed(() => buildQueryString('aiMl'))
const duelQuery = computed(() => buildQueryString('duel'))

const emptyPagination = { page: 1, pageSize, total: 0 }
const problemRankingData = ref<any | null>(null)
const aiMlRankingData = ref<any | null>(null)
const duelRankingData = ref<any | null>(null)
const problemPending = ref(false)
const aiMlPending = ref(false)
const duelPending = ref(false)

async function loadProblemRankings() {
  problemPending.value = true

  try {
    problemRankingData.value = await useApi<any>(`/rankings/users?${problemQuery.value}`)
  } finally {
    problemPending.value = false
  }
}

async function loadDuelRankings() {
  duelPending.value = true

  try {
    duelRankingData.value = await useApi<any>(`/rankings/duels?${duelQuery.value}`)
  } finally {
    duelPending.value = false
  }
}

async function loadAiMlRankings() {
  aiMlPending.value = true

  try {
    aiMlRankingData.value = await useApi<any>(`/rankings/users?${aiMlQuery.value}`)
  } finally {
    aiMlPending.value = false
  }
}

async function ensureRankingData(mode: 'problem' | 'aiMl' | 'duel') {
  if (mode === 'problem') {
    if (!problemRankingData.value) {
      await loadProblemRankings()
    }
    return
  }

  if (mode === 'aiMl') {
    if (!aiMlRankingData.value) {
      await loadAiMlRankings()
    }
    return
  }

  if (!duelRankingData.value) {
    await loadDuelRankings()
  }
}

watch(
  problemQuery,
  async () => {
    if (rankingMode.value === 'problem' || problemRankingData.value) {
      await loadProblemRankings()
    }
  },
)

watch(
  aiMlQuery,
  async () => {
    if (rankingMode.value === 'aiMl' || aiMlRankingData.value) {
      await loadAiMlRankings()
    }
  },
)

watch(
  duelQuery,
  async () => {
    if (rankingMode.value === 'duel' || duelRankingData.value) {
      await loadDuelRankings()
    }
  },
)

watch(
  rankingMode,
  async (mode) => {
    await ensureRankingData(mode)
  },
  { immediate: true },
)

const activeData = computed(() =>
  rankingMode.value === 'duel'
    ? duelRankingData.value
    : rankingMode.value === 'aiMl'
      ? aiMlRankingData.value
      : problemRankingData.value,
)
const rankings = computed(() => activeData.value?.items ?? [])
const pagination = computed(() => activeData.value?.pagination ?? emptyPagination)
const currentUserRank = computed(() => activeData.value?.current ?? null)
const activePending = computed(() =>
  rankingMode.value === 'duel'
    ? duelPending.value
    : rankingMode.value === 'aiMl'
      ? aiMlPending.value
      : problemPending.value,
)
const isDuelRanking = computed(() => rankingMode.value === 'duel')
const activeRankingIcon = computed(() =>
  rankingMode.value === 'duel'
    ? Swords
    : rankingMode.value === 'aiMl'
      ? BrainCircuit
      : Trophy,
)

function refreshCurrent() {
  if (rankingMode.value === 'problem') {
    return loadProblemRankings()
  }

  if (rankingMode.value === 'aiMl') {
    return loadAiMlRankings()
  }

  return loadDuelRankings()
}

function getEntryTier(entry: any) {
  return isDuelRanking.value ? entry.duelTier : entry.userTier
}

function getEntryPrimaryValue(entry: any) {
  return isDuelRanking.value ? entry.duelRating : entry.score
}

function getEntrySecondaryValue(entry: any) {
  return isDuelRanking.value ? entry.duelWins : entry.solvedCount
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="text-3xl font-bold">{{ text('랭킹', 'Ranking') }}</h1>
      </div>

      <div class="mb-6">
        <div class="ui-tabs-list">
          <button
            type="button"
            :class="['ui-tabs-trigger', rankingMode === 'problem' ? 'ui-tabs-trigger-active' : '']"
            @click="rankingMode = 'problem'"
          >
            <Trophy class="h-4 w-4" />
            {{ text('문제 풀이 랭킹', 'Problem ranking') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', rankingMode === 'aiMl' ? 'ui-tabs-trigger-active' : '']"
            @click="rankingMode = 'aiMl'"
          >
            <BrainCircuit class="h-4 w-4" />
            AI/ML
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', rankingMode === 'duel' ? 'ui-tabs-trigger-active' : '']"
            @click="rankingMode = 'duel'"
          >
            <Swords class="h-4 w-4" />
            {{ text('1vs1 랭킹', '1vs1 ranking') }}
          </button>
        </div>
      </div>

      <div v-if="currentUserRank" class="mb-6 border border-border bg-muted/50 p-4">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-center gap-4">
            <div class="text-2xl font-bold">#{{ currentUserRank.rank }}</div>
            <div>
              <p class="font-medium">{{ currentUserRank.displayName }}</p>
              <p class="text-sm text-muted-foreground">{{ text('현재 내 순위', 'My current rank') }}</p>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-4">
            <span :class="['ui-badge ui-badge-outline', getTierClass(getEntryTier(currentUserRank))]">
              <component :is="activeRankingIcon" class="mr-1 h-3 w-3" />
              {{ getEntryTier(currentUserRank) }}
            </span>
            <div class="text-left sm:text-right">
              <p class="font-mono font-bold">
                {{ getEntryPrimaryValue(currentUserRank) }}
              </p>
              <p class="text-xs text-muted-foreground">
                {{ !isDuelRanking ? text('점수', 'Score') : text('레이팅', 'Rating') }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div class="mb-6 flex max-w-xl gap-2">
        <input
          v-model="search"
          type="search"
          :placeholder="text('사용자 검색', 'Search users')"
          class="ui-input"
        />
        <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="refreshCurrent()">
          {{ text('새로고침', 'Refresh') }}
        </button>
      </div>

      <div v-if="activePending && rankings.length === 0" class="border border-border py-12 text-center text-muted-foreground">
        {{ text('랭킹을 불러오는 중입니다.', 'Loading rankings...') }}
      </div>

      <template v-else>
        <div class="space-y-3 md:hidden">
          <div v-if="rankings.length === 0" class="border border-border py-8 text-center text-muted-foreground">
            {{ text('표시할 랭킹이 없습니다.', 'No ranking entries to display.') }}
          </div>

          <NuxtLink
            v-for="entry in rankings"
            :key="entry.handle"
            :to="`/profile/${entry.handle}`"
            :class="['block border border-border p-4 transition-colors hover:bg-muted/50', entry.handle === user?.handle ? 'bg-muted/50' : '']"
          >
            <div class="mb-3 flex items-center justify-between gap-3">
              <div class="flex min-w-0 items-center gap-3">
                <div class="font-mono text-lg font-bold">#{{ entry.rank }}</div>
                <UserAvatar
                  :name="entry.displayName"
                  :avatar-url="entry.avatarUrl"
                  size-class="h-9 w-9"
                  text-class="text-xs"
                />
                <div class="min-w-0 break-keep font-medium [overflow-wrap:anywhere]">{{ entry.displayName }}</div>
              </div>
              <span
                :class="[
                  'ui-badge ui-badge-outline',
                  getTierClass(getEntryTier(entry)),
                ]"
              >
                <component :is="activeRankingIcon" class="mr-1 h-3 w-3" />
                {{ getEntryTier(entry) }}
              </span>
            </div>

            <div class="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
              <div>
                <div>{{ !isDuelRanking ? text('점수', 'Score') : text('레이팅', 'Rating') }}</div>
                <div class="mt-1 font-mono font-bold text-foreground">
                  {{ getEntryPrimaryValue(entry) }}
                </div>
              </div>
              <div>
                <div>{{ !isDuelRanking ? text('해결', 'Solved') : text('승리', 'Wins') }}</div>
                <div class="mt-1 font-mono font-medium text-foreground">
                  {{ getEntrySecondaryValue(entry) }}
                </div>
              </div>
              <div v-if="isDuelRanking">
                <div>{{ text('패배', 'Losses') }}</div>
                <div class="mt-1 font-mono font-medium text-foreground">{{ entry.duelLosses }}</div>
              </div>
            </div>
          </NuxtLink>
        </div>

        <div class="hidden overflow-x-auto border border-border md:block">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('순위', 'Rank') }}</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('사용자', 'User') }}</th>
              <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('티어', 'Tier') }}</th>
              <th class="h-12 w-28 px-4 text-right align-middle font-medium text-muted-foreground">
                {{ !isDuelRanking ? text('점수', 'Score') : text('레이팅', 'Rating') }}
              </th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">
                {{ !isDuelRanking ? text('해결', 'Solved') : text('승리', 'Wins') }}
              </th>
              <th
                v-if="isDuelRanking"
                class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell"
              >
                {{ text('패배', 'Losses') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="rankings.length === 0">
              <td :colspan="isDuelRanking ? 6 : 5" class="py-8 text-center text-muted-foreground">
                {{ text('표시할 랭킹이 없습니다.', 'No ranking entries to display.') }}
              </td>
            </tr>
            <tr
              v-for="entry in rankings"
              :key="entry.handle"
              :class="['border-b transition-colors hover:bg-muted/50', entry.handle === user?.handle ? 'bg-muted/50' : '']"
            >
              <td class="p-4 align-middle font-mono font-bold">
                <span
                  :class="[
                    entry.rank === 1 ? 'text-yellow-500' : entry.rank === 2 ? 'text-gray-400' : entry.rank === 3 ? 'text-amber-600' : '',
                  ]"
                >
                  #{{ entry.rank }}
                </span>
              </td>
              <td class="p-4 align-middle">
                <NuxtLink :to="`/profile/${entry.handle}`" class="flex items-center gap-3 hover:underline">
                  <UserAvatar
                    :name="entry.displayName"
                    :avatar-url="entry.avatarUrl"
                    size-class="h-8 w-8"
                    text-class="text-xs"
                  />
                  <span class="font-medium">{{ entry.displayName }}</span>
                </NuxtLink>
              </td>
              <td class="p-4 align-middle">
                <span
                  :class="[
                    'ui-badge ui-badge-outline',
                    getTierClass(getEntryTier(entry)),
                  ]"
                >
                  <component :is="activeRankingIcon" class="mr-1 h-3 w-3" />
                  {{ getEntryTier(entry) }}
                </span>
              </td>
              <td class="p-4 text-right align-middle font-mono">
                {{ getEntryPrimaryValue(entry) }}
              </td>
              <td class="hidden p-4 text-right align-middle text-muted-foreground md:table-cell">
                {{ getEntrySecondaryValue(entry) }}
              </td>
              <td
                v-if="isDuelRanking"
                class="hidden p-4 text-right align-middle text-muted-foreground lg:table-cell"
              >
                {{ entry.duelLosses }}
              </td>
            </tr>
          </tbody>
        </table>
        </div>
      </template>

      <PaginationControls
        v-model:page="page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
      />
    </main>
  </div>
</template>

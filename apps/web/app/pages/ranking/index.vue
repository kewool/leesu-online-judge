<script setup lang="ts">
import { Swords, Trophy } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '랭킹', en: 'Ranking' } })

const { user, fetchMe } = useSession()
const { text } = useLocale()
const { getTierClass } = useUi()

void fetchMe()

const rankingMode = ref<'problem' | 'duel'>('problem')
const search = ref('')
const page = ref(1)
const pageSize = 20

watch([search, rankingMode], () => {
  page.value = 1
})

function buildQueryString(mode: 'problem' | 'duel') {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (search.value.trim()) {
    params.set('search', search.value.trim())
  }

  if (user.value?.handle) {
    params.set('currentHandle', user.value.handle)
  }

  return params.toString()
}

const problemQuery = computed(() => buildQueryString('problem'))
const duelQuery = computed(() => buildQueryString('duel'))

const emptyPagination = { page: 1, pageSize, total: 0 }
const problemRankingData = ref<any | null>(null)
const duelRankingData = ref<any | null>(null)
const problemPending = ref(false)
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

async function ensureRankingData(mode: 'problem' | 'duel') {
  if (mode === 'problem') {
    if (!problemRankingData.value) {
      await loadProblemRankings()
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
  rankingMode.value === 'problem' ? problemRankingData.value : duelRankingData.value,
)
const rankings = computed(() => activeData.value?.items ?? [])
const pagination = computed(() => activeData.value?.pagination ?? emptyPagination)
const currentUserRank = computed(() => activeData.value?.current ?? null)
const activePending = computed(() =>
  rankingMode.value === 'problem' ? problemPending.value : duelPending.value,
)

function refreshCurrent() {
  if (rankingMode.value === 'problem') {
    return loadProblemRankings()
  }

  return loadDuelRankings()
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
            <span
              :class="[
                'ui-badge ui-badge-outline',
                getTierClass(rankingMode === 'problem' ? currentUserRank.userTier : currentUserRank.duelTier),
              ]"
            >
              <component :is="rankingMode === 'problem' ? Trophy : Swords" class="mr-1 h-3 w-3" />
              {{ rankingMode === 'problem' ? currentUserRank.userTier : currentUserRank.duelTier }}
            </span>
            <div class="text-left sm:text-right">
              <p class="font-mono font-bold">
                {{ rankingMode === 'problem' ? currentUserRank.score : currentUserRank.duelRating }}
              </p>
              <p class="text-xs text-muted-foreground">
                {{ rankingMode === 'problem' ? text('점수', 'Score') : text('레이팅', 'Rating') }}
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

      <div v-else class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('순위', 'Rank') }}</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('사용자', 'User') }}</th>
              <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('티어', 'Tier') }}</th>
              <th class="h-12 w-28 px-4 text-right align-middle font-medium text-muted-foreground">
                {{ rankingMode === 'problem' ? text('점수', 'Score') : text('레이팅', 'Rating') }}
              </th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">
                {{ rankingMode === 'problem' ? text('해결', 'Solved') : text('승리', 'Wins') }}
              </th>
              <th
                v-if="rankingMode === 'duel'"
                class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell"
              >
                {{ text('패배', 'Losses') }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="rankings.length === 0">
              <td :colspan="rankingMode === 'duel' ? 6 : 5" class="py-8 text-center text-muted-foreground">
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
                    getTierClass(rankingMode === 'problem' ? entry.userTier : entry.duelTier),
                  ]"
                >
                  <component :is="rankingMode === 'problem' ? Trophy : Swords" class="mr-1 h-3 w-3" />
                  {{ rankingMode === 'problem' ? entry.userTier : entry.duelTier }}
                </span>
              </td>
              <td class="p-4 text-right align-middle font-mono">
                {{ rankingMode === 'problem' ? entry.score : entry.duelRating }}
              </td>
              <td class="hidden p-4 text-right align-middle text-muted-foreground md:table-cell">
                {{ rankingMode === 'problem' ? entry.solvedCount : entry.duelWins }}
              </td>
              <td
                v-if="rankingMode === 'duel'"
                class="hidden p-4 text-right align-middle text-muted-foreground lg:table-cell"
              >
                {{ entry.duelLosses }}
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

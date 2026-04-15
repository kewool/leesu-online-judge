<script setup lang="ts">
import { Swords, Trophy } from 'lucide-vue-next'

definePageMeta({ title: '랭킹' })

const { user, fetchMe } = useSession()
const { getTierClass } = useUi()

await fetchMe()

const [{ data: problemRankingData }, { data: duelRankingData }] = await Promise.all([
  useAsyncData('ranking-page-problems', () => useApi<any>('/rankings/users')),
  useAsyncData('ranking-page-duels', () => useApi<any>('/rankings/duels')),
])

const rankingMode = ref<'problem' | 'duel'>('problem')
const search = ref('')
const page = ref(1)
const itemsPerPage = 20

const rankings = computed(() =>
  rankingMode.value === 'problem'
    ? problemRankingData.value?.items ?? []
    : duelRankingData.value?.items ?? [],
)

const currentUserRank = computed(() =>
  rankings.value.find((entry: any) => entry.handle === user.value?.handle),
)

const filteredRankings = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) {
    return rankings.value
  }

  return rankings.value.filter((entry: any) => {
    const displayName = String(entry.displayName ?? '').toLowerCase()
    const handle = String(entry.handle ?? '').toLowerCase()
    return displayName.includes(keyword) || handle.includes(keyword)
  })
})

const total = computed(() => filteredRankings.value.length)
const paginatedRankings = computed(() => {
  const start = (page.value - 1) * itemsPerPage
  return filteredRankings.value.slice(start, start + itemsPerPage)
})

watch([search, rankingMode], () => {
  page.value = 1
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="text-3xl font-bold">랭킹</h1>
      </div>

      <div class="mb-6">
        <div class="ui-tabs-list">
          <button
            type="button"
            :class="['ui-tabs-trigger', rankingMode === 'problem' ? 'ui-tabs-trigger-active' : '']"
            @click="rankingMode = 'problem'"
          >
            <Trophy class="h-4 w-4" />
            문제 풀이 랭킹
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', rankingMode === 'duel' ? 'ui-tabs-trigger-active' : '']"
            @click="rankingMode = 'duel'"
          >
            <Swords class="h-4 w-4" />
            1vs1 랭킹
          </button>
        </div>
      </div>

      <div v-if="currentUserRank" class="mb-6 border border-border bg-muted/50 p-4">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex items-center gap-4">
            <div class="text-2xl font-bold">#{{ currentUserRank.rank }}</div>
            <div>
              <p class="font-medium">{{ currentUserRank.displayName }}</p>
              <p class="text-sm text-muted-foreground">현재 내 순위</p>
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
                {{ rankingMode === 'problem' ? '점수' : '레이팅' }}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div class="relative mb-6 max-w-md">
        <input
          v-model="search"
          type="search"
          placeholder="사용자 검색..."
          class="ui-input"
        />
      </div>

      <div class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">순위</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">사용자</th>
              <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">티어</th>
              <th class="h-12 w-28 px-4 text-right align-middle font-medium text-muted-foreground">
                {{ rankingMode === 'problem' ? '점수' : '레이팅' }}
              </th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">
                {{ rankingMode === 'problem' ? '해결' : '승리' }}
              </th>
              <th
                v-if="rankingMode === 'duel'"
                class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell"
              >
                패배
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="paginatedRankings.length === 0">
              <td :colspan="rankingMode === 'duel' ? 6 : 5" class="py-8 text-center text-muted-foreground">
                표시할 랭킹이 없습니다.
              </td>
            </tr>
            <tr
              v-for="entry in paginatedRankings"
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

      <PaginationControls v-model:page="page" :page-size="itemsPerPage" :total="total" />
    </main>
  </div>
</template>

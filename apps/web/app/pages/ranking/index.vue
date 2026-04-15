<script setup lang="ts">
import { Trophy } from 'lucide-vue-next'

definePageMeta({ title: '랭킹' })

const { user, fetchMe } = useSession()
const { getTierClass } = useUi()

await fetchMe()

const { data } = await useAsyncData('ranking-page', () => useApi<any>('/rankings/users'))

const search = ref('')
const page = ref(1)
const itemsPerPage = 20

const rankings = computed(() => data.value?.items ?? [])

const filteredRankings = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return rankings.value

  return rankings.value.filter((entry: any) =>
    entry.displayName.toLowerCase().includes(keyword) ||
    entry.handle.toLowerCase().includes(keyword),
  )
})

const currentUserRank = computed(() =>
  rankings.value.find((entry: any) => entry.handle === user.value?.handle),
)

const total = computed(() => filteredRankings.value.length)
const paginatedRankings = computed(() => {
  const start = (page.value - 1) * itemsPerPage
  return filteredRankings.value.slice(start, start + itemsPerPage)
})

watch(search, () => {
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
              :class="['ui-badge ui-badge-outline', getTierClass(currentUserRank.userTier)]"
            >
              <Trophy class="mr-1 h-3 w-3" />
              {{ currentUserRank.userTier }}
            </span>
            <div class="text-left sm:text-right">
              <p class="font-mono font-bold">{{ currentUserRank.score }}</p>
              <p class="text-xs text-muted-foreground">점수</p>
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
              <th class="h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground">티어</th>
              <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">점수</th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">해결</th>
            </tr>
          </thead>
          <tbody>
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
                  <div class="ui-avatar h-8 w-8">
                    {{ entry.displayName.slice(0, 1).toUpperCase() }}
                  </div>
                  <span class="font-medium">{{ entry.displayName }}</span>
                </NuxtLink>
              </td>
              <td class="p-4 align-middle">
                <span :class="['ui-badge ui-badge-outline', getTierClass(entry.userTier)]">
                  <Trophy class="mr-1 h-3 w-3" />
                  {{ entry.userTier }}
                </span>
              </td>
              <td class="p-4 text-right align-middle font-mono">{{ entry.score }}</td>
              <td class="hidden p-4 text-right align-middle text-muted-foreground md:table-cell">
                {{ entry.solvedCount }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationControls v-model:page="page" :page-size="itemsPerPage" :total="total" />
    </main>
  </div>
</template>

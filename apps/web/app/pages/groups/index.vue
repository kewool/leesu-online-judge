<script setup lang="ts">
import { Plus, Search, Users } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '그룹', en: 'Groups' } })

const route = useRoute()
const router = useRouter()
const { user } = useSession()
const { text } = useLocale()

const search = ref(typeof route.query.search === 'string' ? route.query.search : '')
const page = ref(Number(route.query.page || '1') > 0 ? Number(route.query.page) : 1)
const showingMine = ref(route.query.mine === '1' || route.query.mine === 'true')
const pageSize = 20

watch(search, () => {
  page.value = 1
})

watch(showingMine, () => {
  page.value = 1
})

const queryString = computed(() => {
  const params = new URLSearchParams({ page: String(page.value), pageSize: String(pageSize) })
  if (search.value.trim()) params.set('search', search.value.trim())
  if (showingMine.value && user.value) params.set('mine', '1')
  return params.toString()
})

watch(queryString, () => {
  router.replace({
    query: {
      ...(search.value.trim() ? { search: search.value.trim() } : {}),
      ...(showingMine.value && user.value ? { mine: '1' } : {}),
      ...(page.value > 1 ? { page: String(page.value) } : {}),
    },
  })
})

const { data, pending, refresh } = await useAsyncData(
  () => `groups-${queryString.value}`,
  () => useApi<any>(`/groups?${queryString.value}`),
  { watch: [queryString] },
)

const groups = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })

function setMineFilter(value: boolean) {
  showingMine.value = value
}

function visibilityLabel(value: string) {
  if (value === 'PRIVATE') return text('비공개', 'Private')
  return text('공개', 'Public')
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="mb-2 text-3xl font-bold">{{ text('그룹', 'Groups') }}</h1>
          <p class="text-muted-foreground">{{ text('스터디, 학교, 팀 단위로 문제집과 연습을 관리합니다.', 'Manage problem sets and practices by study group, school, or team.') }}</p>
        </div>
        <div v-if="user" class="flex flex-col gap-2 sm:flex-row">
          <NuxtLink to="/groups/invites" class="ui-button ui-button-outline ui-button-size-default">
            {{ text('초대함', 'Invites') }}
          </NuxtLink>
          <NuxtLink to="/groups/create" class="ui-button ui-button-default ui-button-size-default">
          <Plus class="h-4 w-4" />
          {{ text('그룹 만들기', 'Create group') }}
          </NuxtLink>
        </div>
      </div>

      <div class="mb-6 border border-border p-4">
        <label class="mb-2 block text-sm font-medium">{{ text('검색', 'Search') }}</label>
        <div class="mb-4 flex flex-wrap gap-2">
          <button
            class="ui-button ui-button-size-sm"
            :class="showingMine ? 'ui-button-outline' : 'ui-button-default'"
            type="button"
            @click="setMineFilter(false)"
          >
            {{ text('전체 그룹', 'All groups') }}
          </button>
          <button
            v-if="user"
            class="ui-button ui-button-size-sm"
            :class="showingMine ? 'ui-button-default' : 'ui-button-outline'"
            type="button"
            @click="setMineFilter(true)"
          >
            {{ text('내 그룹', 'My groups') }}
          </button>
        </div>
        <div class="relative">
          <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input v-model="search" class="ui-input pl-10" type="search" :placeholder="text('그룹 이름, 주소, 설명 검색', 'Search group name, slug, or description')" />
        </div>
      </div>

      <div v-if="pending && !data" class="ui-empty">{{ text('그룹을 불러오는 중입니다.', 'Loading groups...') }}</div>
      <div v-else-if="groups.length === 0" class="ui-empty">{{ text('표시할 그룹이 없습니다.', 'No groups to display.') }}</div>
      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink v-for="group in groups" :key="group.id" :to="`/groups/${group.slug}`" class="ui-card block transition-colors hover:border-foreground/20">
          <div class="ui-card-header">
            <div class="flex items-start justify-between gap-3">
              <div>
                <div class="ui-card-title">{{ group.name }}</div>
                <div class="ui-card-description mt-1">/{{ group.slug }}</div>
              </div>
              <div class="flex flex-col items-end gap-2">
                <span class="ui-badge ui-badge-secondary">{{ visibilityLabel(group.visibility) }}</span>
                <span v-if="group.pendingJoinRequest" class="ui-badge ui-badge-outline">{{ text('승인 대기중', 'Pending approval') }}</span>
                <span v-else-if="group.viewerRole" class="ui-badge ui-badge-outline">{{ text('가입됨', 'Joined') }}</span>
              </div>
            </div>
          </div>
          <div class="ui-card-content">
            <p class="mb-4 line-clamp-2 text-sm text-muted-foreground">{{ group.description || text('설명이 없습니다.', 'No description.') }}</p>
            <div class="flex flex-wrap gap-3 text-sm text-muted-foreground">
              <span class="inline-flex items-center gap-1">
                <Users class="h-4 w-4" />
                {{ group.memberCount }}
              </span>
              <span>{{ text('문제집 {count}', '{count} problem sets', { count: group.problemSetCount }) }}</span>
              <span>{{ text('연습 {count}', '{count} practices', { count: group.practiceCount }) }}</span>
            </div>
          </div>
        </NuxtLink>
      </div>

      <PaginationControls v-model:page="page" :page-size="pagination.pageSize" :total="pagination.total" />
    </main>
  </div>
</template>

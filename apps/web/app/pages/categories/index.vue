<script setup lang="ts">
definePageMeta({ titleText: { ko: '카테고리', en: 'Categories' } })

const route = useRoute()
const router = useRouter()
const { text } = useLocale()

type ProblemTrack = 'ALGORITHM' | 'AI_ML'

const sortOptions = computed(() => [
  { value: 'popular', label: text('문제 많은 순', 'Most problems') },
  { value: 'name', label: text('이름순', 'Name') },
])

const trackOptions = computed<Array<{ value: ProblemTrack; label: string }>>(() => [
  { value: 'ALGORITHM', label: text('알고리즘', 'Algorithm') },
  { value: 'AI_ML', label: 'AI/ML' },
])

function getQueryValue(key: string) {
  const value = route.query[key]
  return typeof value === 'string' ? value : ''
}

function getTrackQueryValue(): ProblemTrack {
  return getQueryValue('track') === 'AI_ML' ? 'AI_ML' : 'ALGORITHM'
}

const search = ref(getQueryValue('search'))
const sort = ref(sortOptions.value.some((item) => item.value === getQueryValue('sort')) ? getQueryValue('sort') : 'popular')
const selectedTrack = ref<ProblemTrack>(getTrackQueryValue())
const page = ref(Number(getQueryValue('page')) > 0 ? Number(getQueryValue('page')) : 1)
const pageSize = 24

watch([search, sort, selectedTrack], () => {
  page.value = 1
})

watch(
  () => route.query.track,
  () => {
    selectedTrack.value = getTrackQueryValue()
  },
)

const routeQuery = computed<Record<string, string>>(() => {
  const query: Record<string, string> = {}
  if (search.value.trim()) query.search = search.value.trim()
  if (sort.value !== 'popular') query.sort = sort.value
  if (selectedTrack.value !== 'ALGORITHM') query.track = selectedTrack.value
  if (page.value > 1) query.page = String(page.value)
  return query
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
    sort: sort.value,
    track: selectedTrack.value,
  })

  if (search.value.trim()) params.set('search', search.value.trim())

  return params.toString()
})

if (import.meta.client) {
  watch(
    queryString,
    () => {
      const current = new URLSearchParams()
      for (const [key, rawValue] of Object.entries(route.query)) {
        if (typeof rawValue === 'string') current.set(key, rawValue)
      }

      const next = new URLSearchParams(routeQuery.value)
      if (current.toString() !== next.toString()) {
        router.replace({ query: routeQuery.value })
      }
    },
    { immediate: true },
  )
}

const { data, refresh } = await useAsyncData(
  () => `categories-page-${queryString.value}`,
  () => useApi<any>(`/problem-tags?${queryString.value}`),
  { watch: [queryString] },
)

const categories = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })

function getCategoryPath(categoryId: number | string) {
  const path = `/categories/${categoryId}`
  return selectedTrack.value === 'AI_ML'
    ? { path, query: { track: selectedTrack.value } }
    : path
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">{{ text('카테고리', 'Categories') }}</h1>
        <p class="text-muted-foreground">{{ text('문제 태그를 기준으로 원하는 주제를 빠르게 찾을 수 있습니다.', 'Find topics quickly through problem tags.') }}</p>
      </div>

      <div class="mb-6 border border-border p-4">
        <div class="grid gap-3 md:grid-cols-[1fr_180px_220px_auto]">
          <div>
            <label class="mb-2 block text-sm font-medium">{{ text('검색', 'Search') }}</label>
            <input
              v-model="search"
              type="search"
              :placeholder="text('카테고리 이름 검색', 'Search category names')"
              class="ui-input"
            />
          </div>
          <div>
            <label class="mb-2 block text-sm font-medium">{{ text('분류', 'Track') }}</label>
            <select v-model="selectedTrack" class="ui-select">
              <option v-for="option in trackOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>
          <div>
            <label class="mb-2 block text-sm font-medium">{{ text('정렬', 'Sort') }}</label>
            <select v-model="sort" class="ui-select">
              <option v-for="option in sortOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>
          <div class="flex items-end">
            <button type="button" class="ui-button ui-button-outline ui-button-size-default w-full" @click="refresh()">
              {{ text('새로고침', 'Refresh') }}
            </button>
          </div>
        </div>
      </div>

      <div class="mb-4 text-sm text-muted-foreground">{{ text('총 {count}개 카테고리', '{count} categories', { count: pagination.total }) }}</div>

      <div class="overflow-hidden border border-border bg-card">
        <NuxtLink
          v-for="category in categories"
          :key="category.id"
          :to="getCategoryPath(category.id)"
          class="flex items-center justify-between gap-4 border-b border-border px-4 py-3 transition-colors hover:bg-muted/40 last:border-b-0"
        >
          <div class="min-w-0">
            <div class="truncate text-sm font-semibold text-foreground">{{ category.name }}</div>
          </div>
          <div class="shrink-0 text-sm font-medium text-muted-foreground">
            {{ text('{count}문제', '{count} problems', { count: category.problemCount }) }}
          </div>
        </NuxtLink>
      </div>

      <PaginationControls
        v-model:page="page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
      />
    </main>
  </div>
</template>

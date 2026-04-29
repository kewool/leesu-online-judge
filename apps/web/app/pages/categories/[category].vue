<script setup lang="ts">
definePageMeta({ titleText: { ko: '카테고리 상세', en: 'Category' } })

const route = useRoute()
const router = useRouter()
const { user } = useSession()
const { text } = useLocale()
const { getTierClass, hasProblemTier, problemTierScale } = useUi()
const { getProblemDisplayNumber, getProblemPath } = useProblemNavigation()

type ProblemTrack = 'ALGORITHM' | 'AI_ML'

const sortOptions = computed(() => [
  { value: 'number_asc', label: text('번호 오름차순', 'Number ascending') },
  { value: 'difficulty_asc', label: text('쉬운 순', 'Easier first') },
  { value: 'difficulty_desc', label: text('어려운 순', 'Harder first') },
  { value: 'submissions_desc', label: text('제출 많은 순', 'Most submissions') },
  { value: 'accepted_desc', label: text('정답 많은 순', 'Most accepted') },
  { value: 'newest', label: text('최신 문제 순', 'Newest first') },
])

const statusOptions = computed(() => [
  { value: 'all', label: text('전체', 'All') },
  { value: 'solved', label: text('해결한 문제', 'Solved') },
  { value: 'unsolved', label: text('아직 못 푼 문제', 'Unsolved') },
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

function getInitialTier(key: 'minDifficulty' | 'maxDifficulty') {
  const value = getQueryValue(key)
  if (!value) return ''
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 28) return ''
  return String(parsed)
}

const categoryId = computed(() => String(route.params.category))
const search = ref(getQueryValue('search'))
const sort = ref(sortOptions.value.some((item) => item.value === getQueryValue('sort')) ? getQueryValue('sort') : 'number_asc')
const status = ref(user.value && statusOptions.value.some((item) => item.value === getQueryValue('status')) ? getQueryValue('status') : 'all')
const selectedTrack = ref<ProblemTrack>(getTrackQueryValue())
const minDifficulty = ref(getInitialTier('minDifficulty'))
const maxDifficulty = ref(getInitialTier('maxDifficulty'))
const page = ref(Number(getQueryValue('page')) > 0 ? Number(getQueryValue('page')) : 1)
const pageSize = 20

watch([categoryId, search, sort, status, selectedTrack, minDifficulty, maxDifficulty], () => {
  page.value = 1
})

watch(
  () => route.query.track,
  () => {
    selectedTrack.value = getTrackQueryValue()
  },
)

watch(
  () => user.value?.id ?? '',
  () => {
    if (!user.value) status.value = 'all'
  },
)

const normalizedDifficulty = computed(() => {
  const min = minDifficulty.value ? Number(minDifficulty.value) : null
  const max = maxDifficulty.value ? Number(maxDifficulty.value) : null

  if (min !== null && max !== null && min > max) {
    return { min: max, max: min }
  }

  return { min, max }
})

const routeQuery = computed<Record<string, string>>(() => {
  const query: Record<string, string> = {}
  if (search.value.trim()) query.search = search.value.trim()
  if (sort.value !== 'number_asc') query.sort = sort.value
  if (user.value && status.value !== 'all') query.status = status.value
  if (selectedTrack.value !== 'ALGORITHM') query.track = selectedTrack.value
  if (normalizedDifficulty.value.min !== null) query.minDifficulty = String(normalizedDifficulty.value.min)
  if (normalizedDifficulty.value.max !== null) query.maxDifficulty = String(normalizedDifficulty.value.max)
  if (page.value > 1) query.page = String(page.value)
  return query
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    tagId: categoryId.value,
    track: selectedTrack.value,
    page: String(page.value),
    pageSize: String(pageSize),
    sort: sort.value,
  })

  if (search.value.trim()) params.set('search', search.value.trim())
  if (user.value && status.value !== 'all') params.set('status', status.value)
  if (normalizedDifficulty.value.min !== null) params.set('minDifficulty', String(normalizedDifficulty.value.min))
  if (normalizedDifficulty.value.max !== null) params.set('maxDifficulty', String(normalizedDifficulty.value.max))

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
  () => `category-page-${categoryId.value}-${queryString.value}`,
  () => useApi<any>(`/problems?${queryString.value}`),
  { watch: [queryString, categoryId, () => user.value?.id ?? 'guest'] },
)

const { data: categoryData } = await useAsyncData(
  () => `category-detail-${selectedTrack.value}-${categoryId.value}`,
  async () => {
    const response = await useApi<any>(
      `/problem-tags?id=${encodeURIComponent(categoryId.value)}&track=${selectedTrack.value}&page=1&pageSize=1`,
    )
    return response?.items?.[0] ?? null
  },
  { watch: [categoryId, selectedTrack] },
)

const problems = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })
const categoryName = computed(() => categoryData.value?.name ?? categoryId.value)
const categoriesPath = computed(() =>
  selectedTrack.value === 'AI_ML'
    ? { path: '/categories', query: { track: selectedTrack.value } }
    : '/categories',
)

function getTierLabel(index: string) {
  const parsed = Number(index)
  if (!Number.isInteger(parsed)) return text('전체', 'All')
  return problemTierScale[parsed]?.label ?? text('전체', 'All')
}

function clearFilters() {
  search.value = ''
  sort.value = 'number_asc'
  status.value = 'all'
  minDifficulty.value = ''
  maxDifficulty.value = ''
  page.value = 1
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <NuxtLink
        :to="categoriesPath"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        {{ text('카테고리 목록으로', 'Back to categories') }}
      </NuxtLink>

      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">{{ categoryName }}</h1>
        <p class="text-muted-foreground">{{ text('이 카테고리에는 {count}개의 문제가 있습니다.', 'There are {count} problems in this category.', { count: pagination.total }) }}</p>
      </div>

      <div class="mb-6 border border-border p-4">
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div class="xl:col-span-2">
            <label class="mb-2 block text-sm font-medium">{{ text('검색', 'Search') }}</label>
            <input
              v-model="search"
              type="search"
              :placeholder="text('이 카테고리 안에서 검색', 'Search within this category')"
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

          <div v-if="user">
            <label class="mb-2 block text-sm font-medium">{{ text('해결 상태', 'Solve status') }}</label>
            <select v-model="status" class="ui-select">
              <option v-for="option in statusOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>

          <div>
            <label class="mb-2 block text-sm font-medium">{{ text('최소 티어', 'Minimum tier') }}</label>
            <select v-model="minDifficulty" class="ui-select">
              <option value="">{{ text('전체', 'All') }}</option>
              <option v-for="tier in problemTierScale" :key="`min-${tier.index}`" :value="String(tier.index)">
                {{ tier.label }}
              </option>
            </select>
          </div>

          <div>
            <label class="mb-2 block text-sm font-medium">{{ text('최대 티어', 'Maximum tier') }}</label>
            <select v-model="maxDifficulty" class="ui-select">
              <option value="">{{ text('전체', 'All') }}</option>
              <option v-for="tier in problemTierScale" :key="`max-${tier.index}`" :value="String(tier.index)">
                {{ tier.label }}
              </option>
            </select>
          </div>
        </div>

        <div class="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            {{ text('티어', 'Tier') }} {{ normalizedDifficulty.min !== null ? getTierLabel(String(normalizedDifficulty.min)) : text('전체', 'All') }}
            ~
            {{ normalizedDifficulty.max !== null ? getTierLabel(String(normalizedDifficulty.max)) : text('전체', 'All') }}
          </div>
          <div class="flex flex-col gap-2 sm:flex-row">
            <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="refresh()">
              {{ text('새로고침', 'Refresh') }}
            </button>
            <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="clearFilters()">
              {{ text('필터 초기화', 'Reset filters') }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="problems.length === 0" class="ui-empty">{{ text('해당 조건에 맞는 문제가 없습니다.', 'No problems match these filters.') }}</div>

      <div v-else class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th v-if="user" class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('상태', 'Status') }}</th>
              <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('번호', 'No.') }}</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('제목', 'Title') }}</th>
              <th class="hidden h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">{{ text('정답률', 'Rate') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="problem in problems" :key="problem.id" class="border-b transition-colors hover:bg-muted/50">
              <td v-if="user" class="p-4 align-middle">
                <span
                  v-if="problem.isSolvedByMe"
                  class="ui-badge ui-badge-outline border-green-500/20 bg-green-500/10 text-green-600"
                >
                  {{ text('해결', 'Solved') }}
                </span>
              </td>
              <td class="p-4 align-middle font-mono text-sm">{{ getProblemDisplayNumber(problem) }}</td>
              <td class="p-4 align-middle">
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <NuxtLink :to="getProblemPath(problem)" class="break-keep font-medium hover:underline [overflow-wrap:anywhere]">
                    {{ problem.title }}
                  </NuxtLink>
                  <ProblemTierBadge :tier="problem.problemTier" />
                  <ProblemVisibilityBadge :visibility="problem.visibility" />
                </div>
              </td>
              <td class="hidden p-4 align-middle text-muted-foreground md:table-cell">
                {{
                  problem.submissionCount > 0
                    ? `${((problem.acceptedCount / problem.submissionCount) * 100).toFixed(1)}%`
                    : '0.0%'
                }}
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

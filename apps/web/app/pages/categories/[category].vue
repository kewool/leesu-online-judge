<script setup lang="ts">
definePageMeta({ title: '카테고리 상세' })

const route = useRoute()
const router = useRouter()
const { user, fetchMe } = useSession()
const { getTierClass, hasProblemTier, problemTierScale } = useUi()

await fetchMe()

const sortOptions = [
  { value: 'number_asc', label: '번호 오름차순' },
  { value: 'difficulty_asc', label: '쉬운 순' },
  { value: 'difficulty_desc', label: '어려운 순' },
  { value: 'submissions_desc', label: '제출 많은 순' },
  { value: 'accepted_desc', label: '정답 많은 순' },
  { value: 'newest', label: '최신 문제 순' },
] as const

const statusOptions = [
  { value: 'all', label: '전체' },
  { value: 'solved', label: '해결한 문제' },
  { value: 'unsolved', label: '아직 못 푼 문제' },
] as const

function getQueryValue(key: string) {
  const value = route.query[key]
  return typeof value === 'string' ? value : ''
}

function getInitialTier(key: 'minDifficulty' | 'maxDifficulty') {
  const value = getQueryValue(key)
  if (!value) return ''
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 28) return ''
  return String(parsed)
}

const category = computed(() => String(route.params.category))
const search = ref(getQueryValue('search'))
const sort = ref(sortOptions.some((item) => item.value === getQueryValue('sort')) ? getQueryValue('sort') : 'number_asc')
const status = ref(user.value && statusOptions.some((item) => item.value === getQueryValue('status')) ? getQueryValue('status') : 'all')
const minDifficulty = ref(getInitialTier('minDifficulty'))
const maxDifficulty = ref(getInitialTier('maxDifficulty'))
const page = ref(Number(getQueryValue('page')) > 0 ? Number(getQueryValue('page')) : 1)
const pageSize = 20

watch([category, search, sort, status, minDifficulty, maxDifficulty], () => {
  page.value = 1
})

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
  if (normalizedDifficulty.value.min !== null) query.minDifficulty = String(normalizedDifficulty.value.min)
  if (normalizedDifficulty.value.max !== null) query.maxDifficulty = String(normalizedDifficulty.value.max)
  if (page.value > 1) query.page = String(page.value)
  return query
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    tag: category.value,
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
  () => `category-page-${category.value}-${queryString.value}`,
  () => useApi<any>(`/problems?${queryString.value}`),
  { watch: [queryString, category, () => user.value?.id ?? 'guest'] },
)

const problems = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })

function getTierLabel(index: string) {
  const parsed = Number(index)
  if (!Number.isInteger(parsed)) return '전체'
  return problemTierScale[parsed]?.label ?? '전체'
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
        to="/categories"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        카테고리 목록으로
      </NuxtLink>

      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">{{ category }}</h1>
        <p class="text-muted-foreground">이 카테고리에는 {{ pagination.total }}개의 문제가 있습니다.</p>
      </div>

      <div class="mb-6 border border-border p-4">
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <div class="xl:col-span-2">
            <label class="mb-2 block text-sm font-medium">검색</label>
            <input
              v-model="search"
              type="search"
              placeholder="이 카테고리 안에서 검색"
              class="ui-input"
            />
          </div>

          <div>
            <label class="mb-2 block text-sm font-medium">정렬</label>
            <select v-model="sort" class="ui-select">
              <option v-for="option in sortOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>

          <div v-if="user">
            <label class="mb-2 block text-sm font-medium">해결 상태</label>
            <select v-model="status" class="ui-select">
              <option v-for="option in statusOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>

          <div>
            <label class="mb-2 block text-sm font-medium">최소 티어</label>
            <select v-model="minDifficulty" class="ui-select">
              <option value="">전체</option>
              <option v-for="tier in problemTierScale" :key="`min-${tier.index}`" :value="String(tier.index)">
                {{ tier.label }}
              </option>
            </select>
          </div>

          <div>
            <label class="mb-2 block text-sm font-medium">최대 티어</label>
            <select v-model="maxDifficulty" class="ui-select">
              <option value="">전체</option>
              <option v-for="tier in problemTierScale" :key="`max-${tier.index}`" :value="String(tier.index)">
                {{ tier.label }}
              </option>
            </select>
          </div>
        </div>

        <div class="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">
            티어 {{ normalizedDifficulty.min !== null ? getTierLabel(String(normalizedDifficulty.min)) : '전체' }}
            ~
            {{ normalizedDifficulty.max !== null ? getTierLabel(String(normalizedDifficulty.max)) : '전체' }}
          </div>
          <div class="flex flex-col gap-2 sm:flex-row">
            <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="refresh()">
              새로고침
            </button>
            <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="clearFilters()">
              필터 초기화
            </button>
          </div>
        </div>
      </div>

      <div v-if="problems.length === 0" class="ui-empty">해당 조건에 맞는 문제가 없습니다.</div>

      <div v-else class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th v-if="user" class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">상태</th>
              <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">번호</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">제목</th>
              <th class="h-12 w-24 px-4 text-left align-middle font-medium text-muted-foreground">티어</th>
              <th class="hidden h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">정답률</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="problem in problems" :key="problem.id" class="border-b transition-colors hover:bg-muted/50">
              <td v-if="user" class="p-4 align-middle">
                <span
                  v-if="problem.isSolvedByMe"
                  class="ui-badge ui-badge-outline border-green-500/20 bg-green-500/10 text-green-600"
                >
                  해결
                </span>
              </td>
              <td class="p-4 align-middle font-mono text-sm">{{ problem.number }}</td>
              <td class="p-4 align-middle">
                <NuxtLink :to="`/problems/${problem.number}`" class="font-medium hover:underline">
                  {{ problem.title }}
                </NuxtLink>
              </td>
              <td class="p-4 align-middle">
                <span
                  v-if="hasProblemTier(problem.problemTier)"
                  :class="['ui-badge ui-badge-outline', getTierClass(problem.problemTier)]"
                >
                  {{ problem.problemTier }}
                </span>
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

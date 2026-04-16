<script setup lang="ts">
definePageMeta({ title: '문제' })

const route = useRoute()
const router = useRouter()
const { user, fetchMe } = useSession()
const { getTierClass, hasProblemTier, problemTierScale } = useUi()

await fetchMe()

const sortOptions = [
  { value: 'number_asc', label: '번호 오름차순' },
  { value: 'number_desc', label: '번호 내림차순' },
  { value: 'difficulty_asc', label: '쉬운 순' },
  { value: 'difficulty_desc', label: '어려운 순' },
  { value: 'submissions_desc', label: '제출 많은 순' },
  { value: 'accepted_desc', label: '정답 많은 순' },
  { value: 'newest', label: '최신 문제 순' },
  { value: 'title_asc', label: '제목 가나다순' },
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

function getInitialPage() {
  const value = Number(getQueryValue('page'))
  return Number.isInteger(value) && value > 0 ? value : 1
}

function getInitialTier(key: 'minDifficulty' | 'maxDifficulty') {
  const value = getQueryValue(key)
  if (!value) return ''
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 28) return ''
  return String(parsed)
}

function isValidSort(value: string) {
  return sortOptions.some((option) => option.value === value)
}

function isValidStatus(value: string) {
  return statusOptions.some((option) => option.value === value)
}

const search = ref(getQueryValue('search'))
const sort = ref(isValidSort(getQueryValue('sort')) ? getQueryValue('sort') : 'number_asc')
const status = ref(
  user.value && isValidStatus(getQueryValue('status')) ? getQueryValue('status') : 'all',
)
const selectedTag = ref(getQueryValue('tag'))
const minDifficulty = ref(getInitialTier('minDifficulty'))
const maxDifficulty = ref(getInitialTier('maxDifficulty'))
const page = ref(getInitialPage())
const pageSize = 20

watch([search, sort, status, selectedTag, minDifficulty, maxDifficulty], () => {
  page.value = 1
})

watch(
  () => user.value?.id ?? '',
  () => {
    if (!user.value) {
      status.value = 'all'
    }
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
  if (selectedTag.value) query.tag = selectedTag.value
  if (normalizedDifficulty.value.min !== null) query.minDifficulty = String(normalizedDifficulty.value.min)
  if (normalizedDifficulty.value.max !== null) query.maxDifficulty = String(normalizedDifficulty.value.max)
  if (page.value > 1) query.page = String(page.value)

  return query
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (search.value.trim()) params.set('search', search.value.trim())
  if (sort.value !== 'number_asc') params.set('sort', sort.value)
  if (user.value && status.value !== 'all') params.set('status', status.value)
  if (selectedTag.value) params.set('tag', selectedTag.value)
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
        if (typeof rawValue === 'string') {
          current.set(key, rawValue)
        }
      }

      const next = new URLSearchParams(routeQuery.value)
      if (current.toString() !== next.toString()) {
        router.replace({ query: routeQuery.value })
      }
    },
    { immediate: true },
  )
}

const [{ data, refresh }, { data: tagsData }] = await Promise.all([
  useAsyncData(
    () => `problems-page-${queryString.value}`,
    () => useApi<any>(`/problems?${queryString.value}`),
    { watch: [queryString, () => user.value?.id ?? 'guest'] },
  ),
  useAsyncData('problems-popular-tags', () => useApi<any>('/problem-tags?page=1&pageSize=12&sort=popular')),
])

const problems = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })
const tags = computed(() => tagsData.value?.items ?? [])
const activeFilterCount = computed(() => {
  let count = 0
  if (search.value.trim()) count += 1
  if (sort.value !== 'number_asc') count += 1
  if (user.value && status.value !== 'all') count += 1
  if (selectedTag.value) count += 1
  if (normalizedDifficulty.value.min !== null || normalizedDifficulty.value.max !== null) count += 1
  return count
})

function clearFilters() {
  search.value = ''
  sort.value = 'number_asc'
  status.value = 'all'
  selectedTag.value = ''
  minDifficulty.value = ''
  maxDifficulty.value = ''
  page.value = 1
}

function toggleTag(slug: string) {
  selectedTag.value = selectedTag.value === slug ? '' : slug
}

function getTierLabel(index: string) {
  const parsed = Number(index)
  if (!Number.isInteger(parsed)) return '전체'
  return problemTierScale[parsed]?.label ?? '전체'
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="mb-2 text-3xl font-bold">문제</h1>
          <p class="text-muted-foreground">태그, 난이도, 해결 여부로 문제를 빠르게 찾을 수 있습니다.</p>
        </div>
        <div v-if="user" class="flex flex-col gap-2 sm:flex-row">
          <NuxtLink to="/problems/mine" class="ui-button ui-button-outline ui-button-size-default">
            내 문제
          </NuxtLink>
          <NuxtLink to="/problems/new" class="ui-button ui-button-default ui-button-size-default">
            문제 만들기
          </NuxtLink>
        </div>
      </div>

      <div class="mb-6 border border-border p-4">
        <div class="mb-4 flex flex-col gap-3 lg:flex-row">
          <div class="flex-1">
            <label class="mb-2 block text-sm font-medium">검색</label>
            <input
              v-model="search"
              type="search"
              placeholder="문제 제목 또는 번호 검색"
              class="ui-input"
            />
          </div>

          <div class="grid gap-3 sm:grid-cols-2 lg:w-[520px] lg:grid-cols-2">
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
        </div>

        <div class="mb-4">
          <div class="mb-2 flex items-center justify-between gap-3">
            <label class="text-sm font-medium">인기 태그</label>
            <NuxtLink to="/categories" class="text-sm text-muted-foreground hover:text-foreground">
              전체 카테고리 보기
            </NuxtLink>
          </div>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="tag in tags"
              :key="tag.slug"
              type="button"
              :class="[
                'ui-badge border px-3 py-1 text-xs transition-colors',
                selectedTag === tag.slug
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-background text-foreground hover:border-foreground/30',
              ]"
              @click="toggleTag(tag.slug)"
            >
              {{ tag.name }} · {{ tag.problemCount }}
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>검색 결과 {{ pagination.total }}문제</span>
            <span v-if="activeFilterCount > 0">필터 {{ activeFilterCount }}개 적용 중</span>
            <span v-if="normalizedDifficulty.min !== null || normalizedDifficulty.max !== null">
              티어 {{ normalizedDifficulty.min !== null ? getTierLabel(String(normalizedDifficulty.min)) : '전체' }}
              ~
              {{ normalizedDifficulty.max !== null ? getTierLabel(String(normalizedDifficulty.max)) : '전체' }}
            </span>
          </div>

          <div class="flex flex-col gap-2 sm:flex-row">
            <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="refresh()">
              새로고침
            </button>
            <button
              type="button"
              class="ui-button ui-button-outline ui-button-size-default"
              :disabled="activeFilterCount === 0"
              @click="clearFilters()"
            >
              필터 초기화
            </button>
          </div>
        </div>
      </div>

      <div class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th v-if="user" class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">상태</th>
              <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">번호</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">제목</th>
              <th class="h-12 w-24 px-4 text-center align-middle font-medium text-muted-foreground">제출</th>
              <th class="h-12 w-28 px-4 text-center align-middle font-medium text-muted-foreground">정답 수</th>
              <th class="h-12 w-24 px-4 text-center align-middle font-medium text-muted-foreground">정답률</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="problems.length === 0">
              <td :colspan="user ? 6 : 5" class="py-8 text-center text-muted-foreground">
                조건에 맞는 문제가 없습니다.
              </td>
            </tr>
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
                <div class="flex items-center justify-between gap-3">
                  <div class="min-w-0 flex-1">
                    <NuxtLink :to="`/problems/${problem.number}`" class="font-medium hover:underline">
                      {{ problem.title }}
                    </NuxtLink>
                  </div>
                  <span
                    v-if="hasProblemTier(problem.problemTier)"
                    :class="['ui-badge ui-badge-outline', getTierClass(problem.problemTier)]"
                  >
                    {{ problem.problemTier }}
                  </span>
                </div>
              </td>
              <td class="p-4 text-center align-middle text-sm text-muted-foreground">
                {{ problem.submissionCount.toLocaleString() }}
              </td>
              <td class="p-4 text-center align-middle text-sm text-muted-foreground">
                {{ problem.acceptedCount.toLocaleString() }}
              </td>
              <td class="p-4 text-center align-middle text-sm text-muted-foreground">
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

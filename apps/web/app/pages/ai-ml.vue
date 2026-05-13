<script setup lang="ts">
definePageMeta({ titleText: { ko: 'AI/ML', en: 'AI/ML' } })

const route = useRoute()
const router = useRouter()
const { user, loaded } = useSession()
const { text } = useLocale()
const { problemTierScale } = useUi()
const problemListStorageKey = 'loj:last-problem-list:AI_ML'

watch(
  () => route.fullPath,
  (fullPath) => {
    if (import.meta.client) {
      sessionStorage.setItem(problemListStorageKey, fullPath)
    }
  },
  { immediate: true },
)

const pageSize = 20

const sortOptions = computed(() => [
  { value: 'number_asc', label: text('번호 오름차순', 'Number ascending') },
  { value: 'number_desc', label: text('번호 내림차순', 'Number descending') },
  { value: 'difficulty_asc', label: text('쉬운 순', 'Easier first') },
  { value: 'difficulty_desc', label: text('어려운 순', 'Harder first') },
  { value: 'submissions_desc', label: text('제출 많은 순', 'Most submissions') },
  { value: 'accepted_desc', label: text('정답 많은 순', 'Most accepted') },
  { value: 'newest', label: text('최신 문제 순', 'Newest first') },
  { value: 'title_asc', label: text('제목 가나다순', 'Title A-Z') },
])

const statusOptions = computed(() => [
  { value: 'all', label: text('전체', 'All') },
  { value: 'solved', label: text('해결한 문제', 'Solved') },
  { value: 'unsolved', label: text('아직 못 푼 문제', 'Unsolved') },
])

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
  return sortOptions.value.some((option) => option.value === value)
}

function isValidStatus(value: string) {
  return statusOptions.value.some((option) => option.value === value)
}

const search = ref(getQueryValue('search'))
const sort = ref(isValidSort(getQueryValue('sort')) ? getQueryValue('sort') : 'number_asc')
const status = ref(
  user.value && isValidStatus(getQueryValue('status')) ? getQueryValue('status') : 'all',
)
const bookmarkedOnly = ref(user.value && ['true', '1'].includes(getQueryValue('bookmarked')))
const selectedTagId = ref(getQueryValue('tagId') || getQueryValue('tag'))
const minDifficulty = ref(getInitialTier('minDifficulty'))
const maxDifficulty = ref(getInitialTier('maxDifficulty'))
const page = ref(getInitialPage())
const viewerCacheKey = computed(() =>
  user.value
    ? `${user.value.id}:${user.value.role}`
    : loaded.value
      ? 'guest'
      : 'pending',
)

watch([search, sort, status, bookmarkedOnly, selectedTagId, minDifficulty, maxDifficulty], () => {
  page.value = 1
})

watch(
  () => user.value?.id ?? '',
  () => {
    if (!user.value) {
      status.value = 'all'
      bookmarkedOnly.value = false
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
  if (user.value && bookmarkedOnly.value) query.bookmarked = 'true'
  if (selectedTagId.value) query.tagId = selectedTagId.value
  if (normalizedDifficulty.value.min !== null) query.minDifficulty = String(normalizedDifficulty.value.min)
  if (normalizedDifficulty.value.max !== null) query.maxDifficulty = String(normalizedDifficulty.value.max)
  if (page.value > 1) query.page = String(page.value)

  return query
})

const problemsQuery = computed(() => {
  const params = new URLSearchParams({
    track: 'AI_ML',
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (search.value.trim()) params.set('search', search.value.trim())
  if (sort.value !== 'number_asc') params.set('sort', sort.value)
  if (user.value && status.value !== 'all') params.set('status', status.value)
  if (user.value && bookmarkedOnly.value) params.set('bookmarked', 'true')
  if (selectedTagId.value) params.set('tagId', selectedTagId.value)
  if (normalizedDifficulty.value.min !== null) params.set('minDifficulty', String(normalizedDifficulty.value.min))
  if (normalizedDifficulty.value.max !== null) params.set('maxDifficulty', String(normalizedDifficulty.value.max))

  return params.toString()
})

if (import.meta.client) {
  watch(
    problemsQuery,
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

const { data: problemsData, pending: problemsPending, refresh } = await useAsyncData(
  'ai-ml-problems',
  () => useApi<any>(`/problems?${problemsQuery.value}`),
  {
    watch: [problemsQuery, viewerCacheKey],
  },
)
const { data: tagsData, pending: tagsPending } = useLazyAsyncData(
  'ai-ml-popular-tags',
  () => useApi<any>('/problem-tags?page=1&pageSize=12&sort=popular&track=AI_ML'),
)

const problems = computed(() => problemsData.value?.items ?? [])
const pagination = computed(() => problemsData.value?.pagination ?? { page: 1, pageSize, total: 0 })
const tags = computed(() => tagsData.value?.items ?? [])
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const problemsLoading = computed(() => problemsPending.value && !problemsData.value)
const activeFilterCount = computed(() => {
  let count = 0
  if (search.value.trim()) count += 1
  if (sort.value !== 'number_asc') count += 1
  if (user.value && status.value !== 'all') count += 1
  if (user.value && bookmarkedOnly.value) count += 1
  if (selectedTagId.value) count += 1
  if (normalizedDifficulty.value.min !== null || normalizedDifficulty.value.max !== null) count += 1
  return count
})

function clearFilters() {
  search.value = ''
  sort.value = 'number_asc'
  status.value = 'all'
  bookmarkedOnly.value = false
  selectedTagId.value = ''
  minDifficulty.value = ''
  maxDifficulty.value = ''
  page.value = 1
}

function toggleTag(tagId: string) {
  selectedTagId.value = selectedTagId.value === tagId ? '' : tagId
}

function getProblemDisplayNumber(problem: { trackNumber?: number | null; number: number }) {
  return problem.trackNumber ?? problem.number
}

function getAiMlProblemPath(problem: { trackNumber?: number | null; number: number }) {
  return `/ai-ml/problems/${getProblemDisplayNumber(problem)}`
}

function getAcceptRate(problem: { acceptedCount: number; submissionCount: number }) {
  return problem.submissionCount > 0
    ? `${((problem.acceptedCount / problem.submissionCount) * 100).toFixed(1)}%`
    : '0.0%'
}

function getTierLabel(index: string) {
  const parsed = Number(index)
  if (!Number.isInteger(parsed)) return text('전체', 'All')
  return problemTierScale[parsed]?.label ?? text('전체', 'All')
}

function getJudgeStrategyBadge(problem: { judgeStrategy?: string | null }) {
  if (problem.judgeStrategy === 'SPECIAL') {
    return {
      label: text('스페셜 저지', 'Special judge'),
      shortLabel: 'SPJ',
      className: 'border-orange-500/25 bg-orange-500/10 text-orange-600',
    }
  }

  if (problem.judgeStrategy === 'INTERACTIVE') {
    return {
      label: text('인터랙티브', 'Interactive'),
      shortLabel: 'INT',
      className: 'border-sky-500/25 bg-sky-500/10 text-sky-600',
    }
  }

  return null
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="mb-2 text-3xl font-bold">AI/ML</h1>
          <p class="text-muted-foreground">
            {{
              text(
                '신경망, 수치 계산, 모델 구성 요소를 직접 구현하는 문제를 찾을 수 있습니다.',
                'Find neural network, numerical computing, and model component implementation problems.',
              )
            }}
          </p>
        </div>
        <NuxtLink
          v-if="isAdmin"
          to="/problems/new?track=AI_ML"
          class="ui-button ui-button-default ui-button-size-default"
        >
          {{ text('문제 만들기', 'Create problem') }}
        </NuxtLink>
      </div>

      <div class="mb-6 border border-border p-4">
        <div class="mb-4 flex flex-col gap-3 lg:flex-row">
          <div class="flex-1">
            <label class="mb-2 block text-sm font-medium">{{ text('검색', 'Search') }}</label>
            <input
              v-model="search"
              type="search"
              :placeholder="text('문제 제목 또는 번호 검색', 'Search by problem title or number')"
              class="ui-input"
            />
          </div>

          <div class="grid gap-3 sm:grid-cols-2 lg:w-[780px] lg:grid-cols-3">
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

            <div v-if="user">
              <label class="mb-2 block text-sm font-medium">{{ text('북마크', 'Bookmarks') }}</label>
              <label class="flex h-10 items-center gap-2 rounded-md border border-input px-3 text-sm">
                <input v-model="bookmarkedOnly" type="checkbox" class="h-4 w-4" />
                <span>{{ text('북마크한 문제만', 'Bookmarked only') }}</span>
              </label>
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
        </div>

        <div class="mb-4">
          <div class="mb-2 flex items-center justify-between gap-3">
            <label class="text-sm font-medium">{{ text('인기 태그', 'Popular tags') }}</label>
            <NuxtLink to="/categories?track=AI_ML" class="text-sm text-muted-foreground hover:text-foreground">
              {{ text('전체 카테고리 보기', 'View all categories') }}
            </NuxtLink>
          </div>
          <div v-if="tagsPending && tags.length === 0" class="text-sm text-muted-foreground">
            {{ text('태그를 불러오는 중입니다.', 'Loading tags...') }}
          </div>
          <div v-else class="flex flex-wrap gap-2">
            <button
              v-for="tag in tags"
              :key="tag.id"
              type="button"
              :class="[
                'ui-badge border px-3 py-1 text-xs transition-colors',
                selectedTagId === String(tag.id)
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border bg-background text-foreground hover:border-foreground/30',
              ]"
              @click="toggleTag(String(tag.id))"
            >
              {{ tag.name }} · {{ tag.problemCount }}
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{{ text('검색 결과 {count}문제', '{count} results', { count: pagination.total }) }}</span>
            <span v-if="activeFilterCount > 0">{{ text('필터 {count}개 적용 중', '{count} filters applied', { count: activeFilterCount }) }}</span>
            <span v-if="normalizedDifficulty.min !== null || normalizedDifficulty.max !== null">
              {{ text('티어', 'Tier') }} {{ normalizedDifficulty.min !== null ? getTierLabel(String(normalizedDifficulty.min)) : text('전체', 'All') }}
              ~
              {{ normalizedDifficulty.max !== null ? getTierLabel(String(normalizedDifficulty.max)) : text('전체', 'All') }}
            </span>
          </div>

          <div class="flex flex-col gap-2 sm:flex-row">
            <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="refresh()">
              {{ text('새로고침', 'Refresh') }}
            </button>
            <button
              type="button"
              class="ui-button ui-button-outline ui-button-size-default"
              :disabled="activeFilterCount === 0"
              @click="clearFilters()"
            >
              {{ text('필터 초기화', 'Reset filters') }}
            </button>
          </div>
        </div>
      </div>

      <div v-if="problemsLoading" class="border border-border py-12 text-center text-muted-foreground">
        {{ text('문제를 불러오는 중입니다.', 'Loading problems...') }}
      </div>

      <template v-else>
        <div class="space-y-3 md:hidden">
          <div v-if="problems.length === 0" class="border border-border py-8 text-center text-muted-foreground">
            {{ text('조건에 맞는 AI/ML 문제가 없습니다.', 'No AI/ML problems match these filters.') }}
          </div>

          <NuxtLink
            v-for="problem in problems"
            :key="problem.id"
            :to="getAiMlProblemPath(problem)"
            class="block border border-border p-4 transition-colors hover:bg-muted/50"
          >
            <div class="mb-3 flex items-start justify-between gap-3">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <span class="font-mono text-sm text-muted-foreground">
                  #{{ getProblemDisplayNumber(problem) }}
                </span>
                <ProblemVisibilityBadge :visibility="problem.visibility" />
                <span
                  v-if="problem.isSolvedByMe"
                  class="ui-badge ui-badge-outline border-green-500/20 bg-green-500/10 text-green-600"
                >
                  {{ text('해결', 'Solved') }}
                </span>
              </div>
            </div>

            <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span class="break-keep text-base font-semibold leading-6 [overflow-wrap:anywhere]">
                {{ problem.title }}
              </span>
              <ProblemTierBadge :tier="problem.problemTier" />
            </div>

            <div v-if="getJudgeStrategyBadge(problem)" class="mt-2">
              <span
                :class="[
                  'ui-badge ui-badge-outline text-[11px] font-semibold uppercase tracking-wide',
                  getJudgeStrategyBadge(problem)?.className,
                ]"
                :title="getJudgeStrategyBadge(problem)?.label"
              >
                {{ getJudgeStrategyBadge(problem)?.shortLabel }}
              </span>
            </div>

            <div class="mt-4 grid grid-cols-3 gap-2 text-xs text-muted-foreground">
              <div>
                <div>{{ text('제출', 'Submissions') }}</div>
                <div class="mt-1 font-medium text-foreground">{{ problem.submissionCount.toLocaleString() }}</div>
              </div>
              <div>
                <div>{{ text('정답', 'Accepted') }}</div>
                <div class="mt-1 font-medium text-foreground">{{ problem.acceptedCount.toLocaleString() }}</div>
              </div>
              <div>
                <div>{{ text('정답률', 'Rate') }}</div>
                <div class="mt-1 font-medium text-foreground">{{ getAcceptRate(problem) }}</div>
              </div>
            </div>
          </NuxtLink>
        </div>

        <div class="hidden overflow-x-auto border border-border md:block">
          <table class="w-full caption-bottom text-sm">
            <thead>
              <tr class="border-b">
                <th v-if="user" class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">
                  {{ text('상태', 'Status') }}
                </th>
                <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">
                  {{ text('번호', 'No.') }}
                </th>
                <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">
                  {{ text('제목', 'Title') }}
                </th>
                <th class="h-12 w-24 px-4 text-center align-middle font-medium text-muted-foreground">
                  {{ text('제출', 'Submissions') }}
                </th>
                <th class="h-12 w-28 px-4 text-center align-middle font-medium text-muted-foreground">
                  {{ text('정답 수', 'Accepted') }}
                </th>
                <th class="h-12 w-24 px-4 text-center align-middle font-medium text-muted-foreground">
                  {{ text('정답률', 'Rate') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="problems.length === 0">
                <td :colspan="user ? 6 : 5" class="py-8 text-center text-muted-foreground">
                  {{ text('조건에 맞는 AI/ML 문제가 없습니다.', 'No AI/ML problems match these filters.') }}
                </td>
              </tr>
              <tr v-for="problem in problems" :key="problem.id" class="border-b transition-colors hover:bg-muted/50">
                <td v-if="user" class="p-4 align-middle">
                  <span
                    v-if="problem.isSolvedByMe"
                    class="ui-badge ui-badge-outline border-green-500/20 bg-green-500/10 text-green-600"
                  >
                    {{ text('해결', 'Solved') }}
                  </span>
                </td>
                <td class="p-4 align-middle font-mono text-sm">
                  #{{ getProblemDisplayNumber(problem) }}
                </td>
                <td class="p-4 align-middle">
                  <div class="flex min-w-0 flex-wrap items-center gap-2">
                    <NuxtLink
                      :to="getAiMlProblemPath(problem)"
                      class="break-keep font-medium hover:underline [overflow-wrap:anywhere]"
                    >
                      {{ problem.title }}
                    </NuxtLink>
                    <ProblemTierBadge :tier="problem.problemTier" />
                    <ProblemVisibilityBadge :visibility="problem.visibility" />
                    <span
                      v-if="getJudgeStrategyBadge(problem)"
                      :class="[
                        'ui-badge ui-badge-outline text-[11px] font-semibold uppercase tracking-wide',
                        getJudgeStrategyBadge(problem)?.className,
                      ]"
                      :title="getJudgeStrategyBadge(problem)?.label"
                    >
                      {{ getJudgeStrategyBadge(problem)?.shortLabel }}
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
                  {{ getAcceptRate(problem) }}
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

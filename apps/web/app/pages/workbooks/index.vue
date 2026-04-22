<script setup lang="ts">
import { BookOpen, Clock3, Heart, Plus, User } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '문제집', en: 'Workbooks' } })

const route = useRoute()
const router = useRouter()
const { user, loaded } = useSession()
const { text } = useLocale()
const { formatDate } = useUi()

const sortOptions = computed(() => [
  { value: 'updated', label: text('최근 수정순', 'Recently updated') },
  { value: 'newest', label: text('최근 생성순', 'Newest first') },
  { value: 'oldest', label: text('먼저 생성된 순', 'Oldest first') },
  { value: 'likes_desc', label: text('좋아요 많은순', 'Most liked') },
  { value: 'problems_desc', label: text('문제 많은순', 'Most problems') },
  { value: 'title_asc', label: text('제목 가나다순', 'Title A-Z') },
] as const)

const scopeOptions = computed(() => [
  { value: 'all', label: text('공개 문제집', 'Public workbooks') },
  { value: 'mine', label: text('내 문제집', 'My workbooks') },
] as const)

function getQueryValue(key: string) {
  const value = route.query[key]
  return typeof value === 'string' ? value : ''
}

function getInitialPage() {
  const value = Number(getQueryValue('page'))
  return Number.isInteger(value) && value > 0 ? value : 1
}

function isValidSort(value: string) {
  return sortOptions.value.some((option) => option.value === value)
}

function isValidScope(value: string) {
  return scopeOptions.value.some((option) => option.value === value)
}

const search = ref(getQueryValue('search'))
const sort = ref(isValidSort(getQueryValue('sort')) ? getQueryValue('sort') : 'oldest')
const scope = ref(
  user.value && isValidScope(getQueryValue('scope')) ? getQueryValue('scope') : 'all',
)
const page = ref(getInitialPage())
const pageSize = 12
const likeSaving = reactive<Record<string, boolean>>({})
const viewerCacheKey = computed(() =>
  user.value
    ? `${user.value.id}:${user.value.role}`
    : loaded.value
      ? 'guest'
      : 'pending',
)

watch([search, sort, scope], () => {
  page.value = 1
})

watch(
  () => user.value?.id ?? '',
  () => {
    if (!user.value) {
      scope.value = 'all'
    }
  },
)

const routeQuery = computed<Record<string, string>>(() => {
  const query: Record<string, string> = {}

  if (search.value.trim()) query.search = search.value.trim()
  if (sort.value !== 'oldest') query.sort = sort.value
  if (user.value && scope.value === 'mine') query.scope = scope.value
  if (page.value > 1) query.page = String(page.value)

  return query
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (search.value.trim()) params.set('search', search.value.trim())
  if (sort.value !== 'oldest') params.set('sort', sort.value)
  if (user.value && scope.value === 'mine') params.set('mine', 'true')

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

const { data, pending, refresh } = useLazyAsyncData(
  () => `workbooks-page-${viewerCacheKey.value}-${queryString.value}`,
  () => useApi<any>(`/workbooks?${queryString.value}`),
  { watch: [queryString, viewerCacheKey] },
)

const workbooks = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })
const workbooksLoading = computed(() => pending.value && !data.value)
const activeFilterCount = computed(() => {
  let count = 0
  if (search.value.trim()) count += 1
  if (sort.value !== 'oldest') count += 1
  if (user.value && scope.value === 'mine') count += 1
  return count
})

function getWorkbookProblemCount(workbook: any) {
  return Math.max(0, Number(workbook.problemCount ?? 0))
}

function getWorkbookSolvedCount(workbook: any) {
  return Math.min(
    getWorkbookProblemCount(workbook),
    Math.max(0, Number(workbook.solvedCountByMe ?? 0)),
  )
}

function getWorkbookProgressPercentage(workbook: any) {
  const total = getWorkbookProblemCount(workbook)
  if (total === 0) return 0
  return (getWorkbookSolvedCount(workbook) / total) * 100
}

function clearFilters() {
  search.value = ''
  sort.value = 'updated'
  scope.value = 'all'
  page.value = 1
}

async function toggleLike(workbook: any) {
  if (!user.value) {
    await navigateToLoginRedirect()
    return
  }

  if (likeSaving[workbook.id]) {
    return
  }

  likeSaving[workbook.id] = true

  try {
    const result = await useApi<any>(`/workbooks/${workbook.id}/like`, {
      method: workbook.likedByMe ? 'DELETE' : 'POST',
    })

    workbook.likedByMe = result.likedByMe
    workbook.likeCount = result.likeCount
  } finally {
    likeSaving[workbook.id] = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="mb-2 text-3xl font-bold">{{ text('문제집', 'Workbooks') }}</h1>
          <p class="text-muted-foreground">{{ text('문제 묶음을 빠르게 찾고 바로 저장해 둘 수 있습니다.', 'Find grouped problem sets and save them quickly.') }}</p>
        </div>
        <div v-if="user" class="flex flex-col gap-2 sm:flex-row">
          <NuxtLink to="/workbooks/new" class="ui-button ui-button-default ui-button-size-default">
            <Plus class="h-4 w-4" />
            {{ text('문제집 만들기', 'Create workbook') }}
          </NuxtLink>
        </div>
      </div>

      <div class="mb-6 border border-border p-4">
        <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px_180px]">
          <div>
            <label class="mb-2 block text-sm font-medium">{{ text('검색', 'Search') }}</label>
            <input
              v-model="search"
              type="search"
              :placeholder="text('문제집 제목, 설명, 작성자 검색', 'Search by workbook title, description, or author')"
              class="ui-input"
            />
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
            <label class="mb-2 block text-sm font-medium">{{ text('보기 범위', 'Scope') }}</label>
            <select v-model="scope" class="ui-select">
              <option v-for="option in scopeOptions" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
          </div>
        </div>

        <div class="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-sm text-muted-foreground">{{ text('총 {count}개 문제집', '{count} workbooks', { count: pagination.total }) }}</div>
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

      <div v-if="workbooksLoading" class="ui-empty">{{ text('문제집을 불러오는 중입니다.', 'Loading workbooks...') }}</div>

      <div v-else-if="workbooks.length === 0" class="ui-empty">{{ text('조건에 맞는 문제집이 없습니다.', 'No workbooks match your filters.') }}</div>

      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="workbook in workbooks"
          :key="workbook.id"
          class="ui-card h-full transition-colors hover:border-foreground/20"
        >
          <div class="ui-card-header">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <NuxtLink :to="`/workbooks/${workbook.id}`" class="ui-card-title line-clamp-2 break-keep text-lg leading-snug hover:underline [overflow-wrap:anywhere] sm:line-clamp-1">
                  {{ workbook.title }}
                </NuxtLink>
                <div class="ui-card-description mt-2 line-clamp-2">
                  {{ workbook.description || text('설명이 없습니다.', 'No description.') }}
                </div>
              </div>
              <span
                v-if="scope === 'mine' && workbook.visibility !== 'PUBLIC'"
                class="ui-badge ui-badge-secondary"
              >
                {{ workbook.visibility === 'PRIVATE' ? text('비공개', 'Private') : text('그룹 공개', 'Group') }}
              </span>
            </div>
          </div>

          <div class="ui-card-content">
            <div class="mb-4 flex flex-wrap gap-3 text-sm text-muted-foreground">
              <div class="flex items-center gap-1">
                <BookOpen class="h-4 w-4" />
                {{ text('{count}문제', '{count} problems', { count: workbook.problemCount }) }}
              </div>
              <div class="flex items-center gap-1">
                <User class="h-4 w-4" />
                {{ workbook.owner.displayName }}
              </div>
              <div class="flex items-center gap-1">
                <Clock3 class="h-4 w-4" />
                {{ formatDate(workbook.updatedAt) }}
              </div>
            </div>

            <div v-if="user" class="mb-4">
              <div class="mb-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>{{ text('진행률', 'Progress') }}</span>
                <span>
                  {{ text('{solved} / {total}', '{solved} / {total}', { solved: getWorkbookSolvedCount(workbook), total: getWorkbookProblemCount(workbook) }) }}
                </span>
              </div>
              <div class="h-1.5 overflow-hidden bg-muted">
                <div
                  class="h-full bg-green-500 transition-all"
                  :style="{ width: `${getWorkbookProgressPercentage(workbook)}%` }"
                />
              </div>
            </div>

            <div class="flex items-center justify-between gap-3">
              <NuxtLink :to="`/workbooks/${workbook.id}`" class="text-sm text-muted-foreground hover:text-foreground">
                {{ text('문제집 보기', 'View workbook') }}
              </NuxtLink>

              <button
                type="button"
                class="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
                :disabled="!!likeSaving[workbook.id]"
                @click="toggleLike(workbook)"
              >
                <Heart
                  class="h-4 w-4"
                  :class="workbook.likedByMe ? 'fill-rose-500 text-rose-500' : ''"
                />
                <span>{{ workbook.likeCount }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <PaginationControls
        v-model:page="page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowUp, Search, X } from 'lucide-vue-next'

definePageMeta({
  title: '문제집 수정',
  validate: (route) => /^[1-9][0-9]*$/.test(String(route.params.id ?? '')),
})

const route = useRoute()
const { user, fetchMe } = useSession()
const { getTierClass, hasProblemTier } = useUi()
const { getProblemDisplayNumber } = useProblemNavigation()

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

async function fetchWorkbookForEdit(id: string) {
  const initial = await useApi<any>(`/workbooks/${id}?page=1&pageSize=100`)
  const total = Number(initial.pagination?.total ?? initial.workbook?.problemCount ?? 0)
  const totalPages = Math.max(1, Math.ceil(total / 100))

  if (totalPages === 1) {
    return initial
  }

  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) =>
      useApi<any>(`/workbooks/${id}?page=${index + 2}&pageSize=100`),
    ),
  )

  return {
    ...initial,
    workbook: {
      ...initial.workbook,
      problems: [
        ...(initial.workbook?.problems ?? []),
        ...rest.flatMap((entry) => entry.workbook?.problems ?? []),
      ],
    },
  }
}

const [{ data: workbookData }, { data: problemsData }] = await Promise.all([
  useAsyncData(
    () => `edit-workbook-${String(route.params.id)}`,
    () => fetchWorkbookForEdit(String(route.params.id)),
  ),
  useAsyncData(
    () => `edit-workbook-problems-${String(route.params.id)}`,
    () => useApi<any>('/problems?page=1&pageSize=20'),
  ),
])

const workbook = computed(() => workbookData.value?.workbook)
const canManage = computed(() => {
  if (!user.value || !workbook.value) return false
  return (
    user.value.id === workbook.value.owner.id ||
    user.value.role === 'ADMIN' ||
    user.value.role === 'MODERATOR'
  )
})

const form = reactive({
  title: '',
  description: '',
  visibility: 'PUBLIC',
  selectedProblems: [] as Array<{ number: number; track?: string | null; trackNumber?: number | null; visibility?: string | null; title: string; problemTier: string | null }>,
})

watchEffect(() => {
  if (!workbook.value) return
  form.title = workbook.value.title
  form.description = workbook.value.description || ''
  form.visibility = workbook.value.visibility
  form.selectedProblems = workbook.value.problems.map((item: any) => ({
    number: item.problem.number,
    track: item.problem.track,
    trackNumber: item.problem.trackNumber,
    visibility: item.problem.visibility,
    title: item.problem.title,
    problemTier: item.problem.problemTier,
  }))
})

watchEffect(async () => {
  if (workbook.value && !canManage.value) {
    await navigateTo(`/workbooks/${route.params.id}`)
  }
})

const search = ref('')
const page = ref(1)
const pageSize = 20
const isSaving = ref(false)

watch(search, () => {
  page.value = 1
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (search.value.trim()) {
    params.set('search', search.value.trim())
  }

  return params.toString()
})

const { data: searchData } = await useAsyncData(
  () => `edit-workbook-search-${String(route.params.id)}-${queryString.value}`,
  () => useApi<any>(`/problems?${queryString.value}`),
  { watch: [queryString] },
)

const searchResults = computed(() => searchData.value?.items ?? problemsData.value?.items ?? [])
const pagination = computed(() => searchData.value?.pagination ?? problemsData.value?.pagination ?? { page: 1, pageSize, total: 0 })

function hasProblem(problemNumber: number) {
  return form.selectedProblems.some((item) => item.number === problemNumber)
}

function addProblem(problem: any) {
  if (hasProblem(problem.number)) {
    return
  }

  form.selectedProblems = [
    ...form.selectedProblems,
    {
      number: problem.number,
      track: problem.track,
      trackNumber: problem.trackNumber,
      visibility: problem.visibility,
      title: problem.title,
      problemTier: problem.problemTier,
    },
  ]
}

function removeProblem(problemNumber: number) {
  form.selectedProblems = form.selectedProblems.filter((item) => item.number !== problemNumber)
}

function moveProblem(problemNumber: number, delta: number) {
  const currentIndex = form.selectedProblems.findIndex((item) => item.number === problemNumber)
  const nextIndex = currentIndex + delta

  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= form.selectedProblems.length) {
    return
  }

  const nextProblems = [...form.selectedProblems]
  const [problem] = nextProblems.splice(currentIndex, 1)
  nextProblems.splice(nextIndex, 0, problem)
  form.selectedProblems = nextProblems
}

async function handleSubmit() {
  if (!form.title.trim() || form.selectedProblems.length === 0) return

  isSaving.value = true

  try {
    await useApi(`/workbooks/${route.params.id}`, {
      method: 'PATCH',
      body: {
        title: form.title,
        description: form.description,
        visibility: form.visibility,
        problems: form.selectedProblems.map((problem, index) => ({
          problemNumber: problem.number,
          order: index + 1,
        })),
      },
    })
    await navigateTo(`/workbooks/${route.params.id}`)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="workbook && canManage" class="mx-auto max-w-4xl px-4 py-8">
      <NuxtLink
        :to="`/workbooks/${route.params.id}`"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        문제집으로 돌아가기
      </NuxtLink>

      <h1 class="mb-6 text-2xl font-bold">문제집 수정</h1>

      <form class="space-y-6" @submit.prevent="handleSubmit">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">문제집 정보</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">제목</label>
              <input
                id="title"
                v-model="form.title"
                class="ui-input"
                placeholder="제목을 입력하세요"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">설명</label>
              <textarea
                id="description"
                v-model="form.description"
                class="ui-textarea min-h-[80px]"
                placeholder="문제집 설명을 입력하세요"
              />
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div class="text-sm font-medium">공개</div>
                <p class="text-sm text-muted-foreground">공개로 두면 누구나 이 문제집을 볼 수 있습니다.</p>
              </div>
              <button
                type="button"
                :class="['ui-switch', form.visibility === 'PUBLIC' ? 'ui-switch-on' : 'ui-switch-off']"
                role="switch"
                :aria-checked="form.visibility === 'PUBLIC'"
                @click="form.visibility = form.visibility === 'PUBLIC' ? 'PRIVATE' : 'PUBLIC'"
              >
                <span
                  :class="[
                    'ui-switch-thumb',
                    form.visibility === 'PUBLIC' ? 'translate-x-5' : 'translate-x-0',
                  ]"
                />
              </button>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">선택한 문제</div>
            <div class="ui-card-description">{{ form.selectedProblems.length }}문제 선택됨</div>
          </div>
          <div class="ui-card-content">
            <div v-if="form.selectedProblems.length === 0" class="text-sm text-muted-foreground">
              아직 선택한 문제가 없습니다.
            </div>
            <div v-else class="flex flex-col gap-2">
              <div
                v-for="(problem, index) in form.selectedProblems"
                :key="problem.number"
                class="flex items-center justify-between gap-3 border border-border p-3"
              >
                <div class="flex min-w-0 items-center gap-3">
                  <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-sm font-semibold">
                    {{ index + 1 }}
                  </div>
                  <div class="min-w-0">
                    <div class="flex min-w-0 flex-wrap items-center gap-2 font-medium">
                      <span class="break-keep [overflow-wrap:anywhere]">#{{ getProblemDisplayNumber(problem) }} {{ problem.title }}</span>
                      <ProblemTierBadge :tier="problem.problemTier" />
                      <ProblemVisibilityBadge :visibility="problem.visibility" />
                    </div>
                  </div>
                </div>
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    class="ui-button ui-button-outline ui-button-size-sm"
                    :disabled="index === 0"
                    @click="moveProblem(problem.number, -1)"
                  >
                    <ArrowUp class="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    class="ui-button ui-button-outline ui-button-size-sm"
                    :disabled="index === form.selectedProblems.length - 1"
                    @click="moveProblem(problem.number, 1)"
                  >
                    <ArrowDown class="h-4 w-4" />
                  </button>
                  <button type="button" class="ui-button ui-button-ghost ui-button-size-sm" @click="removeProblem(problem.number)">
                    <X class="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">문제 추가</div>
          </div>
          <div class="ui-card-content">
            <div class="relative mb-4">
              <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input v-model="search" type="search" placeholder="문제 검색" class="ui-input pl-10" />
            </div>

            <div class="overflow-x-auto border border-border">
              <table class="w-full caption-bottom text-sm">
                <thead>
                  <tr class="border-b">
                    <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">번호</th>
                    <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">제목</th>
                    <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">추가</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="searchResults.length === 0">
                    <td colspan="3" class="py-8 text-center text-muted-foreground">표시할 문제가 없습니다.</td>
                  </tr>
                  <tr v-for="problem in searchResults" :key="problem.number" class="border-b">
                    <td class="p-4 align-middle font-mono text-sm">#{{ getProblemDisplayNumber(problem) }}</td>
                    <td class="p-4 align-middle">
                      <div class="flex min-w-0 flex-wrap items-center gap-2">
                        <span class="break-keep [overflow-wrap:anywhere]">{{ problem.title }}</span>
                        <ProblemTierBadge :tier="problem.problemTier" />
                        <ProblemVisibilityBadge :visibility="problem.visibility" />
                      </div>
                    </td>
                    <td class="p-4 text-right align-middle">
                      <button
                        type="button"
                        class="ui-button ui-button-outline ui-button-size-sm"
                        @click="hasProblem(problem.number) ? removeProblem(problem.number) : addProblem(problem)"
                      >
                        {{ hasProblem(problem.number) ? '추가됨' : '추가' }}
                      </button>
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
          </div>
        </div>

        <div class="flex flex-col gap-3 sm:flex-row sm:gap-4">
          <button
            type="submit"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="isSaving || !form.title.trim() || form.selectedProblems.length === 0"
          >
            {{ isSaving ? '저장 중...' : '변경 저장' }}
          </button>
          <NuxtLink
            :to="`/workbooks/${route.params.id}`"
            class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
          >
            취소
          </NuxtLink>
        </div>
      </form>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">문제집을 수정할 수 없습니다.</div>
    </main>
  </div>
</template>

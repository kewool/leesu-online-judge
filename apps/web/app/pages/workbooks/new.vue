<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowUp, Search, X } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '문제집 만들기', en: 'Create Workbook' } })

const { user, fetchMe } = useSession()
const { text } = useLocale()
const { getTierClass, hasProblemTier } = useUi()
const { getProblemDisplayNumber } = useProblemNavigation()

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

const form = reactive({
  title: '',
  description: '',
  visibility: 'PUBLIC',
  selectedProblems: [] as Array<{ number: number; track?: string | null; trackNumber?: number | null; visibility?: string | null; title: string; problemTier: string | null }>,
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

const { data: problemsData } = await useAsyncData(
  () => `workbook-new-problems-${queryString.value}`,
  () => useApi<any>(`/problems?${queryString.value}`),
  { watch: [queryString] },
)

const searchResults = computed(() => problemsData.value?.items ?? [])
const pagination = computed(() => problemsData.value?.pagination ?? { page: 1, pageSize, total: 0 })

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
    const response = await useApi<any>('/workbooks', {
      method: 'POST',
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

    await navigateTo(`/workbooks/${response.workbook.id}`)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-4xl px-4 py-8">
      <NuxtLink
        to="/workbooks"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        {{ text('문제집 목록으로', 'Back to workbooks') }}
      </NuxtLink>

      <h1 class="mb-6 text-2xl font-bold">{{ text('문제집 만들기', 'Create workbook') }}</h1>

      <form class="space-y-6" @submit.prevent="handleSubmit">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('문제집 정보', 'Workbook details') }}</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
              <input
                id="title"
                v-model="form.title"
                class="ui-input"
                :placeholder="text('제목을 입력하세요', 'Enter a title')"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
              <textarea
                id="description"
                v-model="form.description"
                class="ui-textarea min-h-[80px]"
                :placeholder="text('문제집 설명을 입력하세요', 'Enter a workbook description')"
              />
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div class="text-sm font-medium">{{ text('공개', 'Public') }}</div>
                <p class="text-sm text-muted-foreground">{{ text('공개로 두면 누구나 이 문제집을 볼 수 있습니다.', 'When enabled, everyone can view this workbook.') }}</p>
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
            <div class="ui-card-title">{{ text('선택한 문제', 'Selected problems') }}</div>
            <div class="ui-card-description">{{ text('{count}문제 선택됨', '{count} problems selected', { count: form.selectedProblems.length }) }}</div>
          </div>
          <div class="ui-card-content">
            <div v-if="form.selectedProblems.length === 0" class="text-sm text-muted-foreground">
              {{ text('아직 선택한 문제가 없습니다.', 'No problems selected yet.') }}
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
            <div class="ui-card-title">{{ text('문제 추가', 'Add problems') }}</div>
          </div>
          <div class="ui-card-content">
            <div class="relative mb-4">
              <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input v-model="search" type="search" :placeholder="text('문제 검색', 'Search problems')" class="ui-input pl-10" />
            </div>

            <div class="overflow-x-auto border border-border">
              <table class="w-full caption-bottom text-sm">
                <thead>
                  <tr class="border-b">
                    <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('번호', 'No.') }}</th>
                    <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('제목', 'Title') }}</th>
                    <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('추가', 'Add') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="searchResults.length === 0">
                    <td colspan="3" class="py-8 text-center text-muted-foreground">{{ text('표시할 문제가 없습니다.', 'No problems to display.') }}</td>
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
                        {{ hasProblem(problem.number) ? text('추가됨', 'Added') : text('추가', 'Add') }}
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
            {{ isSaving ? text('생성 중...', 'Creating...') : text('문제집 만들기', 'Create workbook') }}
          </button>
          <NuxtLink to="/workbooks" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
            {{ text('취소', 'Cancel') }}
          </NuxtLink>
        </div>
      </form>
    </main>
  </div>
</template>

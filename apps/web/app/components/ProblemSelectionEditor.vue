<script setup lang="ts">
import { ArrowDown, ArrowUp, Search, X } from 'lucide-vue-next'

type SelectedProblem = {
  number: number
  track?: string | null
  trackNumber?: number | null
  visibility?: string | null
  title: string
  problemTier?: string | null
  required?: boolean
  score?: number | null
}

const props = withDefaults(defineProps<{
  showRequired?: boolean
  showScore?: boolean
}>(), {
  showRequired: false,
  showScore: false,
})

const selectedProblems = defineModel<SelectedProblem[]>('selectedProblems', { required: true })
const { text } = useLocale()
const { getProblemDisplayNumber } = useProblemNavigation()

const search = ref('')
const page = ref(1)
const pageSize = 20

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
  () => `problem-selection-${queryString.value}`,
  () => useApi<any>(`/problems?${queryString.value}`),
  { watch: [queryString] },
)

const searchResults = computed(() => problemsData.value?.items ?? [])
const pagination = computed(() => problemsData.value?.pagination ?? { page: 1, pageSize, total: 0 })

function hasProblem(problemNumber: number) {
  return selectedProblems.value.some((item) => item.number === problemNumber)
}

function addProblem(problem: any) {
  if (hasProblem(problem.number)) return

  selectedProblems.value = [
    ...selectedProblems.value,
    {
      number: problem.number,
      track: problem.track,
      trackNumber: problem.trackNumber,
      visibility: problem.visibility,
      title: problem.title,
      problemTier: problem.problemTier,
      required: true,
      score: props.showScore ? 1 : null,
    },
  ]
}

function removeProblem(problemNumber: number) {
  selectedProblems.value = selectedProblems.value.filter((item) => item.number !== problemNumber)
}

function moveProblem(problemNumber: number, delta: number) {
  const currentIndex = selectedProblems.value.findIndex((item) => item.number === problemNumber)
  const nextIndex = currentIndex + delta

  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= selectedProblems.value.length) {
    return
  }

  const nextProblems = [...selectedProblems.value]
  const [problem] = nextProblems.splice(currentIndex, 1)
  nextProblems.splice(nextIndex, 0, problem)
  selectedProblems.value = nextProblems
}

function updateProblem(problemNumber: number, patch: Partial<SelectedProblem>) {
  selectedProblems.value = selectedProblems.value.map((item) => (
    item.number === problemNumber ? { ...item, ...patch } : item
  ))
}
</script>

<template>
  <div class="space-y-6">
    <div class="ui-card">
      <div class="ui-card-header">
        <div class="ui-card-title">{{ text('선택한 문제', 'Selected problems') }}</div>
        <div class="ui-card-description">
          {{ text('{count}문제 선택됨', '{count} problems selected', { count: selectedProblems.length }) }}
        </div>
      </div>
      <div class="ui-card-content">
        <div v-if="selectedProblems.length === 0" class="text-sm text-muted-foreground">
          {{ text('아직 선택한 문제가 없습니다.', 'No problems selected yet.') }}
        </div>
        <div v-else class="flex flex-col gap-2">
          <div
            v-for="(problem, index) in selectedProblems"
            :key="problem.number"
            class="grid gap-3 border border-border p-3 lg:grid-cols-[minmax(0,1fr)_auto]"
          >
            <div class="flex min-w-0 items-center gap-3">
              <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-sm font-semibold">
                {{ index + 1 }}
              </div>
              <div class="flex min-w-0 flex-wrap items-center gap-2 font-medium">
                <span class="break-keep [overflow-wrap:anywhere]">#{{ getProblemDisplayNumber(problem) }} {{ problem.title }}</span>
                <ProblemTierBadge :tier="problem.problemTier" />
                <ProblemVisibilityBadge :visibility="problem.visibility" />
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2 lg:justify-end">
              <label v-if="showRequired" class="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  :checked="problem.required !== false"
                  @change="updateProblem(problem.number, { required: ($event.target as HTMLInputElement).checked })"
                />
                {{ text('필수', 'Required') }}
              </label>
              <label v-if="showScore" class="inline-flex items-center gap-2 text-sm">
                <span class="text-muted-foreground">{{ text('점수', 'Score') }}</span>
                <input
                  class="ui-input h-9 w-20"
                  type="number"
                  min="0"
                  :value="problem.score ?? (problem.required === false ? 0 : 1)"
                  @input="updateProblem(problem.number, { score: Number(($event.target as HTMLInputElement).value) })"
                />
              </label>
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
                :disabled="index === selectedProblems.length - 1"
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
  </div>
</template>

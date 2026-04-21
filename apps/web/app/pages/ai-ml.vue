<script setup lang="ts">
definePageMeta({ titleText: { ko: 'AI/ML', en: 'AI/ML' } })

const { user } = useSession()
const { text } = useLocale()

const page = ref(1)
const pageSize = 20

const problemsQuery = computed(() => {
  const params = new URLSearchParams({
    track: 'AI_ML',
    page: String(page.value),
    pageSize: String(pageSize),
    sort: 'number_asc',
  })

  return params.toString()
})

const { data: problemsData, pending: problemsPending } = useLazyAsyncData(
  () => `ai-ml-problems-${problemsQuery.value}`,
  () => useApi<any>(`/problems?${problemsQuery.value}`),
  {
    watch: [problemsQuery],
  },
)

const problems = computed(() => problemsData.value?.items ?? [])
const pagination = computed(() => problemsData.value?.pagination ?? { page: 1, pageSize, total: 0 })
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const problemsLoading = computed(() => problemsPending.value && !problemsData.value)

function getProblemDisplayNumber(problem: { trackNumber?: number | null; number: number }) {
  return problem.trackNumber ?? problem.number
}

function getAcceptRate(problem: { acceptedCount: number; submissionCount: number }) {
  return problem.submissionCount > 0
    ? `${((problem.acceptedCount / problem.submissionCount) * 100).toFixed(1)}%`
    : '0.0%'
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
                '신경망, 수치 계산, 모델 구성 요소를 직접 구현하는 문제를 풉니다.',
                'Solve neural network, numerical computing, and model component implementation problems.',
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

      <div v-if="problemsLoading" class="border border-border py-12 text-center text-muted-foreground">
        {{ text('문제를 불러오는 중입니다.', 'Loading problems...') }}
      </div>

      <template v-else>
        <div class="space-y-3 md:hidden">
          <div v-if="problems.length === 0" class="border border-border py-8 text-center text-muted-foreground">
            {{ text('등록된 AI/ML 문제가 없습니다.', 'No AI/ML problems yet.') }}
          </div>

          <NuxtLink
            v-for="problem in problems"
            :key="problem.id"
            :to="`/problems/${problem.number}`"
            class="block border border-border p-4 transition-colors hover:bg-muted/50"
          >
            <div class="mb-3 flex items-start justify-between gap-3">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <span class="font-mono text-sm text-muted-foreground">
                  AI/ML #{{ getProblemDisplayNumber(problem) }}
                </span>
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
                <th class="h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground">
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
                  {{ text('등록된 AI/ML 문제가 없습니다.', 'No AI/ML problems yet.') }}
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
                  AI/ML #{{ getProblemDisplayNumber(problem) }}
                </td>
                <td class="p-4 align-middle">
                  <div class="flex min-w-0 flex-wrap items-center gap-2">
                    <NuxtLink
                      :to="`/problems/${problem.number}`"
                      class="break-keep font-medium hover:underline [overflow-wrap:anywhere]"
                    >
                      {{ problem.title }}
                    </NuxtLink>
                    <ProblemTierBadge :tier="problem.problemTier" />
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

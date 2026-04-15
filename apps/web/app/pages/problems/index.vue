<script setup lang="ts">
definePageMeta({ title: '문제' })

const { user, fetchMe } = useSession()
const { getTierClass } = useUi()
await fetchMe()

const [{ data: problemsData }, { data: mySubmissionsData }] = await Promise.all([
  useAsyncData('problems-page', () => useApi<any>('/problems?pageSize=100')),
  user.value
    ? useAsyncData('problems-page-mine', () => useApi<any>('/submissions?mine=true&pageSize=100'))
    : Promise.resolve({ data: ref(null) }),
])

const search = ref('')
const page = ref(1)
const itemsPerPage = 20

const problems = computed(() => problemsData.value?.items ?? [])

const solvedSet = computed(() => {
  const items = mySubmissionsData?.value?.items ?? []
  return new Set(
    items
      .filter((submission: any) => submission.verdict === 'ACCEPTED')
      .map((submission: any) => submission.problem.number),
  )
})

const filteredProblems = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return problems.value

  return problems.value.filter((problem: any) => {
    return problem.title.toLowerCase().includes(keyword) || String(problem.number).includes(keyword)
  })
})

const total = computed(() => filteredProblems.value.length)
const paginatedProblems = computed(() => {
  const start = (page.value - 1) * itemsPerPage
  return filteredProblems.value.slice(start, start + itemsPerPage)
})

watch(search, () => {
  page.value = 1
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="mb-2 text-3xl font-bold">문제</h1>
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

      <div class="mb-6 flex flex-col gap-4 sm:flex-row">
        <div class="flex-1">
          <input
            v-model="search"
            type="search"
            placeholder="문제 제목이나 번호로 검색"
            class="ui-input"
          />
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
            <tr v-for="problem in paginatedProblems" :key="problem.id" class="border-b transition-colors hover:bg-muted/50">
              <td v-if="user" class="p-4 align-middle">
                <span
                  v-if="solvedSet.has(problem.number)"
                  class="ui-badge ui-badge-outline border-green-500/20 bg-green-500/10 text-green-600"
                >
                  해결
                </span>
              </td>
              <td class="p-4 align-middle font-mono text-sm">{{ problem.number }}</td>
              <td class="p-4 align-middle">
                <div class="flex items-center justify-between gap-3">
                  <NuxtLink :to="`/problems/${problem.number}`" class="min-w-0 flex-1 font-medium hover:underline">
                    {{ problem.title }}
                  </NuxtLink>
                  <span :class="['ui-badge ui-badge-outline', getTierClass(problem.problemTier)]">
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

      <PaginationControls v-model:page="page" :page-size="itemsPerPage" :total="total" />
    </main>
  </div>
</template>

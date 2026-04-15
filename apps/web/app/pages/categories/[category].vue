<script setup lang="ts">
definePageMeta({ title: '카테고리 상세' })

const route = useRoute()
const { user, fetchMe } = useSession()
const { getTierClass } = useUi()

await fetchMe()

const category = computed(() => String(route.params.category))

const [{ data: problemsData }, { data: mineData }] = await Promise.all([
  useAsyncData(
    () => `category-${category.value}`,
    () => useApi<any>(`/problems?pageSize=100&tag=${category.value}`),
    { watch: [category] },
  ),
  user.value
    ? useAsyncData('category-mine-submissions', () => useApi<any>('/submissions?mine=true&pageSize=100'))
    : Promise.resolve({ data: ref(null) }),
])

const solvedSet = computed(() => {
  const items = mineData?.value?.items ?? []
  return new Set(
    items
      .filter((submission: any) => submission.verdict === 'ACCEPTED')
      .map((submission: any) => submission.problem.number),
  )
})

const problems = computed(() => problemsData.value?.items ?? [])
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
        <p class="text-muted-foreground">이 카테고리에는 {{ problems.length }}개의 문제가 있습니다.</p>
      </div>

      <div v-if="problems.length === 0" class="ui-empty">해당 카테고리의 문제가 없습니다.</div>

      <div v-else class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 w-12 px-4 text-left align-middle font-medium text-muted-foreground">상태</th>
              <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">번호</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">제목</th>
              <th class="h-12 w-24 px-4 text-left align-middle font-medium text-muted-foreground">난이도</th>
              <th class="hidden h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">정답률</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="problem in problems" :key="problem.id" class="border-b transition-colors hover:bg-muted/50">
              <td class="p-4 align-middle">
                <span
                  v-if="solvedSet.has(problem.number)"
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
                <div class="mt-1 flex flex-wrap gap-1">
                  <span
                    v-for="tag in problem.tags"
                    :key="tag.slug"
                    :class="[
                      'ui-badge text-xs font-normal',
                      tag.slug === category ? 'ui-badge-default' : 'ui-badge-secondary',
                    ]"
                  >
                    {{ tag.name }}
                  </span>
                </div>
              </td>
              <td class="p-4 align-middle">
                <span :class="['ui-badge ui-badge-outline', getTierClass(problem.problemTier)]">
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
    </main>
  </div>
</template>

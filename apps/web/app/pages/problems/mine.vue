<script setup lang="ts">
definePageMeta({ title: '내 문제' })

const { user, fetchMe } = useSession()
const { getJudgeDataStatusLabel, getProblemVisibilityLabel, getProblemVerificationLabel, getTierClass, hasProblemTier } = useUi()
await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const page = ref(1)
const pageSize = 12

const queryString = computed(() => {
  const params = new URLSearchParams({
    mine: 'true',
    page: String(page.value),
    pageSize: String(pageSize),
  })

  return params.toString()
})

const { data, refresh } = await useAsyncData(
  () => `my-problems-page-${queryString.value}`,
  () => useApi<any>(`/problems?${queryString.value}`),
  { watch: [queryString] },
)

const problems = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 class="text-3xl font-bold">내 문제</h1>
        </div>
        <div class="flex gap-2">
          <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="refresh()">
            새로고침
          </button>
          <NuxtLink to="/problems/new" class="ui-button ui-button-default ui-button-size-default">
            문제 만들기
          </NuxtLink>
        </div>
      </div>

      <div v-if="problems.length === 0" class="ui-empty">
        아직 만든 문제가 없습니다.
      </div>

      <div v-else class="grid gap-4">
        <div v-for="problem in problems" :key="problem.id" class="ui-card">
          <div class="ui-card-content flex flex-col gap-4 py-6 md:flex-row md:items-start md:justify-between">
            <div>
              <div class="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span class="font-mono">#{{ problem.number }}</span>
                <span class="ui-badge ui-badge-secondary">{{ getProblemVisibilityLabel(problem.visibility) }}</span>
                <span class="ui-badge ui-badge-secondary">{{ getJudgeDataStatusLabel(problem.judgeDataStatus) }}</span>
                <span class="ui-badge ui-badge-secondary">{{ getProblemVerificationLabel(problem.verificationStatus) }}</span>
              </div>
              <div class="flex items-start justify-between gap-3">
                <h2 class="text-xl font-semibold">{{ problem.title }}</h2>
                <span
                  v-if="hasProblemTier(problem.problemTier)"
                  :class="['ui-badge ui-badge-outline shrink-0', getTierClass(problem.problemTier)]"
                >
                  {{ problem.problemTier }}
                </span>
              </div>
              <p v-if="problem.summary" class="mt-2 text-sm text-muted-foreground">{{ problem.summary }}</p>
              <div class="mt-3 flex flex-wrap gap-2 text-sm text-muted-foreground">
                <span>제출 {{ problem.submissionCount }}</span>
                <span>정답 {{ problem.acceptedCount }}</span>
              </div>
            </div>
            <div class="flex shrink-0 flex-wrap gap-2">
              <NuxtLink :to="`/problems/${problem.number}`" class="ui-button ui-button-outline ui-button-size-sm">
                보기
              </NuxtLink>
              <NuxtLink :to="`/problems/${problem.number}/edit`" class="ui-button ui-button-outline ui-button-size-sm">
                수정
              </NuxtLink>
              <NuxtLink :to="`/problems/${problem.number}/judge-data`" class="ui-button ui-button-default ui-button-size-sm">
                채점 데이터
              </NuxtLink>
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

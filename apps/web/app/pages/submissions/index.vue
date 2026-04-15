<script setup lang="ts">
definePageMeta({ title: '제출 현황' })

const { getLanguageLabel, getVerdictClass, getVerdictLabel, formatDateTime } = useUi()

const { data, refresh } = await useAsyncData('submissions-page', () =>
  useApi<any>('/submissions?pageSize=100'),
)

const search = ref('')
const statusFilter = ref('all')
const languageFilter = ref('all')
const page = ref(1)
const itemsPerPage = 20

const submissions = computed(() => data.value?.items ?? [])
const filteredSubmissions = computed(() => {
  const keyword = search.value.trim().toLowerCase()

  return submissions.value.filter((submission: any) => {
    const matchesSearch =
      !keyword ||
      submission.problem.title.toLowerCase().includes(keyword) ||
      submission.user.displayName.toLowerCase().includes(keyword) ||
      submission.user.handle.toLowerCase().includes(keyword)

    const matchesStatus = statusFilter.value === 'all' || submission.verdict === statusFilter.value
    const matchesLanguage = languageFilter.value === 'all' || submission.languageKey === languageFilter.value
    return matchesSearch && matchesStatus && matchesLanguage
  })
})

const total = computed(() => filteredSubmissions.value.length)
const paginatedSubmissions = computed(() => {
  const start = (page.value - 1) * itemsPerPage
  return filteredSubmissions.value.slice(start, start + itemsPerPage)
})

watch([search, statusFilter, languageFilter], () => {
  page.value = 1
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="page-header-responsive">
        <div>
          <h1 class="mb-2 text-3xl font-bold">제출 현황</h1>
          <p class="text-muted-foreground">전체 제출 기록을 확인할 수 있습니다.</p>
        </div>
        <button
          type="button"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
          @click="refresh"
        >
          새로고침
        </button>
      </div>

      <div class="mb-6 flex flex-col gap-4 sm:flex-row">
        <div class="flex-1">
          <input
            v-model="search"
            type="search"
            placeholder="문제 또는 사용자 검색..."
            class="ui-input"
          />
        </div>
        <select v-model="statusFilter" class="ui-select w-full sm:w-44">
          <option value="all">전체 상태</option>
          <option value="ACCEPTED">정답</option>
          <option value="WRONG_ANSWER">오답</option>
          <option value="TIME_LIMIT_EXCEEDED">시간 초과</option>
          <option value="RUNTIME_ERROR">런타임 에러</option>
        </select>
        <select v-model="languageFilter" class="ui-select w-full sm:w-36">
          <option value="all">전체 언어</option>
          <option value="python3">Python 3</option>
          <option value="cpp17">C++17</option>
          <option value="java17">Java 17</option>
        </select>
      </div>

      <div class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="hidden h-12 w-44 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">제출 시각</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">문제</th>
              <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">사용자</th>
              <th class="h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground">언어</th>
              <th class="h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground">결과</th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">실행 시간</th>
              <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell">메모리</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="paginatedSubmissions.length === 0">
              <td colspan="7" class="py-8 text-center text-muted-foreground">제출 기록이 없습니다.</td>
            </tr>
            <tr
              v-for="submission in paginatedSubmissions"
              :key="submission.id"
              class="border-b transition-colors hover:bg-muted/50"
            >
              <td class="hidden p-4 align-middle md:table-cell">
                <span class="font-mono text-xs text-foreground">{{ formatDateTime(submission.submittedAt) }}</span>
              </td>
              <td class="p-4 align-middle">
                <NuxtLink :to="`/problems/${submission.problem.number}`" class="font-medium hover:underline">
                  {{ submission.problem.title }}
                </NuxtLink>
              </td>
              <td class="p-4 align-middle">
                <NuxtLink :to="`/profile/${submission.user.handle}`" class="text-muted-foreground hover:underline">
                  {{ submission.user.displayName }}
                </NuxtLink>
              </td>
              <td class="p-4 align-middle">
                <span class="ui-badge ui-badge-secondary font-mono text-xs">
                  {{ getLanguageLabel(submission.languageKey) }}
                </span>
              </td>
              <td class="p-4 align-middle">
                <span
                  :class="[
                    'ui-badge ui-badge-outline',
                    getVerdictClass(submission.status, submission.verdict),
                  ]"
                >
                  {{ getVerdictLabel(submission.status, submission.verdict) }}
                </span>
              </td>
              <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground md:table-cell">
                {{ submission.runtimeMs ? `${submission.runtimeMs}ms` : '-' }}
              </td>
              <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                {{ submission.memoryKb ? `${Math.round(submission.memoryKb / 1024)}MB` : '-' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationControls v-model:page="page" :page-size="itemsPerPage" :total="total" />
    </main>
  </div>
</template>

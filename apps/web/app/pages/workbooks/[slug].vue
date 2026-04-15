<script setup lang="ts">
import { ArrowLeft, Check, Edit, Heart, Trash2, User, Calendar } from 'lucide-vue-next'

definePageMeta({ title: '문제집 상세' })

const route = useRoute()
const { user, fetchMe } = useSession()
const { formatDate, getTierClass } = useUi()

await fetchMe()

const [{ data: workbookData }, { data: mineData }] = await Promise.all([
  useAsyncData(
    () => `workbook-${String(route.params.slug)}`,
    () => useApi<any>(`/workbooks/${route.params.slug}`),
  ),
  user.value
    ? useAsyncData('workbook-mine-submissions', () => useApi<any>('/submissions?mine=true&pageSize=100'))
    : Promise.resolve({ data: ref(null) }),
])

const workbook = computed(() => workbookData.value?.workbook)
const isOwner = computed(() => !!user.value && user.value.id === workbook.value?.owner?.id)
const solvedSet = computed(() => {
  const items = mineData?.value?.items ?? []
  return new Set(
    items
      .filter((submission: any) => submission.verdict === 'ACCEPTED')
      .map((submission: any) => submission.problem.number),
  )
})

const workbookProblems = computed(() => workbook.value?.problems ?? [])
const solvedCount = computed(() =>
  workbookProblems.value.filter((item: any) => solvedSet.value.has(item.problem.number)).length,
)
const progressPercentage = computed(() => {
  if (workbookProblems.value.length === 0) return 0
  return (solvedCount.value / workbookProblems.value.length) * 100
})
const isDeleting = ref(false)

async function deleteWorkbook() {
  if (!import.meta.client || !window.confirm('이 문제집을 삭제하시겠습니까?')) {
    return
  }

  isDeleting.value = true
  try {
    await useApi(`/workbooks/${route.params.slug}`, { method: 'DELETE' })
    await navigateTo('/workbooks')
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="workbook" class="page-container">
      <NuxtLink
        to="/workbooks"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        문제집 목록으로
      </NuxtLink>

      <div class="mb-8">
        <div class="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 class="mb-2 text-2xl font-bold">{{ workbook.title }}</h1>
            <p class="text-muted-foreground">{{ workbook.description || '설명이 아직 등록되지 않았습니다.' }}</p>
          </div>

          <div v-if="isOwner" class="flex w-full flex-wrap gap-2 sm:w-auto">
            <NuxtLink :to="`/workbooks/${workbook.slug}/edit`" class="ui-button ui-button-outline ui-button-size-sm">
              <Edit class="h-4 w-4" />
              수정
            </NuxtLink>
            <button
              type="button"
              class="ui-button ui-button-destructive ui-button-size-sm"
              :disabled="isDeleting"
              @click="deleteWorkbook"
            >
              <Trash2 class="h-4 w-4" />
              {{ isDeleting ? '삭제 중...' : '삭제' }}
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-4 text-sm text-muted-foreground">
          <div class="flex items-center gap-1">
            <User class="h-4 w-4" />
            <NuxtLink :to="`/profile/${workbook.owner.handle}`" class="hover:underline">
              {{ workbook.owner.displayName }}
            </NuxtLink>
          </div>
          <div class="flex items-center gap-1">
            <Calendar class="h-4 w-4" />
            {{ formatDate(workbook.updatedAt) }}
          </div>
          <div class="flex items-center gap-1">
            <Heart class="h-4 w-4" />
            {{ workbook.likeCount }} 좋아요
          </div>
        </div>
      </div>

      <div class="mb-6 border border-border bg-muted/50 p-4">
        <div class="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <span class="font-medium">진행률</span>
          <span class="text-sm text-muted-foreground">
            {{ solvedCount }} / {{ workbookProblems.length }} 완료
          </span>
        </div>
        <div class="h-2 overflow-hidden bg-muted">
          <div class="h-full bg-green-500 transition-all" :style="{ width: `${progressPercentage}%` }" />
        </div>
      </div>

      <div class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 w-12 px-4 text-left align-middle font-medium text-muted-foreground">상태</th>
              <th class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">번호</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">제목</th>
              <th class="h-12 w-24 px-4 text-left align-middle font-medium text-muted-foreground">난이도</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="item in workbookProblems"
              :key="item.problem.number"
              class="border-b transition-colors hover:bg-muted/50"
            >
              <td class="p-4 align-middle">
                <Check v-if="solvedSet.has(item.problem.number)" class="h-4 w-4 text-green-500" />
              </td>
              <td class="p-4 align-middle font-mono text-sm text-muted-foreground">#{{ item.problem.number }}</td>
              <td class="p-4 align-middle">
                <NuxtLink :to="`/problems/${item.problem.number}`" class="font-medium hover:underline">
                  {{ item.problem.title }}
                </NuxtLink>
              </td>
              <td class="p-4 align-middle">
                <span :class="['ui-badge ui-badge-outline', getTierClass(item.problem.problemTier)]">
                  {{ item.problem.problemTier }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">문제집을 찾을 수 없습니다.</div>
    </main>
  </div>
</template>

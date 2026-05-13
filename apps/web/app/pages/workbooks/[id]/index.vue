<script setup lang="ts">
import { ArrowLeft, Calendar, Check, Edit, Heart, RefreshCw, Trash2, User } from 'lucide-vue-next'

definePageMeta({
  titleText: { ko: '문제집 상세', en: 'Workbook' },
  validate: (route) => /^[1-9][0-9]*$/.test(String(route.params.id ?? '')),
})

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const { formatDate, getTierClass, hasProblemTier } = useUi()
const { getProblemDisplayNumber, getProblemPath, rememberProblemReturn } = useProblemNavigation()

await fetchMe()

const page = ref(1)
const pageSize = 20
const isDeleting = ref(false)
const isLikeSaving = ref(false)
const viewerCacheKey = computed(() =>
  user.value ? `${user.value.id}:${user.value.role}` : 'guest',
)

watch(
  () => route.params.id,
  () => {
    page.value = 1
  },
)

const queryString = computed(() => {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  return params.toString()
})

const { data, refresh } = await useAsyncData(
  () => `workbook-${String(route.params.id)}-${viewerCacheKey.value}-${queryString.value}`,
  () => useApi<any>(`/workbooks/${route.params.id}?${queryString.value}`),
  { watch: [queryString, () => route.params.id, viewerCacheKey] },
)

const workbook = computed(() => data.value?.workbook)
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })
const solvedCount = computed(() => data.value?.solvedCountByMe ?? 0)
const workbookProblems = computed(() => workbook.value?.problems ?? [])
const canManage = computed(() => {
  if (!user.value || !workbook.value) return false
  return (
    user.value.id === workbook.value.owner.id ||
    user.value.role === 'ADMIN' ||
    user.value.role === 'MODERATOR'
  )
})
const progressPercentage = computed(() => {
  if (pagination.value.total === 0) return 0
  return (solvedCount.value / pagination.value.total) * 100
})

async function toggleLike() {
  if (!workbook.value) return

  if (!user.value) {
    await navigateToLoginRedirect()
    return
  }

  if (isLikeSaving.value) return

  isLikeSaving.value = true

  try {
    const result = await useApi<any>(`/workbooks/${workbook.value.id}/like`, {
      method: workbook.value.likedByMe ? 'DELETE' : 'POST',
    })

    workbook.value.likedByMe = result.likedByMe
    workbook.value.likeCount = result.likeCount
  } finally {
    isLikeSaving.value = false
  }
}

async function deleteWorkbook() {
  if (!import.meta.client || !window.confirm(text('이 문제집을 삭제하시겠습니까?', 'Delete this workbook?'))) {
    return
  }

  isDeleting.value = true

  try {
    await useApi(`/workbooks/${route.params.id}`, { method: 'DELETE' })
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
        {{ text('문제집 목록으로', 'Back to workbooks') }}
      </NuxtLink>

      <div class="mb-8">
        <div class="mb-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0 flex-1">
            <div class="mb-3 flex flex-wrap items-center gap-2">
              <h1 class="text-2xl font-bold">{{ workbook.title }}</h1>
              <span
                v-if="workbook.visibility !== 'PUBLIC'"
                class="ui-badge ui-badge-secondary"
              >
                {{ workbook.visibility === 'PRIVATE' ? text('비공개', 'Private') : text('그룹 공개', 'Group') }}
              </span>
            </div>
            <p class="text-muted-foreground">{{ workbook.description || text('설명이 없습니다.', 'No description.') }}</p>
          </div>

          <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <button
              type="button"
              class="ui-button ui-button-outline ui-button-size-default"
              :disabled="isLikeSaving"
              @click="toggleLike"
            >
              <Heart
                class="h-4 w-4"
                :class="workbook.likedByMe ? 'fill-rose-500 text-rose-500' : ''"
              />
              {{ workbook.likedByMe ? text('좋아요 취소', 'Unlike') : text('좋아요', 'Like') }}
            </button>

            <button
              type="button"
              class="ui-button ui-button-outline ui-button-size-default"
              @click="refresh()"
            >
              <RefreshCw class="h-4 w-4" />
              {{ text('새로고침', 'Refresh') }}
            </button>

            <template v-if="canManage">
              <NuxtLink :to="`/workbooks/${workbook.id}/edit`" class="ui-button ui-button-outline ui-button-size-default">
                <Edit class="h-4 w-4" />
                {{ text('수정', 'Edit') }}
              </NuxtLink>
              <button
                type="button"
                class="ui-button ui-button-destructive ui-button-size-default"
                :disabled="isDeleting"
                @click="deleteWorkbook"
              >
                <Trash2 class="h-4 w-4" />
                {{ isDeleting ? text('삭제 중...', 'Deleting...') : text('삭제', 'Delete') }}
              </button>
            </template>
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
            {{ text('{count} 좋아요', '{count} likes', { count: workbook.likeCount }) }}
          </div>
        </div>
      </div>

      <div class="mb-6 border border-border bg-muted/50 p-4">
        <div class="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <span class="font-medium">{{ text('진행률', 'Progress') }}</span>
          <span class="text-sm text-muted-foreground">
            {{ text('{solved} / {total} 문제 해결', 'Solved {solved} / {total} problems', { solved: solvedCount, total: pagination.total }) }}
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
              <th class="h-12 w-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('상태', 'Status') }}</th>
              <th class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('번호', 'No.') }}</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('제목', 'Title') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="workbookProblems.length === 0">
              <td colspan="3" class="py-8 text-center text-muted-foreground">{{ text('문제집에 등록된 문제가 없습니다.', 'There are no problems in this workbook.') }}</td>
            </tr>
            <tr
              v-for="item in workbookProblems"
              :key="item.problem.number"
              class="border-b transition-colors hover:bg-muted/50"
            >
              <td class="p-4 align-middle">
                <Check v-if="item.problem.isSolvedByMe" class="h-4 w-4 text-green-500" />
              </td>
              <td class="p-4 align-middle font-mono text-sm text-muted-foreground">#{{ getProblemDisplayNumber(item.problem) }}</td>
              <td class="p-4 align-middle">
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                  <NuxtLink :to="getProblemPath(item.problem)" class="break-keep font-medium hover:underline [overflow-wrap:anywhere]" @click="rememberProblemReturn(item.problem)">
                    {{ item.problem.title }}
                  </NuxtLink>
                  <ProblemTierBadge :tier="item.problem.problemTier" />
                  <ProblemVisibilityBadge :visibility="item.problem.visibility" />
                </div>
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
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">{{ text('문제집을 찾을 수 없습니다.', 'Workbook not found.') }}</div>
    </main>
  </div>
</template>

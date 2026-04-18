<script setup lang="ts">
definePageMeta({ titleText: { ko: '게시글 신고', en: 'Post Reports' } })

const { user: sessionUser, fetchMe } = useSession()
const { text } = useLocale()
const { formatDateTime } = useUi()

await fetchMe()

if (!sessionUser.value) {
  await navigateToLoginRedirect()
}

if (sessionUser.value?.role !== 'ADMIN' && sessionUser.value?.role !== 'MODERATOR') {
  await navigateTo('/')
}

const search = ref('')
const statusFilter = ref<'PENDING' | 'RESOLVED' | 'DISMISSED' | ''>('PENDING')
const page = ref(1)
const pageSize = 20
const selectedReportId = ref('')
const reviewNote = ref('')
const errorMessage = ref('')
const saving = ref(false)

watch([search, statusFilter], () => {
  page.value = 1
})

const { data: reportsData, refresh: refreshReports } = await useAsyncData(
  'admin-post-reports-list',
  () => {
    const params = new URLSearchParams()
    params.set('page', String(page.value))
    params.set('pageSize', String(pageSize))
    if (search.value.trim()) params.set('search', search.value.trim())
    if (statusFilter.value) params.set('status', statusFilter.value)
    return useApi<any>(`/admin/post-reports?${params.toString()}`)
  },
  {
    watch: [search, statusFilter, page],
  },
)

const reports = computed(() => reportsData.value?.items ?? [])
const counts = computed(
  () => reportsData.value?.counts ?? { pending: 0, resolved: 0, dismissed: 0 },
)
const totalReports = computed(() => reportsData.value?.pagination?.total ?? 0)

watch(
  reports,
  (items) => {
    if (items.length === 0) {
      selectedReportId.value = ''
      return
    }

    if (!items.some((item: any) => item.id === selectedReportId.value)) {
      selectedReportId.value = items[0].id
    }
  },
  { immediate: true },
)

const { data: reportDetailData, refresh: refreshReportDetail } = await useAsyncData(
  'admin-post-reports-detail',
  () =>
    selectedReportId.value
      ? useApi<any>(`/admin/post-reports/${selectedReportId.value}`)
      : null,
  {
    watch: [selectedReportId],
  },
)

const selectedReport = computed(() => reportDetailData.value?.report ?? null)

watch(
  selectedReport,
  (value) => {
    reviewNote.value = value?.reviewNote ?? ''
  },
  { immediate: true },
)

function getStatusLabel(status?: string | null) {
  if (status === 'RESOLVED') return text('조치 완료', 'Resolved')
  if (status === 'DISMISSED') return text('기각', 'Dismissed')
  return text('검토 대기', 'Pending review')
}

function getStatusClass(status?: string | null) {
  if (status === 'RESOLVED') {
    return 'bg-red-500/10 text-red-600 border-red-500/20'
  }

  if (status === 'DISMISSED') {
    return 'bg-green-500/10 text-green-600 border-green-500/20'
  }

  return 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20'
}

async function reloadReportData() {
  await Promise.all([refreshReports(), refreshReportDetail()])
}

async function updateReport(status: 'PENDING' | 'RESOLVED' | 'DISMISSED') {
  if (!selectedReport.value) return

  errorMessage.value = ''
  saving.value = true

  try {
    await useApi(`/admin/post-reports/${selectedReport.value.id}`, {
      method: 'PATCH',
      body: {
        status,
        reviewNote: reviewNote.value,
      },
    })
    await reloadReportData()
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('신고 처리 상태를 저장하지 못했습니다.', 'Failed to save the report status.')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">{{ text('게시글 신고', 'Post reports') }}</h1>
        <p class="text-muted-foreground">
          {{
            text(
              '사용자가 신고한 게시글을 검토하고 처리 상태를 기록합니다.',
              'Review reported posts and track moderation outcomes.',
            )
          }}
        </p>
      </div>

      <AdminNav current="reports" />

      <div v-if="errorMessage" class="ui-alert ui-alert-destructive mb-6">
        {{ errorMessage }}
      </div>

      <div class="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <section class="space-y-4">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('신고 목록', 'Report list') }}</div>
            </div>
            <div class="ui-card-content space-y-4">
              <input
                v-model="search"
                type="search"
                class="ui-input"
                :placeholder="
                  text(
                    '게시글 제목, 작성자, 신고자 검색',
                    'Search by post title, author, or reporter',
                  )
                "
              />
              <select v-model="statusFilter" class="ui-select">
                <option value="PENDING">{{ text('검토 대기', 'Pending review') }}</option>
                <option value="RESOLVED">{{ text('조치 완료', 'Resolved') }}</option>
                <option value="DISMISSED">{{ text('기각', 'Dismissed') }}</option>
                <option value="">{{ text('전체 상태', 'All statuses') }}</option>
              </select>
              <div class="flex flex-wrap gap-2 text-xs">
                <span :class="['ui-badge ui-badge-outline', getStatusClass('PENDING')]">
                  {{ text('대기', 'Pending') }} {{ counts.pending }}
                </span>
                <span :class="['ui-badge ui-badge-outline', getStatusClass('RESOLVED')]">
                  {{ text('조치', 'Resolved') }} {{ counts.resolved }}
                </span>
                <span :class="['ui-badge ui-badge-outline', getStatusClass('DISMISSED')]">
                  {{ text('기각', 'Dismissed') }} {{ counts.dismissed }}
                </span>
              </div>
            </div>
          </div>

          <div class="divide-y divide-border border border-border">
            <button
              v-for="item in reports"
              :key="item.id"
              type="button"
              class="block w-full p-4 text-left transition-colors hover:bg-muted/50"
              :class="selectedReportId === item.id ? 'bg-muted/60' : ''"
              @click="selectedReportId = item.id"
            >
              <div class="mb-2 flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="truncate font-medium">{{ item.post.title }}</div>
                  <div class="mt-1 text-xs text-muted-foreground">
                    {{ text('작성자', 'Author') }}: {{ item.post.author.displayName }}
                    (@{{ item.post.author.handle }})
                  </div>
                  <div class="mt-1 text-xs text-muted-foreground">
                    {{ text('신고자', 'Reporter') }}: {{ item.reporter.displayName }}
                    (@{{ item.reporter.handle }})
                  </div>
                </div>
                <span :class="['ui-badge ui-badge-outline shrink-0', getStatusClass(item.status)]">
                  {{ getStatusLabel(item.status) }}
                </span>
              </div>
              <div class="line-clamp-2 text-xs text-muted-foreground">{{ item.reason }}</div>
            </button>
          </div>

          <PaginationControls v-model:page="page" :page-size="pageSize" :total="totalReports" />
        </section>

        <section v-if="selectedReport" class="space-y-6">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div class="ui-card-title text-xl">{{ selectedReport.post.title }}</div>
                  <div class="ui-card-description">
                    {{ text('게시판', 'Board') }}: {{ selectedReport.post.board.title }}
                  </div>
                </div>
                <span :class="['ui-badge ui-badge-outline', getStatusClass(selectedReport.status)]">
                  {{ getStatusLabel(selectedReport.status) }}
                </span>
              </div>
            </div>
            <div class="ui-card-content grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <div class="text-xs text-muted-foreground">{{ text('신고 시각', 'Reported at') }}</div>
                <div class="mt-1 font-semibold">{{ formatDateTime(selectedReport.createdAt) }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('작성자', 'Author') }}</div>
                <div class="mt-1 font-semibold">
                  {{ selectedReport.post.author.displayName }} (@{{ selectedReport.post.author.handle }})
                </div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('신고자', 'Reporter') }}</div>
                <div class="mt-1 font-semibold">
                  {{ selectedReport.reporter.displayName }} (@{{ selectedReport.reporter.handle }})
                </div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('최종 처리자', 'Reviewed by') }}</div>
                <div class="mt-1 font-semibold">
                  {{
                    selectedReport.reviewedBy
                      ? `${selectedReport.reviewedBy.displayName} (@${selectedReport.reviewedBy.handle})`
                      : text('미처리', 'Not reviewed')
                  }}
                </div>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('신고 내용', 'Report reason') }}</div>
            </div>
            <div class="ui-card-content">
              <div class="rounded-lg border border-border bg-muted/30 p-4 text-sm whitespace-pre-line">
                {{ selectedReport.reason }}
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('게시글 원문', 'Reported post') }}</div>
            </div>
            <div class="ui-card-content space-y-4">
              <div class="text-sm text-muted-foreground">
                {{ formatDateTime(selectedReport.post.createdAt) }}
              </div>
              <div
                class="ui-markdown border border-border bg-muted/30 p-4 sm:p-6"
                v-html="useMarkdown(selectedReport.post.contentMd)"
              />
              <div class="flex justify-end">
                <NuxtLink
                  :to="`/board/${selectedReport.post.id}`"
                  class="ui-button ui-button-outline ui-button-size-default"
                >
                  {{ text('게시글 열기', 'Open post') }}
                </NuxtLink>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('처리 메모', 'Moderation note') }}</div>
            </div>
            <div class="ui-card-content space-y-4">
              <textarea
                v-model="reviewNote"
                class="ui-textarea min-h-[140px]"
                :placeholder="text('처리 사유나 메모를 남기세요.', 'Leave a moderation note.')"
              />

              <div class="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-default"
                  :disabled="saving"
                  @click="updateReport('RESOLVED')"
                >
                  {{
                    saving
                      ? text('저장 중...', 'Saving...')
                      : text('조치 완료', 'Mark resolved')
                  }}
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-outline ui-button-size-default"
                  :disabled="saving"
                  @click="updateReport('DISMISSED')"
                >
                  {{ text('기각', 'Dismiss') }}
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-ghost ui-button-size-default"
                  :disabled="saving"
                  @click="updateReport('PENDING')"
                >
                  {{ text('대기로 되돌리기', 'Move back to pending') }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section v-else class="ui-empty">
          {{ text('신고를 선택하세요.', 'Select a report.') }}
        </section>
      </div>
    </main>
  </div>
</template>

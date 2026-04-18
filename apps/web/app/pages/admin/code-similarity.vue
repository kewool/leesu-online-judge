<script setup lang="ts">
definePageMeta({ titleText: { ko: '유사도 검토', en: 'Similarity Review' } })

const { user: sessionUser, fetchMe } = useSession()
const { text } = useLocale()
const { formatDateTime, formatSourceLength, getLanguageLabel, getVerdictClass, getVerdictLabel } = useUi()

await fetchMe()

if (!sessionUser.value) {
  await navigateToLoginRedirect()
}

if (sessionUser.value?.role !== 'ADMIN' && sessionUser.value?.role !== 'MODERATOR') {
  await navigateTo('/')
}

const search = ref('')
const statusFilter = ref<'PENDING' | 'CONFIRMED' | 'DISMISSED' | ''>('PENDING')
const page = ref(1)
const pageSize = 20
const selectedReviewId = ref('')
const reviewNote = ref('')
const errorMessage = ref('')
const saving = ref(false)

watch([search, statusFilter], () => {
  page.value = 1
})

const { data: reviewsData, refresh: refreshReviews } = await useAsyncData(
  'admin-code-similarity-list',
  () => {
    const params = new URLSearchParams()
    params.set('page', String(page.value))
    params.set('pageSize', String(pageSize))
    if (search.value.trim()) params.set('search', search.value.trim())
    if (statusFilter.value) params.set('status', statusFilter.value)
    return useApi<any>(`/admin/code-similarity?${params.toString()}`)
  },
  {
    watch: [search, statusFilter, page],
  },
)

const reviews = computed(() => reviewsData.value?.items ?? [])
const counts = computed(() => reviewsData.value?.counts ?? { pending: 0, confirmed: 0, dismissed: 0 })
const totalReviews = computed(() => reviewsData.value?.pagination?.total ?? 0)

watch(
  reviews,
  (items) => {
    if (items.length === 0) {
      selectedReviewId.value = ''
      return
    }

    if (!items.some((item: any) => item.id === selectedReviewId.value)) {
      selectedReviewId.value = items[0].id
    }
  },
  { immediate: true },
)

const { data: reviewDetailData, refresh: refreshReviewDetail } = await useAsyncData(
  'admin-code-similarity-detail',
  () => (selectedReviewId.value ? useApi<any>(`/admin/code-similarity/${selectedReviewId.value}`) : null),
  {
    watch: [selectedReviewId],
  },
)

const selectedReview = computed(() => reviewDetailData.value?.review ?? null)

watch(
  selectedReview,
  (value) => {
    reviewNote.value = value?.reviewNote ?? ''
  },
  { immediate: true },
)

function formatPercent(value?: number | null) {
  if (value === null || value === undefined) {
    return '-'
  }

  return `${(value * 100).toFixed(1)}%`
}

function getStatusLabel(status?: string | null) {
  if (status === 'CONFIRMED') return text('확정', 'Confirmed')
  if (status === 'DISMISSED') return text('기각', 'Dismissed')
  return text('검토 대기', 'Pending review')
}

function getStatusClass(status?: string | null) {
  if (status === 'CONFIRMED') {
    return 'bg-red-500/10 text-red-600 border-red-500/20'
  }

  if (status === 'DISMISSED') {
    return 'bg-green-500/10 text-green-600 border-green-500/20'
  }

  return 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20'
}

async function reloadReviewData() {
  await Promise.all([refreshReviews(), refreshReviewDetail()])
}

async function updateReview(status: 'PENDING' | 'CONFIRMED' | 'DISMISSED') {
  if (!selectedReview.value) return

  errorMessage.value = ''
  saving.value = true

  try {
    await useApi(`/admin/code-similarity/${selectedReview.value.id}`, {
      method: 'PATCH',
      body: {
        status,
        reviewNote: reviewNote.value,
      },
    })
    await reloadReviewData()
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('검토 상태를 저장하지 못했습니다.', 'Failed to save the review status.')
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
        <h1 class="mb-2 text-3xl font-bold">{{ text('유사도 검토', 'Similarity Review') }}</h1>
        <p class="text-muted-foreground">
          {{ text('골드 이상 문제의 정답 제출 중 코드 유사도가 높은 쌍을 검토합니다.', 'Review highly similar accepted submissions on Gold-or-harder problems.') }}
        </p>
      </div>

      <AdminNav current="similarity" />

      <div v-if="errorMessage" class="ui-alert ui-alert-destructive mb-6">
        {{ errorMessage }}
      </div>

      <div class="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <section class="space-y-4">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('검토 목록', 'Review list') }}</div>
            </div>
            <div class="ui-card-content space-y-4">
              <input
                v-model="search"
                type="search"
                class="ui-input"
                :placeholder="text('문제 제목 또는 사용자 검색', 'Search by problem title or user')"
              />
              <select v-model="statusFilter" class="ui-select">
                <option value="PENDING">{{ text('검토 대기', 'Pending review') }}</option>
                <option value="CONFIRMED">{{ text('확정', 'Confirmed') }}</option>
                <option value="DISMISSED">{{ text('기각', 'Dismissed') }}</option>
                <option value="">{{ text('전체 상태', 'All statuses') }}</option>
              </select>
              <div class="flex flex-wrap gap-2 text-xs">
                <span :class="['ui-badge ui-badge-outline', getStatusClass('PENDING')]">
                  {{ text('대기', 'Pending') }} {{ counts.pending }}
                </span>
                <span :class="['ui-badge ui-badge-outline', getStatusClass('CONFIRMED')]">
                  {{ text('확정', 'Confirmed') }} {{ counts.confirmed }}
                </span>
                <span :class="['ui-badge ui-badge-outline', getStatusClass('DISMISSED')]">
                  {{ text('기각', 'Dismissed') }} {{ counts.dismissed }}
                </span>
              </div>
            </div>
          </div>

          <div class="divide-y divide-border border border-border">
            <button
              v-for="item in reviews"
              :key="item.id"
              type="button"
              class="block w-full p-4 text-left transition-colors hover:bg-muted/50"
              :class="selectedReviewId === item.id ? 'bg-muted/60' : ''"
              @click="selectedReviewId = item.id"
            >
              <div class="mb-2 flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="truncate font-medium">#{{ item.problem.number }} {{ item.problem.title }}</div>
                  <div class="mt-1 text-xs text-muted-foreground">
                    {{ item.candidateUser.displayName }} (@{{ item.candidateUser.handle }})
                    {{ text('↔', '↔') }}
                    {{ item.baselineUser.displayName }} (@{{ item.baselineUser.handle }})
                  </div>
                </div>
                <span :class="['ui-badge ui-badge-outline shrink-0', getStatusClass(item.status)]">
                  {{ getStatusLabel(item.status) }}
                </span>
              </div>

              <div class="grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                <div>{{ text('유사도', 'Similarity') }} {{ formatPercent(item.similarityScore) }}</div>
                <div>{{ text('겹침', 'Overlap') }} {{ formatPercent(item.overlapScore) }}</div>
                <div>{{ text('지문', 'Fingerprints') }} {{ item.sharedFingerprintCount }}</div>
              </div>
            </button>
          </div>

          <PaginationControls v-model:page="page" :page-size="pageSize" :total="totalReviews" />
        </section>

        <section v-if="selectedReview" class="space-y-6">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div class="ui-card-title text-xl">#{{ selectedReview.problem.number }} {{ selectedReview.problem.title }}</div>
                  <div class="ui-card-description">
                    {{ getLanguageLabel(selectedReview.languageKey) }}
                  </div>
                </div>
                <span :class="['ui-badge ui-badge-outline', getStatusClass(selectedReview.status)]">
                  {{ getStatusLabel(selectedReview.status) }}
                </span>
              </div>
            </div>
            <div class="ui-card-content grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <div class="text-xs text-muted-foreground">{{ text('유사도', 'Similarity') }}</div>
                <div class="mt-1 font-semibold">{{ formatPercent(selectedReview.similarityScore) }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('겹침', 'Overlap') }}</div>
                <div class="mt-1 font-semibold">{{ formatPercent(selectedReview.overlapScore) }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('공유 지문 수', 'Shared fingerprints') }}</div>
                <div class="mt-1 font-semibold">{{ selectedReview.sharedFingerprintCount }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('생성 시각', 'Created at') }}</div>
                <div class="mt-1 font-semibold">{{ formatDateTime(selectedReview.createdAt) }}</div>
              </div>
            </div>
          </div>

          <div class="grid gap-4 lg:grid-cols-2">
            <div class="ui-card">
              <div class="ui-card-header">
                <div class="ui-card-title text-lg">{{ text('기준 제출', 'Baseline submission') }}</div>
                <div class="ui-card-description">
                  <NuxtLink :to="`/profile/${selectedReview.baselineUser.handle}`" class="hover:underline">
                    {{ selectedReview.baselineUser.displayName }} (@{{ selectedReview.baselineUser.handle }})
                  </NuxtLink>
                </div>
              </div>
              <div class="ui-card-content space-y-3 text-sm">
                <div class="flex flex-wrap gap-x-4 gap-y-2">
                  <NuxtLink :to="`/submissions/${selectedReview.baselineSubmission.id}`" class="text-primary hover:underline">
                    {{ text('제출 보기', 'View submission') }}
                  </NuxtLink>
                  <span>{{ formatDateTime(selectedReview.baselineSubmission.submittedAt) }}</span>
                </div>
                <div class="flex flex-wrap gap-2">
                  <span :class="['ui-badge ui-badge-outline', getVerdictClass(null, selectedReview.baselineSubmission.verdict)]">
                    {{ getVerdictLabel(null, selectedReview.baselineSubmission.verdict) }}
                  </span>
                  <span class="ui-badge ui-badge-outline">{{ formatSourceLength(selectedReview.baselineSubmission.sourceLength) }}</span>
                  <span class="ui-badge ui-badge-outline">{{ selectedReview.baselineTokenCount }} {{ text('토큰', 'tokens') }}</span>
                </div>
                <pre class="max-h-[420px] overflow-auto bg-muted p-4 font-mono text-xs leading-6">{{ selectedReview.baselineSubmission.sourceCode }}</pre>
              </div>
            </div>

            <div class="ui-card">
              <div class="ui-card-header">
                <div class="ui-card-title text-lg">{{ text('의심 제출', 'Candidate submission') }}</div>
                <div class="ui-card-description">
                  <NuxtLink :to="`/profile/${selectedReview.candidateUser.handle}`" class="hover:underline">
                    {{ selectedReview.candidateUser.displayName }} (@{{ selectedReview.candidateUser.handle }})
                  </NuxtLink>
                </div>
              </div>
              <div class="ui-card-content space-y-3 text-sm">
                <div class="flex flex-wrap gap-x-4 gap-y-2">
                  <NuxtLink :to="`/submissions/${selectedReview.candidateSubmission.id}`" class="text-primary hover:underline">
                    {{ text('제출 보기', 'View submission') }}
                  </NuxtLink>
                  <span>{{ formatDateTime(selectedReview.candidateSubmission.submittedAt) }}</span>
                </div>
                <div class="flex flex-wrap gap-2">
                  <span :class="['ui-badge ui-badge-outline', getVerdictClass(null, selectedReview.candidateSubmission.verdict)]">
                    {{ getVerdictLabel(null, selectedReview.candidateSubmission.verdict) }}
                  </span>
                  <span class="ui-badge ui-badge-outline">{{ formatSourceLength(selectedReview.candidateSubmission.sourceLength) }}</span>
                  <span class="ui-badge ui-badge-outline">{{ selectedReview.candidateTokenCount }} {{ text('토큰', 'tokens') }}</span>
                </div>
                <pre class="max-h-[420px] overflow-auto bg-muted p-4 font-mono text-xs leading-6">{{ selectedReview.candidateSubmission.sourceCode }}</pre>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('검토 메모', 'Review note') }}</div>
              <div class="ui-card-description" v-if="selectedReview.reviewedBy">
                {{ text('최근 처리자', 'Last reviewer') }}:
                {{ selectedReview.reviewedBy.displayName }} (@{{ selectedReview.reviewedBy.handle }})
                <span v-if="selectedReview.reviewedAt">· {{ formatDateTime(selectedReview.reviewedAt) }}</span>
              </div>
            </div>
            <div class="ui-card-content space-y-4">
              <textarea
                v-model="reviewNote"
                class="ui-textarea min-h-[120px]"
                :placeholder="text('관리 메모를 남길 수 있습니다.', 'Leave an internal review note.')"
              />

              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-default"
                  :disabled="saving"
                  @click="updateReview('CONFIRMED')"
                >
                  {{ saving ? text('저장 중...', 'Saving...') : text('의심 확정', 'Confirm suspicious') }}
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-outline ui-button-size-default"
                  :disabled="saving"
                  @click="updateReview('DISMISSED')"
                >
                  {{ text('기각', 'Dismiss') }}
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-ghost ui-button-size-default"
                  :disabled="saving"
                  @click="updateReview('PENDING')"
                >
                  {{ text('대기로 되돌리기', 'Move back to pending') }}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

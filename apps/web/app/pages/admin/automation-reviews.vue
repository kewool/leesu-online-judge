<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

const AsyncCodeEditor = defineAsyncComponent(
  () => import('~/components/CodeEditor.client.vue'),
)

definePageMeta({ titleText: { ko: '자동화 검토', en: 'Automation Review' } })

const { user: sessionUser, fetchMe } = useSession()
const { text } = useLocale()
const {
  formatDateTime,
  formatSourceLength,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi()

await fetchMe()

if (!sessionUser.value) {
  await navigateToLoginRedirect()
}

if (sessionUser.value?.role !== 'ADMIN' && sessionUser.value?.role !== 'MODERATOR') {
  await navigateTo('/')
}

const search = ref('')
const statusFilter = ref<'PENDING' | 'CONFIRMED' | 'DISMISSED' | ''>('PENDING')
const riskFilter = ref<'LOW' | 'MEDIUM' | 'HIGH' | ''>('')
const page = ref(1)
const pageSize = 20
const selectedReviewId = ref('')
const reviewNote = ref('')
const errorMessage = ref('')
const saving = ref(false)

watch([search, statusFilter, riskFilter], () => {
  page.value = 1
})

const { data: reviewsData, refresh: refreshReviews } = await useAsyncData(
  'admin-automation-reviews-list',
  () => {
    const params = new URLSearchParams()
    params.set('page', String(page.value))
    params.set('pageSize', String(pageSize))
    if (search.value.trim()) params.set('search', search.value.trim())
    if (statusFilter.value) params.set('status', statusFilter.value)
    if (riskFilter.value) params.set('riskLevel', riskFilter.value)
    return useApi<any>(`/admin/automation-reviews?${params.toString()}`)
  },
  {
    watch: [search, statusFilter, riskFilter, page],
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
  'admin-automation-reviews-detail',
  () => (selectedReviewId.value ? useApi<any>(`/admin/automation-reviews/${selectedReviewId.value}`) : null),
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

function getRiskLabel(riskLevel?: string | null) {
  if (riskLevel === 'HIGH') return text('높음', 'High')
  if (riskLevel === 'MEDIUM') return text('중간', 'Medium')
  return text('낮음', 'Low')
}

function getRiskClass(riskLevel?: string | null) {
  if (riskLevel === 'HIGH') {
    return 'bg-red-500/10 text-red-600 border-red-500/20'
  }

  if (riskLevel === 'MEDIUM') {
    return 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20'
  }

  return 'bg-blue-500/10 text-blue-600 border-blue-500/20'
}

function getFactorLabel(factor: string) {
  const labels: Record<string, { ko: string; en: string }> = {
    rapid_submission_burst: {
      ko: '짧은 시간 제출 급증',
      en: 'Rapid submission burst',
    },
    elevated_submission_volume: {
      ko: '제출량 증가',
      en: 'Elevated submission volume',
    },
    wide_problem_spread: {
      ko: '여러 문제로 빠른 확산',
      en: 'Wide problem spread',
    },
    multi_language_problem_spread: {
      ko: '다중 언어와 문제로 확산',
      en: 'Multi-language problem spread',
    },
    sustained_submission_burst: {
      ko: '지속적인 제출 폭주',
      en: 'Sustained submission burst',
    },
    high_recent_submission_volume: {
      ko: '최근 제출 과다',
      en: 'High recent submission volume',
    },
    large_source_under_burst: {
      ko: '폭주 구간 대형 소스 제출',
      en: 'Large source under burst',
    },
    high_difficulty_target: {
      ko: '고난도 문제 대상',
      en: 'High difficulty target',
    },
  }

  const label = labels[factor]
  if (!label) {
    return factor
  }

  return text(label.ko, label.en)
}

async function reloadReviewData() {
  await Promise.all([refreshReviews(), refreshReviewDetail()])
}

async function updateReview(status: 'PENDING' | 'CONFIRMED' | 'DISMISSED') {
  if (!selectedReview.value) return

  errorMessage.value = ''
  saving.value = true

  try {
    await useApi(`/admin/automation-reviews/${selectedReview.value.id}`, {
      method: 'PATCH',
      body: {
        status,
        reviewNote: reviewNote.value,
      },
    })
    await reloadReviewData()
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ?? text('검토 상태를 저장하지 못했습니다.', 'Failed to save the review status.')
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
        <h1 class="mb-2 text-3xl font-bold">{{ text('자동화 검토', 'Automation Review') }}</h1>
        <p class="text-muted-foreground">
          {{ text('비정상적인 제출 패턴을 검토합니다.', 'Review suspicious submission patterns.') }}
        </p>
      </div>

      <AdminNav current="automation" />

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
                :placeholder="text('문제 제목 또는 사용자 검색', 'Search by problem or user')"
              />
              <select v-model="statusFilter" class="ui-select">
                <option value="PENDING">{{ text('검토 대기', 'Pending review') }}</option>
                <option value="CONFIRMED">{{ text('확정', 'Confirmed') }}</option>
                <option value="DISMISSED">{{ text('기각', 'Dismissed') }}</option>
                <option value="">{{ text('전체 상태', 'All statuses') }}</option>
              </select>
              <select v-model="riskFilter" class="ui-select">
                <option value="">{{ text('전체 위험도', 'All risk levels') }}</option>
                <option value="HIGH">{{ text('높음', 'High') }}</option>
                <option value="MEDIUM">{{ text('중간', 'Medium') }}</option>
                <option value="LOW">{{ text('낮음', 'Low') }}</option>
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
                    {{ item.user.displayName }} (@{{ item.user.handle }})
                  </div>
                </div>
                <div class="flex shrink-0 flex-col items-end gap-2">
                  <span :class="['ui-badge ui-badge-outline', getRiskClass(item.riskLevel)]">
                    {{ getRiskLabel(item.riskLevel) }}
                  </span>
                  <span :class="['ui-badge ui-badge-outline', getStatusClass(item.status)]">
                    {{ getStatusLabel(item.status) }}
                  </span>
                </div>
              </div>

              <div class="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                <div>{{ text('점수', 'Score') }} {{ item.suspicionScore }}</div>
                <div>{{ text('肄붾뱶 湲몄씠', 'Source length') }} {{ formatSourceLength(item.sourceLength) }}</div>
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
                    {{ selectedReview.user.displayName }} (@{{ selectedReview.user.handle }})
                  </div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <span :class="['ui-badge ui-badge-outline', getRiskClass(selectedReview.riskLevel)]">
                    {{ getRiskLabel(selectedReview.riskLevel) }}
                  </span>
                  <span :class="['ui-badge ui-badge-outline', getStatusClass(selectedReview.status)]">
                    {{ getStatusLabel(selectedReview.status) }}
                  </span>
                </div>
              </div>
            </div>
            <div class="ui-card-content grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <div class="text-xs text-muted-foreground">{{ text('의심 점수', 'Suspicion score') }}</div>
                <div class="mt-1 font-semibold">{{ selectedReview.suspicionScore }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('언어', 'Language') }}</div>
                <div class="mt-1 font-semibold">{{ getLanguageLabel(selectedReview.submission.languageKey) }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('제출 시각', 'Submitted at') }}</div>
                <div class="mt-1 font-semibold">{{ formatDateTime(selectedReview.submission.submittedAt) }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('캡차 통과', 'Captcha gate') }}</div>
                <div class="mt-1 font-semibold">
                  {{ selectedReview.triggeredByCaptcha ? text('예', 'Yes') : text('아니오', 'No') }}
                </div>
              </div>
            </div>
          </div>

          <div class="grid gap-4 lg:grid-cols-1">
            <div class="ui-card">
              <div class="ui-card-header">
                <div class="ui-card-title text-lg">{{ text('제출 결과', 'Submission result') }}</div>
              </div>
              <div class="ui-card-content space-y-3 text-sm">
                <div class="flex flex-wrap gap-2">
                  <span :class="['ui-badge ui-badge-outline', getVerdictClass(selectedReview.submission.status, selectedReview.submission.verdict)]">
                    {{ getVerdictLabel(selectedReview.submission.status, selectedReview.submission.verdict) }}
                  </span>
                  <span class="ui-badge ui-badge-outline">{{ formatSourceLength(selectedReview.submission.sourceLength) }}</span>
                  <span class="ui-badge ui-badge-outline">{{ selectedReview.submission.score }}pt</span>
                </div>
                <div class="grid gap-2 sm:grid-cols-2">
                  <div>{{ text('실행 시간', 'Runtime') }}: {{ selectedReview.submission.runtimeMs ? `${selectedReview.submission.runtimeMs}ms` : '-' }}</div>
                  <div>{{ text('메모리', 'Memory') }}: {{ selectedReview.submission.memoryKb ? `${Math.round(selectedReview.submission.memoryKb / 1024)}MB` : '-' }}</div>
                </div>
                <NuxtLink :to="`/submissions/${selectedReview.submission.id}`" class="text-primary hover:underline">
                  {{ text('제출 상세 보기', 'View submission') }}
                </NuxtLink>
              </div>
            </div>
          </div>

          <div v-if="selectedReview.riskFactorsJson?.factors?.length" class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('감지 사유', 'Detected factors') }}</div>
            </div>
            <div class="ui-card-content flex flex-wrap gap-2">
              <span
                v-for="factor in selectedReview.riskFactorsJson.factors"
                :key="factor"
                class="ui-badge ui-badge-outline"
              >
                {{ getFactorLabel(factor) }}
              </span>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('제출 코드', 'Submission source') }}</div>
            </div>
            <div class="ui-card-content">
              <ClientOnly>
                <AsyncCodeEditor
                  :model-value="selectedReview.submission.sourceCode"
                  :language-key="selectedReview.submission.languageKey"
                  :readonly="true"
                />
                <template #fallback>
                  <pre class="max-h-[400px] overflow-auto bg-muted p-4 font-mono text-xs leading-6">{{ selectedReview.submission.sourceCode }}</pre>
                </template>
              </ClientOnly>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('검토 메모', 'Review note') }}</div>
              <div class="ui-card-description" v-if="selectedReview.reviewedBy">
                {{ text('마지막 처리자', 'Last reviewer') }}:
                {{ selectedReview.reviewedBy.displayName }} (@{{ selectedReview.reviewedBy.handle }})
                <span v-if="selectedReview.reviewedAt"> · {{ formatDateTime(selectedReview.reviewedAt) }}</span>
              </div>
            </div>
            <div class="ui-card-content space-y-4">
              <textarea
                v-model="reviewNote"
                class="ui-textarea min-h-[120px]"
                :placeholder="text('내부 검토 메모를 남길 수 있습니다.', 'Leave an internal review note.')"
              />

              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-default"
                  :disabled="saving"
                  @click="updateReview('CONFIRMED')"
                >
                  {{ saving ? text('저장 중...','Saving...') : text('의심 확정', 'Confirm suspicious') }}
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

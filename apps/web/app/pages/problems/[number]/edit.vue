<script setup lang="ts">
definePageMeta({
  titleText: { ko: '문제 수정', en: 'Edit problem' },
  alias: ['/ai-ml/problems/:number/edit'],
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const {
  getJudgeDataStatusLabel,
  getProblemVerificationLabel,
  getProblemVisibilityLabel,
} = useUi()

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

const problemNumber = computed(() => String(route.params.number))
const isAiMlProblemRoute = computed(() => route.path.startsWith('/ai-ml/problems/'))
const problemDetailEndpoint = computed(() =>
  isAiMlProblemRoute.value
    ? `/problems/track/AI_ML/${problemNumber.value}`
    : `/problems/${problemNumber.value}`,
)
const isSaving = ref(false)
const isPublishing = ref(false)
const isDeleting = ref(false)
const errorMessage = ref('')
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const canDeleteProblem = computed(() => !!problem.value?.canDelete)

const { data: problemData } = await useAsyncData(
  () => `problem-edit-${isAiMlProblemRoute.value ? 'ai-ml' : 'global'}-${problemNumber.value}`,
  () => useApi<any>(problemDetailEndpoint.value),
)

const problem = computed(() => problemData.value?.problem)
const effectiveProblemNumber = computed(() => String(problem.value?.number ?? problemNumber.value))
const problemBasePath = computed(() => {
  if (!problem.value) {
    return isAiMlProblemRoute.value
      ? `/ai-ml/problems/${problemNumber.value}`
      : `/problems/${problemNumber.value}`
  }

  return problem.value.track === 'AI_ML'
    ? `/ai-ml/problems/${problem.value.trackNumber ?? problem.value.number}`
    : `/problems/${problem.value.number}`
})
const canPublish = computed(
  () =>
    problem.value?.judgeDataStatus === 'READY' &&
    problem.value?.verificationStatus === 'VERIFIED' &&
    problem.value?.visibility !== 'PUBLIC',
)

const publishBlockedReason = computed(() => {
  if (!problem.value) {
    return ''
  }

  if (problem.value.visibility === 'PUBLIC') {
    return text('이미 공개된 문제입니다.', 'This problem is already public.')
  }

  if (problem.value.judgeDataStatus !== 'READY') {
    return text(
      '채점 데이터를 먼저 저장해야 공개할 수 있습니다.',
      'Save judge data before publishing.',
    )
  }

  if (problem.value.verificationStatus !== 'VERIFIED') {
    return text(
      '검증 제출이 정답으로 통과해야 공개할 수 있습니다.',
      'A verification submission must pass before publishing.',
    )
  }

  return ''
})

if (problem.value && !problem.value.canEdit) {
  await navigateTo(problemBasePath.value)
}

async function handleSubmit(payload: Record<string, unknown>) {
  errorMessage.value = ''
  isSaving.value = true

  try {
    const response = await useApi<any>(`/problems/${effectiveProblemNumber.value}`, {
      method: 'PATCH',
      body: payload,
    })

    await navigateTo(
      response.problem.track === 'AI_ML'
        ? `/ai-ml/problems/${response.problem.trackNumber ?? response.problem.number}`
        : `/problems/${response.problem.number}`,
    )
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('문제를 수정하지 못했습니다.', 'Failed to update the problem.')
  } finally {
    isSaving.value = false
  }
}

async function setVisibility(visibility: 'DRAFT' | 'PUBLIC') {
  errorMessage.value = ''
  isPublishing.value = true

  try {
    const response = await useApi<any>(`/problems/${effectiveProblemNumber.value}`, {
      method: 'PATCH',
      body: {
        visibility,
      },
    })

    problemData.value = {
      problem: response.problem,
    }
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('공개 상태를 변경하지 못했습니다.', 'Failed to change visibility.')
  } finally {
    isPublishing.value = false
  }
}

async function handleDelete() {
  if (
    !import.meta.client ||
    !window.confirm(
      text(
        '이 문제를 삭제하시겠습니까? 북마크, 노트, 문제집 연결은 삭제됩니다. 기존 제출 기록은 문제 스냅샷으로 보존됩니다.',
        'Delete this problem? Bookmarks, notes, and workbook links will be removed. Existing submissions are preserved with problem snapshots.',
      ),
    )
  ) {
    return
  }

  errorMessage.value = ''
  isDeleting.value = true

  try {
    await useApi(`/problems/${effectiveProblemNumber.value}`, {
      method: 'DELETE',
    })

    await navigateTo(problem.value?.track === 'AI_ML' ? '/ai-ml' : '/problems')
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('문제를 삭제하지 못했습니다.', 'Failed to delete the problem.')
  } finally {
    isDeleting.value = false
  }
}

async function handleUploadImage(file: File) {
  const formData = new FormData()
  formData.append('file', file)

  const response = await useApi<any>(`/problems/${effectiveProblemNumber.value}/assets`, {
    method: 'POST',
    body: formData,
  })

  return response.asset.markdown as string
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <NuxtLink
          :to="problemBasePath"
          class="text-sm text-muted-foreground hover:text-foreground"
        >
          {{ text('문제로 돌아가기', 'Back to problem') }}
        </NuxtLink>
        <NuxtLink
          :to="`${problemBasePath}/judge-data`"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
        >
          {{ text('채점 데이터', 'Judge data') }}
        </NuxtLink>
      </div>

      <div v-if="problem" class="space-y-6">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('공개 관리', 'Publishing') }}</div>
            <div class="ui-card-description">
              {{
                text(
                  '이 화면에서 현재 준비 상태를 확인하고 바로 공개할 수 있습니다.',
                  'Review readiness here and publish directly from the edit page.',
                )
              }}
            </div>
          </div>

          <div class="ui-card-content space-y-4">
            <div class="flex flex-wrap gap-2">
              <span class="ui-badge ui-badge-secondary">
                {{ getProblemVisibilityLabel(problem.visibility) }}
              </span>
              <span class="ui-badge ui-badge-secondary">
                {{ getJudgeDataStatusLabel(problem.judgeDataStatus) }}
              </span>
              <span class="ui-badge ui-badge-secondary">
                {{ getProblemVerificationLabel(problem.verificationStatus) }}
              </span>
            </div>

            <div class="rounded-lg border border-border bg-muted/30 p-4">
              <div class="text-sm font-medium">
                {{
                  canPublish
                    ? text('공개할 준비가 끝났습니다.', 'This problem is ready to publish.')
                    : publishBlockedReason
                }}
              </div>
              <div class="mt-2 text-sm text-muted-foreground">
                {{
                  text(
                    '채점 데이터 수정과 검증 제출은 아래의 채점 데이터 페이지에서 계속 진행할 수 있습니다.',
                    'You can continue editing judge data and running verification from the judge data page.',
                  )
                }}
              </div>
            </div>

            <div class="flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                class="ui-button ui-button-default ui-button-size-default"
                :disabled="isPublishing || !canPublish"
                @click="setVisibility('PUBLIC')"
              >
                {{
                  isPublishing
                    ? text('공개 중...', 'Publishing...')
                    : text('지금 공개', 'Publish now')
                }}
              </button>

              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-default"
                :disabled="isPublishing || problem.visibility === 'DRAFT'"
                @click="setVisibility('DRAFT')"
              >
                {{ text('다시 비공개 초안으로', 'Move back to draft') }}
              </button>

              <NuxtLink
                :to="`${problemBasePath}/judge-data`"
                class="ui-button ui-button-outline ui-button-size-default"
              >
                {{ text('채점 데이터 페이지', 'Open judge data page') }}
              </NuxtLink>

              <button
                v-if="canDeleteProblem"
                type="button"
                class="ui-button ui-button-destructive ui-button-size-default"
                :disabled="isDeleting"
                @click="handleDelete"
              >
                {{
                  isDeleting
                    ? text('삭제 중...', 'Deleting...')
                    : text('문제 삭제', 'Delete problem')
                }}
              </button>
            </div>
          </div>
        </div>

        <ProblemEditorForm
          :heading="text('문제 수정', 'Edit problem')"
          :submit-label="text('문제 저장', 'Save problem')"
          :submitting="isSaving"
          :error-message="errorMessage"
          :initial-problem="problem"
          :upload-image="handleUploadImage"
          :allow-title-edit="isAdmin"
          :allow-number-edit="isAdmin"
          :allow-track-edit="isAdmin"
          @submit="handleSubmit"
        />
      </div>

      <div v-else class="ui-empty">{{ text('문제를 불러오는 중입니다.', 'Loading problem...') }}</div>
    </main>
  </div>
</template>

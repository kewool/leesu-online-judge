<script setup lang="ts">
definePageMeta({
  titleText: { ko: '채점 데이터', en: 'Judge data' },
  alias: ['/ai-ml/problems/:number/judge-data'],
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
const { getProblemDisplayNumber, getProblemPath } = useProblemNavigation()

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

const problemNumber = computed(() => String(route.params.number))
const isAiMlProblemRoute = computed(() => route.path.startsWith('/ai-ml/problems/'))
const problemDetailEndpoint = computed(() =>
  isAiMlProblemRoute.value
    ? `/problems/track/AI_ML/${problemNumber.value}`
    : `/problems/track/ALGORITHM/${problemNumber.value}`,
)
const isSaving = ref(false)
const isUpdatingDuelSettings = ref(false)
const isDownloadingJudgeData = ref(false)
const errorMessage = ref('')
const testcaseFileInput = ref<HTMLInputElement | null>(null)
const selectedTestcaseFile = ref<File | null>(null)

const problemBundle = await useAsyncData(
  () => `problem-judge-${isAiMlProblemRoute.value ? 'ai-ml' : 'algorithm'}-${problemNumber.value}`,
  () => useApi<any>(problemDetailEndpoint.value),
)
const problem = computed(() => problemBundle.data.value?.problem)
const effectiveProblemNumber = computed(() => String(problem.value?.number ?? problemNumber.value))
const problemBasePath = computed(() => {
  if (!problem.value) {
    return isAiMlProblemRoute.value
      ? `/ai-ml/problems/${problemNumber.value}`
      : `/problems/${problemNumber.value}`
  }

  return getProblemPath(problem.value)
})
const judgeDataBundle = await useAsyncData(
  () => `problem-judge-data-${effectiveProblemNumber.value}`,
  () => useApi<any>(`/problems/${effectiveProblemNumber.value}/judge-data`),
)
const judgeData = computed(() => judgeDataBundle.data.value?.judgeData)
const isSpecialJudgeProblem = computed(() =>
  (judgeData.value?.strategy ?? problem.value?.judgeStrategy) === 'SPECIAL',
)
const testcaseTemplateHref = computed(() =>
  isSpecialJudgeProblem.value
    ? '/examples/problem-testcases-special.json'
    : '/examples/problem-testcases.json',
)
const testcaseTemplateDownloadName = computed(() =>
  isSpecialJudgeProblem.value
    ? 'problem-testcases-special.json'
    : 'problem-testcases.json',
)
const testcaseTemplateLabel = computed(() =>
  isSpecialJudgeProblem.value
    ? text('스페셜 저지 예시 파일', 'Special judge example file')
    : text('예시 파일', 'Example file'),
)
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const duelEligible = computed(() => judgeData.value?.duelEligible ?? problem.value?.duelEligible ?? true)
const currentCaseCount = computed(() => Number(judgeData.value?.caseCount ?? 0))
const currentSubtaskCount = computed(() => Number(judgeData.value?.subtaskCount ?? 0))
const currentTotalScore = computed(() => Number(judgeData.value?.totalScore ?? 0))
const currentBuildError = computed(() => {
  const value = judgeData.value?.buildError
  return typeof value === 'string' ? value.trim() : ''
})

if (problem.value && !problem.value.canEdit) {
  await navigateTo(problemBasePath.value)
}

function openTestcaseFileDialog() {
  testcaseFileInput.value?.click()
}

function handleCaseFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  selectedTestcaseFile.value = input.files?.[0] ?? null
  input.value = ''
  errorMessage.value = ''
}

function formatFileSize(file: File | null) {
  if (!file) {
    return ''
  }

  if (file.size < 1024 * 1024) {
    return `${Math.max(1, Math.round(file.size / 1024))}KB`
  }

  return `${(file.size / 1024 / 1024).toFixed(1)}MB`
}

async function saveJudgeData() {
  errorMessage.value = ''

  if (!selectedTestcaseFile.value) {
    errorMessage.value = text(
      '테스트케이스 JSON 파일을 선택하세요.',
      'Choose a test case JSON file.',
    )
    return
  }

  isSaving.value = true

  try {
    const formData = new FormData()
    formData.append('file', selectedTestcaseFile.value)

    const response = await useApi<any>(`/problems/${effectiveProblemNumber.value}/judge-data`, {
      method: 'PATCH',
      body: formData,
    })

    problemBundle.data.value = {
      problem: response.problem,
    }
    judgeDataBundle.data.value = {
      judgeData: response.judgeData,
    }
    selectedTestcaseFile.value = null
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('채점 데이터를 저장하지 못했습니다.', 'Failed to save judge data.')
  } finally {
    isSaving.value = false
  }
}

async function downloadJudgeData() {
  errorMessage.value = ''
  isDownloadingJudgeData.value = true

  try {
    const response = await useApiRaw<Blob>(`/problems/${effectiveProblemNumber.value}/judge-data/download`, {
      responseType: 'blob',
    })
    const blob = response._data
    if (!blob) {
      throw new Error('Empty response')
    }

    const href = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = href
    anchor.download = `problem-${effectiveProblemNumber.value}-testcases.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(href)
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('테스트케이스 파일을 다운로드하지 못했습니다.', 'Failed to download test cases.')
  } finally {
    isDownloadingJudgeData.value = false
  }
}

async function updateDuelEligible(nextValue: boolean) {
  errorMessage.value = ''
  isUpdatingDuelSettings.value = true

  try {
    const response = await useApi<any>(`/admin/problems/${effectiveProblemNumber.value}/duel-settings`, {
      method: 'PATCH',
      body: {
        duelEligible: nextValue,
      },
    })

    judgeDataBundle.data.value = {
      judgeData: {
        ...(judgeData.value ?? {}),
        duelEligible: response.duelEligible,
      },
    }
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('1vs1 설정을 변경하지 못했습니다.', 'Failed to update 1vs1 settings.')
  } finally {
    isUpdatingDuelSettings.value = false
  }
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
          :to="`${problemBasePath}/edit`"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
        >
          {{ text('문제 수정', 'Edit problem') }}
        </NuxtLink>
      </div>

      <div v-if="problem" class="space-y-6">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex flex-wrap items-center gap-3">
              <span class="font-mono text-sm text-muted-foreground">
                #{{ getProblemDisplayNumber(problem) }}
              </span>
              <span>{{ problem.title }}</span>
            </div>
            <div class="ui-card-description flex flex-wrap gap-2">
              <span class="ui-badge ui-badge-secondary">
                {{ getProblemVisibilityLabel(problem.visibility) }}
              </span>
              <span class="ui-badge ui-badge-secondary">
                {{ getJudgeDataStatusLabel(problem.judgeDataStatus) }}
              </span>
              <span class="ui-badge ui-badge-secondary">
                {{ getProblemVerificationLabel(problem.verificationStatus) }}
              </span>
              <span class="ui-badge ui-badge-outline">
                {{ text('테스트케이스 {count}개', '{count} test cases', { count: currentCaseCount }) }}
              </span>
              <span class="ui-badge ui-badge-outline">
                {{ text('부분문제 {count}개', '{count} subtasks', { count: currentSubtaskCount }) }}
              </span>
              <span class="ui-badge ui-badge-outline">
                {{ text('총점 {score}', 'Total {score} pts', { score: currentTotalScore }) }}
              </span>
            </div>
          </div>
        </div>

        <div v-if="errorMessage" class="ui-alert ui-alert-destructive">
          {{ errorMessage }}
        </div>

        <div v-if="currentBuildError" class="ui-alert ui-alert-destructive">
          {{ currentBuildError }}
        </div>

        <div v-if="isAdmin" class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('1vs1 설정', '1vs1 settings') }}</div>
          </div>

          <div class="ui-card-content flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="text-sm text-muted-foreground">
              {{
                duelEligible
                  ? text('현재 1vs1 문제 풀에 포함됩니다.', 'Currently included in the 1vs1 problem pool.')
                  : text('현재 1vs1 문제 풀에서 제외됩니다.', 'Currently excluded from the 1vs1 problem pool.')
              }}
            </div>

            <button
              type="button"
              class="ui-button ui-button-outline ui-button-size-default"
              :disabled="isUpdatingDuelSettings"
              @click="updateDuelEligible(!duelEligible)"
            >
              {{
                isUpdatingDuelSettings
                  ? text('변경 중...', 'Updating...')
                  : duelEligible
                    ? text('1vs1 제외', 'Exclude from 1vs1')
                    : text('1vs1 포함', 'Include in 1vs1')
              }}
            </button>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('테스트케이스 파일', 'Test case file') }}</div>
            <div class="ui-card-description">
              {{
                text(
                  '테스트케이스는 JSON 파일로만 업로드합니다. subtasks를 생략하면 전체 테스트케이스가 하나의 부분문제로 저장됩니다.',
                  'Test cases can only be uploaded as a JSON file. If subtasks is omitted, every test case is stored as one full-score subtask.',
                )
              }}
            </div>
          </div>

          <div class="ui-card-content space-y-4">
            <input
              ref="testcaseFileInput"
              type="file"
              accept=".json,application/json"
              class="hidden"
              @change="handleCaseFileChange"
            >

            <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-default"
                @click="openTestcaseFileDialog"
              >
                {{ text('JSON 파일 선택', 'Choose JSON file') }}
              </button>
              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-default"
                :disabled="currentCaseCount === 0 || isDownloadingJudgeData"
                @click="downloadJudgeData"
              >
                {{
                  isDownloadingJudgeData
                    ? text('다운로드 중...', 'Downloading...')
                    : text('현재 테스트케이스 다운로드', 'Download current test cases')
                }}
              </button>
              <a
                :href="testcaseTemplateHref"
                :download="testcaseTemplateDownloadName"
                class="ui-button ui-button-outline ui-button-size-default"
              >
                {{ testcaseTemplateLabel }}
              </a>
            </div>

            <div v-if="selectedTestcaseFile" class="rounded-lg border border-border bg-muted/40 p-4 text-sm">
              <div class="font-medium">{{ selectedTestcaseFile.name }}</div>
              <div class="text-muted-foreground">{{ formatFileSize(selectedTestcaseFile) }}</div>
            </div>

            <div class="flex justify-end">
              <button
                type="button"
                class="ui-button ui-button-default ui-button-size-default"
                :disabled="isSaving || !selectedTestcaseFile"
                @click="saveJudgeData"
              >
                {{ isSaving ? text('저장 중...', 'Saving...') : text('채점 데이터 저장', 'Save judge data') }}
              </button>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('검증 제출', 'Verification submission') }}</div>
            <div class="ui-card-description">
              {{
                text(
                  '채점 데이터 저장 후 제출 페이지에서 정답 코드로 검증 제출을 해야 공개할 수 있습니다.',
                  'After saving judge data, send a verification submission with an accepted solution before publishing.',
                )
              }}
            </div>
          </div>

          <div class="ui-card-content">
            <NuxtLink
              v-if="problem.judgeDataStatus === 'READY'"
              :to="`${problemBasePath}/submit`"
              class="ui-button ui-button-outline ui-button-size-default"
            >
              {{ text('제출 페이지로 이동', 'Go to submission page') }}
            </NuxtLink>
            <div v-else class="text-sm text-muted-foreground">
              {{ text('먼저 채점 데이터를 저장하세요.', 'Save judge data first.') }}
            </div>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

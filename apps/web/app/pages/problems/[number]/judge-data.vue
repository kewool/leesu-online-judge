<script setup lang="ts">
definePageMeta({
  titleText: { ko: '채점 데이터', en: 'Judge Data' },
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

type JudgeCase = {
  input: string
  output: string
  score: number
  timeLimitMs?: number | null
  memoryLimitKb?: number | null
}

type JudgeCaseUploadItem = {
  input: string
  output: string
  score?: number | null
  timeLimitMs?: number | null
  memoryLimitKb?: number | null
}

type JudgeCaseUploadPayload = {
  cases: JudgeCaseUploadItem[]
}

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const {
  getJudgeDataStatusLabel,
  getProblemVisibilityLabel,
  getProblemVerificationLabel,
} = useUi()

await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const problemNumber = computed(() => String(route.params.number))
const isSaving = ref(false)
const isPublishing = ref(false)
const isUpdatingDuelSettings = ref(false)
const errorMessage = ref('')
const testcaseFileInput = ref<HTMLInputElement | null>(null)
const testcaseTemplateHref = '/examples/problem-testcases.json'
const cases = ref<JudgeCase[]>([
  { input: '', output: '', score: 100, timeLimitMs: null, memoryLimitKb: null },
])

const [problemBundle, judgeDataBundle] = await Promise.all([
  useAsyncData(
    () => `problem-judge-${problemNumber.value}`,
    () => useApi<any>(`/problems/${problemNumber.value}`),
  ),
  useAsyncData(
    () => `problem-judge-data-${problemNumber.value}`,
    () => useApi<any>(`/problems/${problemNumber.value}/judge-data`),
  ),
])

const problem = computed(() => problemBundle.data.value?.problem)
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const duelEligible = computed(() =>
  judgeDataBundle.data.value?.judgeData?.duelEligible ?? problem.value?.duelEligible ?? true,
)
const canPublish = computed(
  () =>
    problem.value?.judgeDataStatus === 'READY' &&
    problem.value?.verificationStatus === 'VERIFIED' &&
    problem.value?.visibility !== 'PUBLIC',
)

if (problem.value && !problem.value.canEdit) {
  await navigateTo(`/problems/${problemNumber.value}`)
}

watch(
  () => judgeDataBundle.data.value?.judgeData?.cases,
  (value) => {
    if (Array.isArray(value) && value.length > 0) {
      cases.value = value.map((item: any) => ({
        input: item.input ?? '',
        output: item.output ?? '',
        score: Number(item.score ?? 0),
        timeLimitMs: item.timeLimitMs ?? null,
        memoryLimitKb: item.memoryLimitKb ?? null,
      }))
      return
    }

    cases.value = [{ input: '', output: '', score: 100, timeLimitMs: null, memoryLimitKb: null }]
  },
  { immediate: true },
)

const totalScore = computed(() =>
  cases.value.reduce((sum, testcase) => sum + Number(testcase.score || 0), 0),
)

function addCase() {
  cases.value.push({
    input: '',
    output: '',
    score: 1,
    timeLimitMs: null,
    memoryLimitKb: null,
  })
}

function removeCase(index: number) {
  if (cases.value.length === 1) {
    cases.value[0] = { input: '', output: '', score: 100, timeLimitMs: null, memoryLimitKb: null }
    return
  }

  cases.value.splice(index, 1)
}

function normalizeCases() {
  return cases.value.map((testcase) => ({
    input: testcase.input,
    output: testcase.output,
    score: Number(testcase.score),
    timeLimitMs: testcase.timeLimitMs ? Number(testcase.timeLimitMs) : undefined,
    memoryLimitKb: testcase.memoryLimitKb ? Number(testcase.memoryLimitKb) : undefined,
  }))
}

function openTestcaseFileDialog() {
  testcaseFileInput.value?.click()
}

function parseRequiredText(value: unknown, label: string) {
  if (typeof value !== 'string') {
    throw new Error(text('{label}은 문자열이어야 합니다.', '{label} must be a string.', { label }))
  }

  return value
}

function parseRequiredInt(value: unknown, label: string, min: number) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new Error(text('{label}은 {min} 이상의 정수여야 합니다.', '{label} must be an integer greater than or equal to {min}.', { label, min }))
  }

  return parsed
}

function parseOptionalInt(value: unknown, label: string, min: number) {
  if (value === undefined || value === null || value === '') {
    return null
  }

  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new Error(text('{label}은 {min} 이상의 정수여야 합니다.', '{label} must be an integer greater than or equal to {min}.', { label, min }))
  }

  return parsed
}

function buildDefaultScores(count: number) {
  if (count > 100) {
    return Array.from({ length: count }, () => 1)
  }

  const base = Math.floor(100 / count)
  const remainder = 100 % count

  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0))
}

function parseUploadedCases(raw: string) {
  const normalizedRaw = raw.replace(/^\uFEFF/, '').trim()

  if (!normalizedRaw) {
    throw new Error(text('빈 파일입니다.', 'The file is empty.'))
  }

  let payload: JudgeCaseUploadPayload
  try {
    payload = JSON.parse(normalizedRaw) as JudgeCaseUploadPayload
  } catch {
    throw new Error(text('JSON 형식이 올바르지 않습니다.', 'The JSON format is invalid.'))
  }

  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.cases)) {
    throw new Error(text('파일 형식이 올바르지 않습니다. cases 배열이 필요합니다.', 'The file format is invalid. A cases array is required.'))
  }

  if (payload.cases.length < 1 || payload.cases.length > 200) {
    throw new Error(text('테스트케이스는 1개 이상 200개 이하만 업로드할 수 있습니다.', 'You can upload between 1 and 200 test cases.'))
  }

  const hasAnyScore = payload.cases.some(
    (item) => item?.score !== undefined && item?.score !== null && item?.score !== '',
  )
  const hasAllScores = payload.cases.every(
    (item) => item?.score !== undefined && item?.score !== null && item?.score !== '',
  )

  if (hasAnyScore && !hasAllScores) {
    throw new Error(text('점수는 모든 케이스에 넣거나, 전부 비워 두어야 합니다.', 'Scores must be filled in for every case or left empty for all cases.'))
  }

  const defaultScores = hasAllScores ? [] : buildDefaultScores(payload.cases.length)

  return payload.cases.map((item, index) => ({
    input: parseRequiredText(item?.input, `케이스 ${index + 1} 입력`),
    output: parseRequiredText(item?.output, `케이스 ${index + 1} 출력`),
    score: hasAllScores
      ? parseRequiredInt(item?.score, `케이스 ${index + 1} 점수`, 1)
      : defaultScores[index],
    timeLimitMs: parseOptionalInt(item?.timeLimitMs, `케이스 ${index + 1} 시간 제한`, 100),
    memoryLimitKb: parseOptionalInt(item?.memoryLimitKb, `케이스 ${index + 1} 메모리 제한`, 32768),
  }))
}

async function handleCaseFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''

  if (!file) {
    return
  }

  errorMessage.value = ''

  try {
    const uploadedCases = parseUploadedCases(await file.text())
    cases.value = uploadedCases
  } catch (error: any) {
    errorMessage.value = error?.message ?? text('테스트케이스 파일을 불러오지 못했습니다.', 'Failed to load the test case file.')
  }
}
async function saveJudgeData() {
  errorMessage.value = ''
  isSaving.value = true

  try {
    const response = await useApi<any>(`/problems/${problemNumber.value}/judge-data`, {
      method: 'PATCH',
      body: {
        cases: normalizeCases(),
      },
    })

    problemBundle.data.value = {
      problem: response.problem,
    }
    judgeDataBundle.data.value = {
      judgeData: response.judgeData,
    }
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('채점 데이터를 저장하지 못했습니다.', 'Failed to save judge data.')
  } finally {
    isSaving.value = false
  }
}

async function setVisibility(visibility: 'DRAFT' | 'PUBLIC') {
  errorMessage.value = ''
  isPublishing.value = true

  try {
    const response = await useApi<any>(`/problems/${problemNumber.value}`, {
      method: 'PATCH',
      body: {
        visibility,
      },
    })

    problemBundle.data.value = {
      problem: response.problem,
    }
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('공개 상태를 변경하지 못했습니다.', 'Failed to change visibility.')
  } finally {
    isPublishing.value = false
  }
}

async function updateDuelEligible(nextValue: boolean) {
  errorMessage.value = ''
  isUpdatingDuelSettings.value = true

  try {
    const response = await useApi<any>(`/admin/problems/${problemNumber.value}/duel-settings`, {
      method: 'PATCH',
      body: {
        duelEligible: nextValue,
      },
    })

    judgeDataBundle.data.value = {
      judgeData: {
        ...(judgeDataBundle.data.value?.judgeData ?? {}),
        duelEligible: response.duelEligible,
      },
    }
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('1vs1 설정을 변경하지 못했습니다.', 'Failed to update 1vs1 settings.')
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
        <NuxtLink :to="`/problems/${problemNumber}`" class="text-sm text-muted-foreground hover:text-foreground">
          {{ text('문제로 돌아가기', 'Back to problem') }}
        </NuxtLink>
        <NuxtLink
          :to="`/problems/${problemNumber}/edit`"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
        >
          {{ text('문제 수정', 'Edit problem') }}
        </NuxtLink>
      </div>

      <div v-if="problem" class="space-y-6">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex flex-wrap items-center gap-3">
              <span class="font-mono text-sm text-muted-foreground">#{{ problem.number }}</span>
              <span>{{ problem.title }}</span>
            </div>
            <div class="ui-card-description flex flex-wrap gap-2">
              <span class="ui-badge ui-badge-secondary">{{ getProblemVisibilityLabel(problem.visibility) }}</span>
              <span class="ui-badge ui-badge-secondary">{{ getJudgeDataStatusLabel(problem.judgeDataStatus) }}</span>
              <span class="ui-badge ui-badge-secondary">{{ getProblemVerificationLabel(problem.verificationStatus) }}</span>
            </div>
          </div>
        </div>

        <div v-if="errorMessage" class="ui-alert ui-alert-destructive">
          {{ errorMessage }}
        </div>

        <div
          v-if="problem.judgeDataStatus === 'READY' && problem.verificationStatus !== 'VERIFIED'"
          class="ui-alert"
        >
          {{ text('검증 제출이 통과해야 공개할 수 있습니다.', 'You can publish this problem only after a successful verification submission.') }}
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
            <div class="ui-card-title">{{ text('테스트케이스 편집', 'Edit test cases') }}</div>
            <div class="ui-card-description">{{ text('총 점수 {score}', 'Total score {score}', { score: totalScore }) }}</div>
          </div>

          <div class="ui-card-content space-y-4">
            <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <input
                ref="testcaseFileInput"
                type="file"
                accept=".json,application/json"
                class="hidden"
                @change="handleCaseFileChange"
              />
              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-default"
                @click="openTestcaseFileDialog"
              >
                {{ text('JSON 불러오기', 'Load JSON') }}
              </button>
              <a
                :href="testcaseTemplateHref"
                download
                class="ui-button ui-button-outline ui-button-size-default"
              >
                {{ text('예시 파일', 'Example file') }}
              </a>
            </div>

            <div
              v-for="(testcase, index) in cases"
              :key="index"
              class="space-y-4 rounded-lg border border-border p-4"
            >
              <div class="flex items-center justify-between">
                <h2 class="text-base font-semibold">{{ text('케이스 {index}', 'Case {index}', { index: index + 1 }) }}</h2>
                <button type="button" class="text-sm text-destructive" @click="removeCase(index)">
                  {{ text('삭제', 'Remove') }}
                </button>
              </div>

              <div class="grid gap-4 md:grid-cols-2">
                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('입력', 'Input') }}</label>
                  <textarea v-model="testcase.input" class="ui-textarea min-h-[160px]" />
                </div>

                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('출력', 'Output') }}</label>
                  <textarea v-model="testcase.output" class="ui-textarea min-h-[160px]" />
                </div>
              </div>

              <div class="grid gap-4 md:grid-cols-3">
                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('점수', 'Score') }}</label>
                  <input v-model.number="testcase.score" type="number" min="1" class="ui-input" />
                </div>

                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('시간 제한', 'Time limit') }}</label>
                  <input v-model.number="testcase.timeLimitMs" type="number" min="100" class="ui-input" />
                </div>

                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('메모리 제한', 'Memory limit') }}</label>
                  <input v-model.number="testcase.memoryLimitKb" type="number" min="32768" class="ui-input" />
                </div>
              </div>
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="addCase">
                {{ text('케이스 추가', 'Add case') }}
              </button>

              <div class="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-default"
                  :disabled="isSaving"
                  @click="saveJudgeData"
                >
                  {{ isSaving ? text('저장 중...', 'Saving...') : text('채점 데이터 저장', 'Save judge data') }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('검증 제출', 'Verification submission') }}</div>
          </div>

          <div class="ui-card-content">
            <NuxtLink
              v-if="problem.judgeDataStatus === 'READY'"
              :to="`/problems/${problem.number}/submit`"
              class="ui-button ui-button-outline ui-button-size-default"
            >
              {{ text('제출 페이지로 이동', 'Go to submission page') }}
            </NuxtLink>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('공개 상태 변경', 'Change visibility') }}</div>
          </div>

          <div class="ui-card-content flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-default"
              :disabled="isPublishing || !canPublish"
              @click="setVisibility('PUBLIC')"
            >
              {{ isPublishing ? text('변경 중...', 'Updating...') : text('공개로 전환', 'Publish') }}
            </button>

            <button
              type="button"
              class="ui-button ui-button-outline ui-button-size-default"
              :disabled="isPublishing || problem.visibility === 'DRAFT'"
              @click="setVisibility('DRAFT')"
            >
              {{ text('비공개 초안으로 전환', 'Move back to draft') }}
            </button>
          </div>
        </div>
      </div>

      <div v-else class="ui-empty">{{ text('문제 정보를 불러오지 못했습니다.', 'Failed to load the problem.') }}</div>
    </main>
  </div>
</template>

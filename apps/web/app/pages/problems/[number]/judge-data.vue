<script setup lang="ts">
definePageMeta({
  titleText: { ko: '채점 데이터', en: 'Judge data' },
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

type JudgeCase = {
  input: string
  output: string
}

type JudgeCaseUploadItem = {
  input: string
  output: string
}

type JudgeCaseUploadPayload = {
  cases: JudgeCaseUploadItem[]
}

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
  await navigateTo('/login')
}

const problemNumber = computed(() => String(route.params.number))
const isSaving = ref(false)
const isPublishing = ref(false)
const isUpdatingDuelSettings = ref(false)
const errorMessage = ref('')
const testcaseFileInput = ref<HTMLInputElement | null>(null)
const testcaseTemplateHref = '/examples/problem-testcases.json'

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
const judgeData = computed(() => judgeDataBundle.data.value?.judgeData)
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const duelEligible = computed(() => judgeData.value?.duelEligible ?? problem.value?.duelEligible ?? true)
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
      '먼저 채점 데이터를 저장해야 공개할 수 있습니다.',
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

const publishChecklist = computed(() => {
  if (!problem.value) {
    return []
  }

  return [
    {
      key: 'judge-data',
      title: text('채점 데이터', 'Judge data'),
      done: problem.value.judgeDataStatus === 'READY',
      detail:
        problem.value.judgeDataStatus === 'READY'
          ? text('테스트케이스가 준비되었습니다.', 'Test cases are ready.')
          : text('아직 저장되지 않았습니다.', 'Not saved yet.'),
    },
    {
      key: 'verification',
      title: text('검증 제출', 'Verification'),
      done: problem.value.verificationStatus === 'VERIFIED',
      detail:
        problem.value.verificationStatus === 'VERIFIED'
          ? text('정답 검증이 완료되었습니다.', 'Verification passed.')
          : text('정답 검증이 필요합니다.', 'Verification is still required.'),
    },
    {
      key: 'visibility',
      title: text('공개 상태', 'Visibility'),
      done: problem.value.visibility === 'PUBLIC',
      detail:
        problem.value.visibility === 'PUBLIC'
          ? text('현재 공개 중입니다.', 'Currently public.')
          : text('현재 비공개 초안입니다.', 'Currently private draft.'),
    },
  ]
})

if (problem.value && !problem.value.canEdit) {
  await navigateTo(`/problems/${problemNumber.value}`)
}

function makeCase(overrides: Partial<JudgeCase> = {}): JudgeCase {
  return {
    input: '',
    output: '',
    ...overrides,
  }
}

const cases = ref<JudgeCase[]>([makeCase()])

watch(
  () => judgeData.value?.cases,
  (value) => {
    if (Array.isArray(value) && value.length > 0) {
      cases.value = value.map((item: any) =>
        makeCase({
          input: item.input ?? '',
          output: item.output ?? '',
        }),
      )
      return
    }

    cases.value = [makeCase()]
  },
  { immediate: true },
)

function addCase() {
  cases.value.push(makeCase())
}

function removeCase(index: number) {
  if (cases.value.length === 1) {
    cases.value[0] = makeCase()
    return
  }

  cases.value.splice(index, 1)
}

function normalizeCases() {
  return cases.value.map((testcase) => ({
    input: testcase.input,
    output: testcase.output,
  }))
}

function openTestcaseFileDialog() {
  testcaseFileInput.value?.click()
}

function parseRequiredText(value: unknown, label: string) {
  if (typeof value !== 'string') {
    throw new Error(text('{label} must be a string.', '{label} must be a string.', { label }))
  }

  return value
}

function parseUploadedCases(raw: string) {
  const normalizedRaw = raw.replace(/^\uFEFF/, '').trim()

  if (!normalizedRaw) {
    throw new Error(text('파일이 비어 있습니다.', 'The file is empty.'))
  }

  let payload: JudgeCaseUploadPayload
  try {
    payload = JSON.parse(normalizedRaw) as JudgeCaseUploadPayload
  } catch {
    throw new Error(text('JSON 형식이 올바르지 않습니다.', 'The JSON format is invalid.'))
  }

  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.cases)) {
    throw new Error(
      text(
        '파일 형식이 올바르지 않습니다. cases 배열이 필요합니다.',
        'The file format is invalid. A cases array is required.',
      ),
    )
  }

  if (payload.cases.length < 1 || payload.cases.length > 200) {
    throw new Error(
      text(
        '테스트케이스는 1개 이상 200개 이하만 업로드할 수 있습니다.',
        'You can upload between 1 and 200 test cases.',
      ),
    )
  }

  return payload.cases.map((item, index) =>
    makeCase({
      input: parseRequiredText(item?.input, `Case ${index + 1} input`),
      output: parseRequiredText(item?.output, `Case ${index + 1} output`),
    }),
  )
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
    cases.value = parseUploadedCases(await file.text())
  } catch (error: any) {
    errorMessage.value =
      error?.message ??
      text('테스트케이스 파일을 불러오지 못했습니다.', 'Failed to load the test case file.')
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
    errorMessage.value =
      error?.data?.message ??
      text('채점 데이터를 저장하지 못했습니다.', 'Failed to save judge data.')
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
    errorMessage.value =
      error?.data?.message ??
      text('공개 상태를 변경하지 못했습니다.', 'Failed to change visibility.')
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
          :to="`/problems/${problemNumber}`"
          class="text-sm text-muted-foreground hover:text-foreground"
        >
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
          </div>
        </div>

        <div v-if="errorMessage" class="ui-alert ui-alert-destructive">
          {{ errorMessage }}
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('공개 준비 상태', 'Publishing readiness') }}</div>
            <div class="ui-card-description">
              {{
                text(
                  '채점 데이터 저장과 검증 제출 통과가 끝나면 바로 공개할 수 있습니다.',
                  'Once judge data is saved and verification passes, you can publish immediately.',
                )
              }}
            </div>
          </div>

          <div class="ui-card-content space-y-5">
            <div class="grid gap-3 md:grid-cols-3">
              <div
                v-for="item in publishChecklist"
                :key="item.key"
                class="rounded-lg border p-4"
                :class="item.done ? 'border-green-500/30 bg-green-500/5' : 'border-border bg-background'"
              >
                <div class="mb-2 flex items-center justify-between gap-3">
                  <div class="text-sm font-semibold">{{ item.title }}</div>
                  <span
                    :class="[
                      'ui-badge',
                      item.done ? 'ui-badge-secondary text-green-700' : 'ui-badge-outline',
                    ]"
                  >
                    {{ item.done ? text('완료', 'Done') : text('대기', 'Pending') }}
                  </span>
                </div>
                <div class="text-sm text-muted-foreground">{{ item.detail }}</div>
              </div>
            </div>

            <div
              class="rounded-lg border border-border bg-muted/30 p-4"
            >
              <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div class="space-y-1">
                  <div class="text-sm font-semibold">
                    {{
                      canPublish
                        ? text('공개할 준비가 끝났습니다.', 'This problem is ready to publish.')
                        : publishBlockedReason
                    }}
                  </div>
                  <div class="text-sm text-muted-foreground">
                    {{
                      problem.visibility === 'PUBLIC'
                        ? text('이미 공개 중이며 필요하면 다시 비공개 초안으로 돌릴 수 있습니다.', 'It is already public, and you can move it back to draft if needed.')
                        : text('공개 전 상태를 한 번 더 확인한 뒤 진행하세요.', 'Review the current state once more before publishing.')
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
                </div>
              </div>
            </div>
          </div>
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
            <div class="ui-card-description">
              {{
                text(
                  '각 테스트케이스는 입력과 출력만 저장되며, 시간·메모리 제한은 문제 기본값을 따릅니다.',
                  'Each test case stores only input and output, and time and memory limits follow the problem defaults.',
                )
              }}
            </div>
          </div>

          <div class="ui-card-content space-y-4">
            <div class="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <input
                ref="testcaseFileInput"
                type="file"
                accept=".json,application/json"
                class="hidden"
                @change="handleCaseFileChange"
              >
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
                <h2 class="text-base font-semibold">
                  {{ text('케이스 {index}', 'Case {index}', { index: index + 1 }) }}
                </h2>
                <button type="button" class="text-sm text-destructive" @click="removeCase(index)">
                  {{ text('제거', 'Remove') }}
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
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-default"
                @click="addCase"
              >
                {{ text('케이스 추가', 'Add case') }}
              </button>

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
              :to="`/problems/${problem.number}/submit`"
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

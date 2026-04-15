<script setup lang="ts">
type ProblemExample = {
  input: string
  output: string
  explanation?: string
}

const props = withDefaults(
  defineProps<{
    heading: string
    description?: string
    submitLabel: string
    submitting?: boolean
    initialProblem?: any | null
    allowTitleEdit?: boolean
    errorMessage?: string
  }>(),
  {
    description: '',
    submitting: false,
    initialProblem: null,
    allowTitleEdit: true,
    errorMessage: '',
  },
)

const emit = defineEmits<{
  submit: [payload: Record<string, unknown>]
}>()

const form = reactive({
  title: '',
  summary: '',
  statementMd: '',
  inputSpecMd: '',
  outputSpecMd: '',
  constraintMd: '',
  hintMd: '',
  source: '',
  timeLimitMs: 1000,
  memoryLimitKb: 262144,
  outputLimitKb: 1024,
  constraintsText: '',
  tagsText: '',
  examples: [{ input: '', output: '', explanation: '' }] as Array<ProblemExample>,
})

function makeEmptyExample(): ProblemExample {
  return { input: '', output: '', explanation: '' }
}

function applyProblem(problem: any | null | undefined) {
  form.title = problem?.title ?? ''
  form.summary = problem?.summary ?? ''
  form.statementMd = problem?.statementMd ?? problem?.description ?? ''
  form.inputSpecMd = problem?.inputSpecMd ?? problem?.inputDescription ?? ''
  form.outputSpecMd = problem?.outputSpecMd ?? problem?.outputDescription ?? ''
  form.constraintMd = problem?.constraintMd ?? ''
  form.hintMd = problem?.hintMd ?? ''
  form.source = problem?.source ?? ''
  form.timeLimitMs = Number(problem?.timeLimitMs ?? 1000)
  form.memoryLimitKb = Number(problem?.memoryLimitKb ?? 262144)
  form.outputLimitKb = Number(problem?.outputLimitKb ?? 1024)
  form.constraintsText = Array.isArray(problem?.constraints) ? problem.constraints.join('\n') : ''
  form.tagsText = Array.isArray(problem?.tags)
    ? problem.tags.map((tag: any) => tag.name ?? tag).join(', ')
    : Array.isArray(problem?.categories)
      ? problem.categories.join(', ')
      : ''
  form.examples =
    Array.isArray(problem?.examples) && problem.examples.length > 0
      ? problem.examples.map((example: any) => ({
          input: example?.input ?? '',
          output: example?.output ?? '',
          explanation: example?.explanation ?? '',
        }))
      : [makeEmptyExample()]
}

watch(
  () => props.initialProblem,
  (value) => {
    applyProblem(value)
  },
  { immediate: true },
)

function addExample() {
  form.examples.push(makeEmptyExample())
}

function removeExample(index: number) {
  if (form.examples.length === 1) {
    form.examples[0] = makeEmptyExample()
    return
  }

  form.examples.splice(index, 1)
}

function normalizeLines(value: string) {
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean)
}

function normalizeTags(value: string) {
  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function handleSubmit() {
  const payload: Record<string, unknown> = {
    judgeStrategy: 'STANDARD',
    summary: form.summary.trim() || undefined,
    statementMd: form.statementMd,
    inputSpecMd: form.inputSpecMd,
    outputSpecMd: form.outputSpecMd,
    constraintMd: form.constraintMd.trim() || undefined,
    constraints: normalizeLines(form.constraintsText),
    examples: form.examples
      .filter((example) => example.input.trim() || example.output.trim() || example.explanation?.trim())
      .map((example) => ({
        input: example.input,
        output: example.output,
        explanation: example.explanation?.trim() || undefined,
      })),
    hintMd: form.hintMd.trim() || undefined,
    source: form.source.trim() || undefined,
    timeLimitMs: Number(form.timeLimitMs),
    memoryLimitKb: Number(form.memoryLimitKb),
    outputLimitKb: Number(form.outputLimitKb),
    tags: normalizeTags(form.tagsText),
  }

  if (props.allowTitleEdit) {
    payload.title = form.title.trim()
  }

  emit('submit', payload)
}
</script>

<template>
  <div class="ui-card">
    <div class="ui-card-header">
      <div class="ui-card-title text-2xl">{{ heading }}</div>
      <div v-if="description" class="ui-card-description">{{ description }}</div>
    </div>

    <div class="ui-card-content">
      <form class="space-y-8" @submit.prevent="handleSubmit">
        <div v-if="errorMessage" class="ui-alert ui-alert-destructive">
          {{ errorMessage }}
        </div>

        <section class="grid gap-4 md:grid-cols-2">
          <div class="space-y-2">
            <label for="problem-title" class="text-sm font-medium">문제 제목</label>
            <input
              id="problem-title"
              v-model="form.title"
              class="ui-input"
              :readonly="!allowTitleEdit"
              :disabled="!allowTitleEdit"
              :required="allowTitleEdit"
            />
            <p v-if="!allowTitleEdit" class="text-xs text-muted-foreground">
              문제 제목은 생성 이후 수정할 수 없습니다.
            </p>
          </div>

          <div class="space-y-2">
            <label for="problem-source" class="text-sm font-medium">출처</label>
            <input id="problem-source" v-model="form.source" class="ui-input" />
          </div>

          <div class="space-y-2 md:col-span-2">
            <label for="problem-summary" class="text-sm font-medium">요약</label>
            <textarea id="problem-summary" v-model="form.summary" class="ui-textarea min-h-[96px]" />
          </div>
        </section>

        <section class="grid gap-4 md:grid-cols-3">
          <div class="space-y-2">
            <label for="problem-time-limit" class="text-sm font-medium">시간 제한 (ms)</label>
            <input id="problem-time-limit" v-model.number="form.timeLimitMs" type="number" min="100" class="ui-input" />
          </div>

          <div class="space-y-2">
            <label for="problem-memory-limit" class="text-sm font-medium">메모리 제한 (KB)</label>
            <input id="problem-memory-limit" v-model.number="form.memoryLimitKb" type="number" min="32768" class="ui-input" />
          </div>

          <div class="space-y-2">
            <label for="problem-output-limit" class="text-sm font-medium">출력 제한 (KB)</label>
            <input id="problem-output-limit" v-model.number="form.outputLimitKb" type="number" min="64" class="ui-input" />
          </div>
        </section>

        <section class="space-y-4">
          <div class="space-y-2">
            <label for="problem-statement" class="text-sm font-medium">문제 설명</label>
            <textarea id="problem-statement" v-model="form.statementMd" class="ui-textarea min-h-[220px]" required />
          </div>

          <div class="grid gap-4 md:grid-cols-2">
            <div class="space-y-2">
              <label for="problem-input" class="text-sm font-medium">입력</label>
              <textarea id="problem-input" v-model="form.inputSpecMd" class="ui-textarea min-h-[160px]" required />
            </div>

            <div class="space-y-2">
              <label for="problem-output" class="text-sm font-medium">출력</label>
              <textarea id="problem-output" v-model="form.outputSpecMd" class="ui-textarea min-h-[160px]" required />
            </div>
          </div>

          <div class="space-y-2">
            <label for="problem-constraint-md" class="text-sm font-medium">제약 설명</label>
            <textarea id="problem-constraint-md" v-model="form.constraintMd" class="ui-textarea min-h-[120px]" />
          </div>

          <div class="space-y-2">
            <label for="problem-constraints" class="text-sm font-medium">제약 목록</label>
            <textarea
              id="problem-constraints"
              v-model="form.constraintsText"
              class="ui-textarea min-h-[120px]"
              placeholder="한 줄에 하나씩 입력하세요."
            />
          </div>

          <div class="space-y-2">
            <label for="problem-hint" class="text-sm font-medium">힌트</label>
            <textarea id="problem-hint" v-model="form.hintMd" class="ui-textarea min-h-[120px]" />
          </div>
        </section>

        <section class="space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-semibold">입출력 예시</h2>
            <button type="button" class="ui-button ui-button-outline ui-button-size-sm" @click="addExample">
              예시 추가
            </button>
          </div>

          <div class="space-y-4">
            <div v-for="(example, index) in form.examples" :key="index" class="rounded-lg border border-border p-4">
              <div class="mb-4 flex items-center justify-between">
                <h3 class="font-medium">예시 {{ index + 1 }}</h3>
                <button type="button" class="text-sm text-destructive" @click="removeExample(index)">
                  삭제
                </button>
              </div>

              <div class="grid gap-4 md:grid-cols-2">
                <div class="space-y-2">
                  <label class="text-sm font-medium">입력</label>
                  <textarea v-model="example.input" class="ui-textarea min-h-[120px]" />
                </div>

                <div class="space-y-2">
                  <label class="text-sm font-medium">출력</label>
                  <textarea v-model="example.output" class="ui-textarea min-h-[120px]" />
                </div>
              </div>

              <div class="mt-4 space-y-2">
                <label class="text-sm font-medium">설명</label>
                <textarea v-model="example.explanation" class="ui-textarea min-h-[96px]" />
              </div>
            </div>
          </div>
        </section>

        <section>
          <div class="space-y-2">
            <label for="problem-tags" class="text-sm font-medium">태그</label>
            <input
              id="problem-tags"
              v-model="form.tagsText"
              class="ui-input"
              placeholder="구현, 문자열, 출력"
            />
          </div>
        </section>

        <div class="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="submit" class="ui-button ui-button-default ui-button-size-default" :disabled="submitting">
            {{ submitting ? '저장 중...' : submitLabel }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

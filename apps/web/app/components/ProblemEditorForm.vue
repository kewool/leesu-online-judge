<script setup lang="ts">
import MarkdownEditorField from '~/components/MarkdownEditorField.vue'

const { text } = useLocale()

type ProblemExample = {
  input: string
  output: string
  explanation?: string
}

type ProblemTagOption = {
  id: number
  name: string
  color: string
  problemCount?: number
}

type ProblemJudgeStrategy = 'STANDARD' | 'SPECIAL'

const props = withDefaults(
  defineProps<{
    heading: string
    description?: string
    submitLabel: string
    submitting?: boolean
    initialProblem?: any | null
    allowTitleEdit?: boolean
    allowNumberEdit?: boolean
    allowTrackEdit?: boolean
    initialTrack?: 'ALGORITHM' | 'AI_ML'
    initialJudgeStrategy?: ProblemJudgeStrategy
    errorMessage?: string
    uploadImage?: ((file: File) => Promise<string>) | null
  }>(),
  {
    description: '',
    submitting: false,
    initialProblem: null,
    allowTitleEdit: true,
    allowNumberEdit: false,
    allowTrackEdit: false,
    initialTrack: 'ALGORITHM',
    initialJudgeStrategy: 'STANDARD',
    errorMessage: '',
    uploadImage: null,
  },
)

const emit = defineEmits<{
  submit: [payload: Record<string, unknown>]
}>()

const form = reactive({
  number: 0,
  track: 'ALGORITHM' as 'ALGORITHM' | 'AI_ML',
  trackNumber: 0,
  judgeType: 'FASTRUNNER' as 'FASTRUNNER',
  judgeStrategy: 'STANDARD' as ProblemJudgeStrategy,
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
  selectedTagIds: [] as number[],
  tagSearch: '',
  examples: [{ input: '', output: '', explanation: '' }] as Array<ProblemExample>,
})

const tagQuery = computed(() => {
  const params = new URLSearchParams({
    page: '1',
    pageSize: form.tagSearch.trim() ? '20' : '12',
    sort: 'popular',
  })

  if (form.tagSearch.trim()) {
    params.set('search', form.tagSearch.trim())
  }

  return params.toString()
})

const { data: tagsData } = await useAsyncData(
  () => `problem-editor-tags-${tagQuery.value}`,
  () => useApi<{ items: ProblemTagOption[] }>(`/problem-tags?${tagQuery.value}`),
  {
    watch: [tagQuery],
  },
)

const tagCatalog = ref<ProblemTagOption[]>([])
const hasTagSearch = computed(() => form.tagSearch.trim().length > 0)
const tagMap = computed(() => new Map(tagCatalog.value.map((tag) => [tag.id, tag])))
const selectedTags = computed(() =>
  form.selectedTagIds
    .map((tagId) => tagMap.value.get(tagId))
    .filter((tag): tag is ProblemTagOption => Boolean(tag)),
)
const searchResults = computed(() =>
  (tagsData.value?.items ?? []).filter((tag) => !form.selectedTagIds.includes(tag.id)),
)

function makeEmptyExample(): ProblemExample {
  return { input: '', output: '', explanation: '' }
}

function slugifyTag(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function rememberTags(tags: Array<Partial<ProblemTagOption> & { name?: string }> | undefined) {
  if (!tags?.length) {
    return
  }

  const next = new Map(tagCatalog.value.map((tag) => [tag.id, tag]))
  for (const tag of tags) {
    const id = typeof tag.id === 'number' && Number.isInteger(tag.id) && tag.id > 0 ? tag.id : 0
    const name = tag.name?.trim() || ''
    if (!id || !name) {
      continue
    }

    next.set(id, {
      id,
      name,
      color: tag.color ?? '#265CFF',
      problemCount: tag.problemCount ?? next.get(id)?.problemCount,
    })
  }

  tagCatalog.value = [...next.values()].sort((left, right) =>
    left.name.localeCompare(right.name, 'ko'),
  )
}

watch(
  () => tagsData.value?.items,
  (items) => {
    rememberTags(items ?? [])
  },
  { immediate: true },
)

function applyProblem(problem: any | null | undefined) {
  const initialTags = Array.isArray(problem?.tags)
    ? problem.tags
    : []

  rememberTags(initialTags)

  form.title = problem?.title ?? ''
  form.number = Number(problem?.number ?? 0)
  form.track = problem?.track ?? props.initialTrack
  form.trackNumber = Number(problem?.trackNumber ?? 0)
  form.judgeType = 'FASTRUNNER'
  form.judgeStrategy =
    problem?.judgeStrategy === 'SPECIAL' ? 'SPECIAL' : props.initialJudgeStrategy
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
  form.selectedTagIds = Array.isArray(problem?.tags)
    ? problem.tags
        .map((tag: any) => Number(tag?.id))
        .filter((tagId: number) => Number.isInteger(tagId) && tagId > 0)
        .filter(Boolean)
    : []
  form.tagSearch = ''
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

function toggleTag(tagId: number) {
  const index = form.selectedTagIds.indexOf(tagId)
  if (index >= 0) {
    form.selectedTagIds.splice(index, 1)
    return
  }

  form.selectedTagIds.push(tagId)
  form.tagSearch = ''
}

function removeSelectedTag(tagId: number) {
  const index = form.selectedTagIds.indexOf(tagId)
  if (index >= 0) {
    form.selectedTagIds.splice(index, 1)
  }
}

function handleSubmit() {
  const payload: Record<string, unknown> = {
    judgeStrategy: form.judgeStrategy,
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
    source: form.source,
    timeLimitMs: Number(form.timeLimitMs),
    memoryLimitKb: Number(form.memoryLimitKb),
    outputLimitKb: Number(form.outputLimitKb),
    tags: [...new Set(form.selectedTagIds)],
  }

  if (props.allowTitleEdit) {
    payload.title = form.title.trim()
  }

  if (props.allowNumberEdit) {
    payload.number = Number(form.number)
  }

  if (props.allowTrackEdit) {
    payload.track = form.track
    payload.judgeType = form.judgeType

    if (Number.isInteger(Number(form.trackNumber)) && Number(form.trackNumber) > 0) {
      payload.trackNumber = Number(form.trackNumber)
    }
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
          <div :class="props.allowNumberEdit ? 'space-y-2' : 'space-y-2 md:col-span-2'">
            <label for="problem-title" class="text-sm font-medium">
              {{ text('문제 제목', 'Problem title') }}
              <span v-if="props.allowTitleEdit" class="text-destructive" aria-hidden="true">*</span>
            </label>
            <input
              id="problem-title"
              v-model="form.title"
              class="ui-input"
              :readonly="!props.allowTitleEdit"
              :disabled="!props.allowTitleEdit"
              :required="props.allowTitleEdit"
            />
            <p v-if="!props.allowTitleEdit" class="text-xs text-muted-foreground">
              {{ text('문제 제목은 관리자만 수정할 수 있습니다.', 'Only administrators can change the problem title.') }}
            </p>
          </div>

          <div v-if="props.allowNumberEdit" class="space-y-2">
            <label for="problem-number" class="text-sm font-medium">
              {{ text('문제 번호', 'Problem number') }}
              <span class="text-destructive" aria-hidden="true">*</span>
            </label>
            <input
              id="problem-number"
              v-model.number="form.number"
              type="number"
              min="1"
              class="ui-input"
              required
            />
            <p class="text-xs text-muted-foreground">
              {{ text('관리자는 문제 번호를 직접 바꿀 수 있습니다.', 'Administrators can change the problem number directly.') }}
            </p>
          </div>

          <template v-if="props.allowTrackEdit">
            <div class="space-y-2">
              <label for="problem-track" class="text-sm font-medium">{{ text('문제 트랙', 'Problem track') }}</label>
              <select id="problem-track" v-model="form.track" class="ui-select">
                <option value="ALGORITHM">{{ text('알고리즘', 'Algorithm') }}</option>
                <option value="AI_ML">AI/ML</option>
              </select>
            </div>

            <div class="space-y-2">
              <label for="problem-track-number" class="text-sm font-medium">{{ text('트랙 번호', 'Track number') }}</label>
              <input
                id="problem-track-number"
                v-model.number="form.trackNumber"
                type="number"
                min="1"
                class="ui-input"
                :placeholder="text('비워두면 자동 배정', 'Auto assigned when empty')"
              />
            </div>
          </template>

          <div class="space-y-2 md:col-span-2">
            <label for="problem-judge-strategy" class="text-sm font-medium">{{ text('채점 방식', 'Judge strategy') }}</label>
            <select id="problem-judge-strategy" v-model="form.judgeStrategy" class="ui-select">
              <option value="STANDARD">{{ text('일반 채점', 'Standard judge') }}</option>
              <option value="SPECIAL">{{ text('스페셜 저지', 'Special judge') }}</option>
            </select>
          </div>

          <div class="space-y-2 md:col-span-2">
            <label for="problem-summary" class="text-sm font-medium">{{ text('요약', 'Summary') }}</label>
            <textarea id="problem-summary" v-model="form.summary" class="ui-textarea min-h-[96px]" />
          </div>
        </section>

        <section class="grid gap-4 md:grid-cols-3">
          <div class="space-y-2">
            <label for="problem-time-limit" class="text-sm font-medium">{{ text('시간 제한 (ms)', 'Time limit (ms)') }}</label>
            <input id="problem-time-limit" v-model.number="form.timeLimitMs" type="number" min="100" class="ui-input" />
          </div>

          <div class="space-y-2">
            <label for="problem-memory-limit" class="text-sm font-medium">{{ text('메모리 제한 (KB)', 'Memory limit (KB)') }}</label>
            <input id="problem-memory-limit" v-model.number="form.memoryLimitKb" type="number" min="32768" class="ui-input" />
          </div>

          <div class="space-y-2">
            <label for="problem-output-limit" class="text-sm font-medium">{{ text('출력 제한 (KB)', 'Output limit (KB)') }}</label>
            <input id="problem-output-limit" v-model.number="form.outputLimitKb" type="number" min="64" class="ui-input" />
          </div>
        </section>

        <section class="space-y-4">
          <div class="space-y-2">
            <label for="problem-statement" class="text-sm font-medium">
              {{ text('문제 설명', 'Statement') }}
              <span class="text-destructive" aria-hidden="true">*</span>
            </label>
            <MarkdownEditorField
              id="problem-statement"
              v-model="form.statementMd"
              min-height-class="min-h-[220px]"
              :upload-image="uploadImage"
              enable-math
              required
            />
          </div>

          <div class="grid gap-4 md:grid-cols-2">
            <div class="space-y-2">
              <label for="problem-input" class="text-sm font-medium">{{ text('입력', 'Input') }}</label>
              <MarkdownEditorField
                id="problem-input"
                v-model="form.inputSpecMd"
                min-height-class="min-h-[160px]"
                :upload-image="uploadImage"
                enable-math
              />
            </div>

            <div class="space-y-2">
              <label for="problem-output" class="text-sm font-medium">
                {{ text('출력', 'Output') }}
                <span class="text-destructive" aria-hidden="true">*</span>
              </label>
              <MarkdownEditorField
                id="problem-output"
                v-model="form.outputSpecMd"
                min-height-class="min-h-[160px]"
                :upload-image="uploadImage"
                enable-math
                required
              />
            </div>
          </div>

          <div class="space-y-2">
            <label for="problem-constraint-md" class="text-sm font-medium">{{ text('제약 설명', 'Constraint description') }}</label>
            <MarkdownEditorField
              id="problem-constraint-md"
              v-model="form.constraintMd"
              min-height-class="min-h-[120px]"
              :upload-image="uploadImage"
              enable-math
            />
          </div>

          <div class="space-y-2">
            <label for="problem-constraints" class="text-sm font-medium">{{ text('제약 목록', 'Constraints') }}</label>
            <textarea
              id="problem-constraints"
              v-model="form.constraintsText"
              class="ui-textarea min-h-[120px]"
              :placeholder="text('한 줄에 하나씩 입력하세요.', 'Enter one item per line.')"
            />
          </div>

          <div class="space-y-2">
            <label for="problem-hint" class="text-sm font-medium">{{ text('힌트', 'Hint') }}</label>
            <MarkdownEditorField
              id="problem-hint"
              v-model="form.hintMd"
              min-height-class="min-h-[120px]"
              :upload-image="uploadImage"
              enable-math
            />
          </div>

          <div class="space-y-2">
            <label for="problem-source" class="text-sm font-medium">{{ text('출처', 'Source') }}</label>
            <textarea id="problem-source" v-model="form.source" class="ui-textarea min-h-[96px]" />
          </div>
        </section>

        <section class="space-y-4">
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-semibold">{{ text('입출력 예시', 'Examples') }}</h2>
            <button type="button" class="ui-button ui-button-outline ui-button-size-sm" @click="addExample">
              {{ text('예시 추가', 'Add example') }}
            </button>
          </div>

          <div class="space-y-4">
            <div v-for="(example, index) in form.examples" :key="index" class="rounded-lg border border-border p-4">
              <div class="mb-4 flex items-center justify-between">
                <h3 class="font-medium">{{ text('예시 {index}', 'Example {index}', { index: index + 1 }) }}</h3>
                <button type="button" class="text-sm text-destructive" @click="removeExample(index)">
                  {{ text('제거', 'Remove') }}
                </button>
              </div>

              <div class="grid gap-4 md:grid-cols-2">
                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('입력', 'Input') }}</label>
                  <textarea v-model="example.input" class="ui-textarea min-h-[120px]" />
                </div>

                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('출력', 'Output') }}</label>
                  <textarea v-model="example.output" class="ui-textarea min-h-[120px]" />
                </div>
              </div>

              <div class="mt-4 space-y-2">
                <label class="text-sm font-medium">{{ text('설명', 'Explanation') }}</label>
                <MarkdownEditorField
                  v-model="example.explanation"
                  min-height-class="min-h-[96px]"
                  :upload-image="uploadImage"
                  enable-math
                />
              </div>
            </div>
          </div>
        </section>

        <section>
          <div class="space-y-4">
            <div class="space-y-2">
              <label for="problem-tag-search" class="text-sm font-medium">{{ text('카테고리', 'Categories') }}</label>
              <input
                id="problem-tag-search"
                v-model="form.tagSearch"
                class="ui-input"
                :placeholder="text('카테고리 이름을 검색하세요.', 'Search category names.')"
                @keydown.enter.prevent.stop
              />
              <p class="text-xs text-muted-foreground">
                {{
                  text(
                    '문제를 출제할 때는 기존 카테고리만 검색해서 선택할 수 있습니다.',
                    'When authoring a problem, you can only search and select from existing categories.',
                  )
                }}
              </p>
            </div>

            <div v-if="selectedTags.length > 0" class="flex flex-wrap gap-2">
              <button
                v-for="tag in selectedTags"
                :key="`selected-${tag.id}`"
                type="button"
                class="ui-badge ui-badge-secondary gap-1.5"
                :aria-label="text('{name} 카테고리 제거', 'Remove {name} category', { name: tag.name })"
                @click="removeSelectedTag(tag.id)"
              >
                <span>{{ tag.name }}</span>
                <span aria-hidden="true">x</span>
              </button>
            </div>

            <div v-if="hasTagSearch && searchResults.length > 0" class="space-y-2">
              <button
                v-for="tag in searchResults"
                :key="tag.id"
                type="button"
                class="flex w-full items-center justify-between rounded-md border border-border bg-background px-3 py-2 text-left text-sm transition-colors hover:border-foreground/30 hover:bg-muted/40"
                @click="toggleTag(tag.id)"
              >
                <span>{{ tag.name }}</span>
                <span class="text-xs text-muted-foreground">{{ text('{count}문제', '{count} problems', { count: tag.problemCount ?? 0 }) }}</span>
              </button>
            </div>

            <div
              v-else
              class="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground"
            >
              {{
                hasTagSearch
                  ? text('검색 결과가 없습니다.', 'No categories matched your search.')
                  : text(
                      '카테고리 이름을 검색해 추가하세요.',
                      'Search for a category name to add it.',
                    )
              }}
            </div>
          </div>
        </section>

        <div class="flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button type="submit" class="ui-button ui-button-default ui-button-size-default" :disabled="submitting">
            {{ submitting ? text('저장 중...', 'Saving...') : submitLabel }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

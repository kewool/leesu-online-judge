<script setup lang="ts">
import MarkdownEditorField from '~/components/MarkdownEditorField.vue'

const { text } = useLocale()
const { user } = useSession()

type ProblemExample = {
  input: string
  output: string
  explanation?: string
}

type ProblemTagOption = {
  id: string
  slug: string
  name: string
  color: string
  problemCount?: number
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
    uploadImage?: ((file: File) => Promise<string>) | null
  }>(),
  {
    description: '',
    submitting: false,
    initialProblem: null,
    allowTitleEdit: true,
    errorMessage: '',
    uploadImage: null,
  },
)

const emit = defineEmits<{
  submit: [payload: Record<string, unknown>]
}>()

const isCreatingTag = ref(false)
const tagErrorMessage = ref('')

const { data: tagsData, refresh: refreshTags } = await useAsyncData(
  'problem-editor-tags',
  () => useApi<{ items: ProblemTagOption[] }>('/problem-tags?page=1&pageSize=200&sort=popular'),
)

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
  selectedTagSlugs: [] as string[],
  tagSearch: '',
  newTagName: '',
  examples: [{ input: '', output: '', explanation: '' }] as Array<ProblemExample>,
})

const isAdmin = computed(() => user.value?.role === 'ADMIN')
const tagOptions = computed(() => tagsData.value?.items ?? [])
const filteredTagOptions = computed(() => {
  const search = form.tagSearch.trim().toLowerCase()
  if (!search) {
    return tagOptions.value
  }

  return tagOptions.value.filter((tag) => {
    const name = tag.name.toLowerCase()
    const slug = tag.slug.toLowerCase()
    return name.includes(search) || slug.includes(search)
  })
})
const selectedTags = computed(() => {
  const selected = new Set(form.selectedTagSlugs)
  return tagOptions.value.filter((tag) => selected.has(tag.slug))
})

function makeEmptyExample(): ProblemExample {
  return { input: '', output: '', explanation: '' }
}

function slugifyTag(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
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
  form.selectedTagSlugs = Array.isArray(problem?.tags)
    ? problem.tags
        .map((tag: any) => slugifyTag(tag?.slug ?? tag?.name ?? tag))
        .filter(Boolean)
    : Array.isArray(problem?.categories)
      ? problem.categories.map((tag: string) => slugifyTag(tag)).filter(Boolean)
      : []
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

function toggleTag(slug: string) {
  const index = form.selectedTagSlugs.indexOf(slug)
  if (index >= 0) {
    form.selectedTagSlugs.splice(index, 1)
    return
  }

  form.selectedTagSlugs.push(slug)
}

function removeSelectedTag(slug: string) {
  const index = form.selectedTagSlugs.indexOf(slug)
  if (index >= 0) {
    form.selectedTagSlugs.splice(index, 1)
  }
}

async function createTag() {
  const name = form.newTagName.trim()
  if (!isAdmin.value || !name || isCreatingTag.value) {
    return
  }

  tagErrorMessage.value = ''
  isCreatingTag.value = true

  try {
    const response = await useApi<{ tag: ProblemTagOption }>('/problem-tags', {
      method: 'POST',
      body: { name },
    })

    await refreshTags()
    if (!form.selectedTagSlugs.includes(response.tag.slug)) {
      form.selectedTagSlugs.push(response.tag.slug)
    }
    form.newTagName = ''
  } catch (error: any) {
    tagErrorMessage.value =
      error?.data?.message ??
      text('태그를 추가하지 못했습니다.', 'Failed to create the tag.')
  } finally {
    isCreatingTag.value = false
  }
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
    tags: [...new Set(form.selectedTagSlugs)],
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
            <label for="problem-title" class="text-sm font-medium">{{ text('문제 제목', 'Problem title') }}</label>
            <input
              id="problem-title"
              v-model="form.title"
              class="ui-input"
              :readonly="!allowTitleEdit"
              :disabled="!allowTitleEdit"
              :required="allowTitleEdit"
            />
            <p v-if="!allowTitleEdit" class="text-xs text-muted-foreground">
              {{ text('문제 제목은 생성 이후 수정할 수 없습니다.', 'The problem title cannot be changed after creation.') }}
            </p>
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
            <label for="problem-statement" class="text-sm font-medium">{{ text('문제 설명', 'Statement') }}</label>
            <MarkdownEditorField
              id="problem-statement"
              v-model="form.statementMd"
              min-height-class="min-h-[220px]"
              :upload-image="uploadImage"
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
              />
            </div>

            <div class="space-y-2">
              <label for="problem-output" class="text-sm font-medium">{{ text('출력', 'Output') }}</label>
              <MarkdownEditorField
                id="problem-output"
                v-model="form.outputSpecMd"
                min-height-class="min-h-[160px]"
                :upload-image="uploadImage"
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
                />
              </div>
            </div>
          </div>
        </section>

        <section>
          <div class="space-y-4">
            <div class="space-y-2">
              <label for="problem-tag-search" class="text-sm font-medium">{{ text('태그', 'Tags') }}</label>
              <input
                id="problem-tag-search"
                v-model="form.tagSearch"
                class="ui-input"
                :placeholder="text('기존 태그를 검색하세요.', 'Search existing tags.')"
              />
              <p class="text-xs text-muted-foreground">
                {{ text('문제 태그는 기존 목록에서 선택합니다.', 'Problem tags are selected from the existing list.') }}
              </p>
            </div>

            <div v-if="selectedTags.length > 0" class="flex flex-wrap gap-2">
              <button
                v-for="tag in selectedTags"
                :key="`selected-${tag.slug}`"
                type="button"
                class="ui-badge ui-badge-secondary"
                @click="removeSelectedTag(tag.slug)"
              >
                {{ tag.name }} ×
              </button>
            </div>

            <div class="flex flex-wrap gap-2">
              <button
                v-for="tag in filteredTagOptions"
                :key="tag.id"
                type="button"
                :class="[
                  'ui-badge border px-3 py-1 text-xs transition-colors',
                  form.selectedTagSlugs.includes(tag.slug)
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-background text-foreground hover:border-foreground/30',
                ]"
                @click="toggleTag(tag.slug)"
              >
                {{ tag.name }}
              </button>
            </div>

            <div v-if="isAdmin" class="space-y-2 rounded-lg border border-border p-4">
              <div class="text-sm font-medium">{{ text('새 태그 추가', 'Add a new tag') }}</div>
              <div class="flex flex-col gap-3 sm:flex-row">
                <input
                  v-model="form.newTagName"
                  class="ui-input"
                  :placeholder="text('새 태그 이름', 'New tag name')"
                />
                <button
                  type="button"
                  class="ui-button ui-button-outline ui-button-size-default whitespace-nowrap"
                  :disabled="isCreatingTag || !form.newTagName.trim()"
                  @click="createTag"
                >
                  {{ isCreatingTag ? text('추가 중...', 'Adding...') : text('태그 추가', 'Add tag') }}
                </button>
              </div>
              <div v-if="tagErrorMessage" class="ui-alert ui-alert-destructive">
                {{ tagErrorMessage }}
              </div>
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

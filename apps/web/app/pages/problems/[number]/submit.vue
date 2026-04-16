<script setup lang="ts">
import { Play } from 'lucide-vue-next'
import { DEFAULT_LANGUAGE_KEY, getLanguageTemplate } from '~/composables/useLanguageCatalog'

definePageMeta({
  titleText: { ko: '코드 제출', en: 'Submit Code' },
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const {
  getTierClass,
  hasProblemTier,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi()

await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const [{ data: problemData }, { data: languagesData }] = await Promise.all([
  useAsyncData(
    () => `submit-problem-${String(route.params.number)}`,
    () => useApi<any>(`/problems/${route.params.number}`),
  ),
  useAsyncData('submit-languages', () => useApi<any>('/languages')),
])

const problem = computed(() => problemData.value?.problem)
const languages = computed(() => languagesData.value?.items ?? [])

const languageKey = ref(DEFAULT_LANGUAGE_KEY)
const sourceCode = ref(getLanguageTemplate(DEFAULT_LANGUAGE_KEY))
const isSubmitting = ref(false)
const result = ref<any>(null)
const initializedDefaultLanguage = ref(false)

watch(
  languages,
  (items) => {
    if (!items.length) return
    const preferredKey = user.value?.preferredLanguage || DEFAULT_LANGUAGE_KEY
    const initialKey = items.find((item: any) => item.key === preferredKey)?.key || items[0].key
    if (!initializedDefaultLanguage.value) {
      languageKey.value = initialKey
      sourceCode.value = getLanguageTemplate(initialKey)
      initializedDefaultLanguage.value = true
      return
    }
    if (!items.find((item: any) => item.key === languageKey.value)) {
      languageKey.value = initialKey
      sourceCode.value = getLanguageTemplate(initialKey)
    }
  },
  { immediate: true },
)

watch(languageKey, (value) => {
  if (!result.value) {
    sourceCode.value = getLanguageTemplate(value) || sourceCode.value
  }
})

async function pollSubmission(id: string) {
  for (let index = 0; index < 20; index += 1) {
    const detail = await useApi<any>(`/submissions/${id}`)
    const submission = detail.submission
    if (!['PENDING', 'RUNNING', 'QUEUED'].includes(submission.verdict)) {
      return submission
    }
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }

  const detail = await useApi<any>(`/submissions/${id}`)
  return detail.submission
}

async function submitCode() {
  if (!problem.value) return

  isSubmitting.value = true
  result.value = null

  try {
    const response = await useApi<any>('/submissions', {
      method: 'POST',
      body: {
        problemNumber: problem.value.number,
        sourceCode: sourceCode.value,
        languageKey: languageKey.value,
      },
    })

    result.value = await pollSubmission(response.submission.id)
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="problem" class="page-container">
      <NuxtLink
        :to="`/problems/${problem.number}`"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        {{ text('문제로 돌아가기', 'Back to problem') }}
      </NuxtLink>

      <div class="grid gap-6 lg:grid-cols-3">
        <div class="lg:col-span-1">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="mb-2 flex items-center gap-2">
                <span class="font-mono text-sm text-muted-foreground">#{{ problem.number }}</span>
              </div>
              <div class="flex items-start justify-between gap-3">
                <div class="ui-card-title">{{ problem.title }}</div>
                <span
                  v-if="hasProblemTier(problem.problemTier)"
                  :class="['ui-badge ui-badge-outline shrink-0', getTierClass(problem.problemTier)]"
                >
                  {{ problem.problemTier }}
                </span>
              </div>
              <div class="ui-card-description">
                {{ text('시간: {time} | 메모리: {memory}', 'Time: {time} | Memory: {memory}', { time: problem.timeLimit, memory: problem.memoryLimit }) }}
              </div>
            </div>
            <div class="ui-card-content">
              <h4 class="mb-2 font-medium">{{ text('문제 설명', 'Statement') }}</h4>
              <div
                class="ui-markdown line-clamp-6"
                v-html="useMarkdown(problem.summary || problem.description || problem.statementMd)"
              />
            </div>
          </div>
        </div>

        <div class="space-y-4 lg:col-span-2">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <select v-model="languageKey" class="ui-select w-full sm:w-40">
              <option v-for="language in languages" :key="language.key" :value="language.key">
                {{ language.label }}
              </option>
            </select>

            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              :disabled="isSubmitting"
              @click="submitCode"
            >
              <Play class="h-4 w-4" />
              {{ isSubmitting ? text('채점 중...', 'Judging...') : text('제출', 'Submit') }}
            </button>
          </div>

          <textarea
            v-model="sourceCode"
            class="ui-textarea min-h-[320px] resize-none font-mono text-sm md:min-h-[400px]"
            :placeholder="text('코드를 작성하세요...', 'Write your code...')"
          />

          <div v-if="result" class="ui-card">
            <div class="ui-card-header pb-2">
              <div class="ui-card-title flex items-center gap-2 text-lg">
                {{ text('결과:', 'Result:') }}
                <span
                  :class="[
                    'ui-badge ui-badge-outline',
                    getVerdictClass(result.status, result.verdict),
                  ]"
                >
                  {{ getVerdictLabel(result.status, result.verdict) }}
                </span>
              </div>
            </div>
            <div class="ui-card-content">
              <div class="flex flex-wrap gap-4 text-sm">
                <div>
                  <span class="text-muted-foreground">{{ text('언어:', 'Language:') }}</span>
                  <span class="font-mono">{{ getLanguageLabel(result.languageKey) }}</span>
                </div>
                <div>
                  <span class="text-muted-foreground">{{ text('실행 시간:', 'Runtime:') }}</span>
                  <span class="font-mono">{{ result.runtimeMs ? `${result.runtimeMs}ms` : '-' }}</span>
                </div>
                <div>
                  <span class="text-muted-foreground">{{ text('메모리:', 'Memory:') }}</span>
                  <span class="font-mono">
                    {{ result.memoryKb ? `${Math.round(result.memoryKb / 1024)}MB` : '-' }}
                  </span>
                </div>
              </div>
              <NuxtLink to="/submissions" class="ui-button ui-button-outline ui-button-size-sm mt-4">
                {{ text('제출 목록 보기', 'View submissions') }}
              </NuxtLink>
            </div>
          </div>
        </div>
      </div>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">{{ text('문제를 찾을 수 없습니다.', 'Problem not found.') }}</div>
    </main>
  </div>
</template>


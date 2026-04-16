<script setup lang="ts">
import { Clock, Database, MessageSquare, Save, StickyNote, Trash2 } from 'lucide-vue-next'

definePageMeta({
  titleText: { ko: '문제 상세', en: 'Problem' },
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

const route = useRoute()
const router = useRouter()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const {
  formatDate,
  formatSourceLength,
  getProblemVisibilityLabel,
  getTierClass,
  hasProblemTier,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi()

await fetchMe()

const problemNumber = computed(() => String(route.params.number))
const submissionsPage = ref(1)
const rankingPage = ref(1)
const discussionPage = ref(1)

watch(problemNumber, () => {
  submissionsPage.value = 1
  rankingPage.value = 1
  discussionPage.value = 1
})

const { data: problemData } = await useAsyncData(
  () => `problem-${problemNumber.value}`,
  () => useApi<any>(`/problems/${problemNumber.value}`),
)

const { data: submissionsData } = await useAsyncData(
  () => `problem-submissions-${problemNumber.value}-${submissionsPage.value}`,
  () => useApi<any>(`/submissions?page=${submissionsPage.value}&pageSize=10&problemNumber=${problemNumber.value}`),
  { watch: [problemNumber, submissionsPage] },
)

const { data: rankingData } = await useAsyncData(
  () => `problem-ranking-${problemNumber.value}-${rankingPage.value}`,
  () => useApi<any>(`/problems/${problemNumber.value}/ranking?page=${rankingPage.value}&pageSize=10`),
  { watch: [problemNumber, rankingPage] },
)

const { data: postsData } = await useAsyncData(
  () => `problem-posts-${problemNumber.value}-${discussionPage.value}`,
  () => useApi<any>(`/posts?page=${discussionPage.value}&pageSize=10&problemNumber=${problemNumber.value}`),
  { watch: [problemNumber, discussionPage] },
)

const noteBundle = user.value
  ? await useAsyncData(
      () => `problem-note-${problemNumber.value}`,
      () => useApi<any>(`/problems/${problemNumber.value}/note`),
    )
  : { data: ref(null), refresh: async () => undefined }

const problemTabs = ['description', 'submissions', 'shortcode', 'discussion', 'note'] as const
type ProblemTab = (typeof problemTabs)[number]

function normalizeProblemTab(value: unknown): ProblemTab {
  const tab = typeof value === 'string' ? value : ''
  if (!problemTabs.includes(tab as ProblemTab)) {
    return 'description'
  }

  if (tab === 'note' && !user.value) {
    return 'description'
  }

  return tab as ProblemTab
}

const activeTab = ref<ProblemTab>(normalizeProblemTab(route.query.tab))
const problem = computed(() => problemData.value?.problem)
const submissions = computed(() => submissionsData.value?.items ?? [])
const submissionsPagination = computed(
  () => submissionsData.value?.pagination ?? { page: 1, pageSize: 10, total: 0 },
)
const problemRankings = computed(() => rankingData.value?.items ?? [])
const rankingPagination = computed(
  () => rankingData.value?.pagination ?? { page: 1, pageSize: 10, total: 0 },
)
const discussions = computed(() => postsData.value?.items ?? [])
const discussionsPagination = computed(
  () => postsData.value?.pagination ?? { page: 1, pageSize: 10, total: 0 },
)
const examples = computed(() => problem.value?.examples ?? [])
const shortCodeEntries = computed(() => problem.value?.shortCodeEntries ?? [])
const shortCodeByLanguage = computed(() => problem.value?.shortCodeByLanguage ?? [])
const showDifficultyVote = computed(
  () => !!user.value && !!problem.value?.canVoteDifficulty,
)
const canSubmit = computed(
  () =>
    problem.value?.judgeDataStatus === 'READY' &&
    (problem.value?.visibility === 'PUBLIC' || problem.value?.canEdit),
)
const submitButtonLabel = computed(() =>
  problem.value?.canEdit && problem.value?.visibility !== 'PUBLIC'
    ? text('검증 제출', 'Verification submission')
    : text('코드 제출', 'Submit code'),
)

const noteContent = ref('')
const noteSaved = ref(true)
const noteBusy = ref(false)

watchEffect(() => {
  noteContent.value = noteBundle.data.value?.note?.contentMd ?? ''
  noteSaved.value = true
})

const statementHtml = computed(() => useMarkdown(problem.value?.description ?? problem.value?.statementMd ?? ''))
const inputHtml = computed(() => useMarkdown(problem.value?.inputDescription ?? problem.value?.inputSpecMd ?? ''))
const outputHtml = computed(() => useMarkdown(problem.value?.outputDescription ?? problem.value?.outputSpecMd ?? ''))
const constraintHtml = computed(() => useMarkdown(problem.value?.constraintMd ?? ''))

watch(
  () => route.query.tab,
  (tab) => {
    const normalized = normalizeProblemTab(tab)
    if (activeTab.value !== normalized) {
      activeTab.value = normalized
    }
  },
  { immediate: true },
)

watch(activeTab, async (tab) => {
  const current = typeof route.query.tab === 'string' ? route.query.tab : undefined
  if (current === tab) {
    return
  }

  await router.replace({
    query: {
      ...route.query,
      tab,
    },
  })
})

function handleDifficultyVoteUpdated(updatedProblem: any) {
  problemData.value = {
    problem: updatedProblem,
  }
}

async function saveNote() {
  if (!user.value || !problem.value) return
  noteBusy.value = true

  try {
    await useApi(`/problems/${problem.value.number}/note`, {
      method: 'PATCH',
      body: {
        contentMd: noteContent.value,
      },
    })
    await noteBundle.refresh()
    noteSaved.value = true
  } finally {
    noteBusy.value = false
  }
}

async function deleteNote() {
  if (!user.value || !problem.value) return
  noteBusy.value = true

  try {
    await useApi(`/problems/${problem.value.number}/note`, {
      method: 'DELETE',
    })
    await noteBundle.refresh()
    noteContent.value = ''
    noteSaved.value = true
  } finally {
    noteBusy.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="problem" class="page-container">
      <NuxtLink
        to="/problems"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        {{ text('문제 목록으로 돌아가기', 'Back to problems') }}
      </NuxtLink>

      <div class="mb-8">
        <div class="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="mb-2 flex flex-wrap items-center gap-3">
              <span class="font-mono text-muted-foreground">#{{ problem.number }}</span>
              <span class="ui-badge ui-badge-secondary">{{ getProblemVisibilityLabel(problem.visibility) }}</span>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <h1 class="text-2xl font-bold">{{ problem.title }}</h1>
              <span
                v-if="hasProblemTier(problem.problemTier)"
                :class="['ui-badge ui-badge-outline shrink-0 self-center', getTierClass(problem.problemTier)]"
              >
                {{ problem.problemTier }}
              </span>
            </div>
            <div v-if="problem.createdBy" class="mt-2 text-sm text-muted-foreground">
              {{ text('작성자', 'Author') }}
              <NuxtLink :to="`/profile/${problem.createdBy.handle}`" class="hover:underline">
                {{ problem.createdBy.displayName }}
              </NuxtLink>
            </div>
          </div>

          <div class="flex flex-col gap-2 sm:flex-row">
            <NuxtLink
              v-if="problem.canEdit"
              :to="`/problems/${problem.number}/judge-data`"
              class="ui-button ui-button-outline ui-button-size-default"
            >
              {{ text('채점 데이터', 'Judge data') }}
            </NuxtLink>
            <NuxtLink
              v-if="problem.canEdit"
              :to="`/problems/${problem.number}/edit`"
              class="ui-button ui-button-outline ui-button-size-default"
            >
              {{ text('문제 수정', 'Edit problem') }}
            </NuxtLink>
            <NuxtLink
              v-if="user && canSubmit"
              :to="`/problems/${problem.number}/submit`"
              class="ui-button ui-button-default ui-button-size-default"
            >
              {{ submitButtonLabel }}
            </NuxtLink>
            <NuxtLink
              v-else-if="!user && canSubmit"
              to="/login"
              class="ui-button ui-button-default ui-button-size-default"
            >
              {{ text('로그인 후 제출', 'Log in to submit') }}
            </NuxtLink>
          </div>
        </div>

        <div v-if="problem.canEdit && problem.judgeDataStatus !== 'READY'" class="mb-4 ui-alert">
          {{ text('채점 데이터를 저장한 뒤 공개할 수 있습니다.', 'You can publish this problem after saving judge data.') }}
        </div>
        <div
          v-else-if="problem.canEdit && problem.verificationStatus !== 'VERIFIED'"
          class="mb-4 ui-alert"
        >
          {{ text('정답 제출을 통과해야 공개할 수 있습니다.', 'You can publish this problem after an accepted verification submission.') }}
        </div>

        <div class="mb-4 flex flex-wrap gap-2">
          <span
            v-for="tag in problem.tags"
            :key="tag.slug"
            class="ui-badge ui-badge-secondary"
          >
            {{ tag.name }}
          </span>
        </div>

        <div class="flex flex-wrap gap-6 text-sm text-muted-foreground">
          <div class="flex items-center gap-2">
            <Clock class="h-4 w-4" />
            <span>{{ text('시간 제한: {time}', 'Time limit: {time}', { time: problem.timeLimit }) }}</span>
          </div>
          <div class="flex items-center gap-2">
            <Database class="h-4 w-4" />
            <span>{{ text('메모리 제한: {memory}', 'Memory limit: {memory}', { memory: problem.memoryLimit }) }}</span>
          </div>
          <div>
            {{ text('정답 비율:', 'Acceptance rate:') }}
            {{
              problem.submissionCount > 0
                ? `${((problem.acceptedCount / problem.submissionCount) * 100).toFixed(1)}% (${problem.acceptedCount}/${problem.submissionCount})`
                : '0.0%'
            }}
          </div>
          <div>
            {{ text('숏코딩:', 'Shortest code:') }}
            {{ formatSourceLength(problem.shortCodeLength) }}
          </div>
        </div>
      </div>

      <div v-if="showDifficultyVote" class="mb-8">
        <ProblemDifficultyVote
          :problem-number="problem.number"
          :current-tier="problem.problemTier"
          :vote-count="problem.difficultyVoteCount ?? 0"
          :initial-vote="problem.viewerDifficultyVote"
          :can-vote="problem.canVoteDifficulty"
          :max-vote-index="problem.difficultyVoteMaxTierIndex"
          @updated="handleDifficultyVoteUpdated"
        />
      </div>

      <div class="mb-6 flex flex-wrap gap-2">
        <div class="ui-tabs-list">
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'description' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'description'"
          >
            {{ text('문제 설명', 'Statement') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'submissions' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'submissions'"
          >
            {{ text('제출 현황', 'Submissions') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'shortcode' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'shortcode'"
          >
            {{ text('숏코딩', 'Short code') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'discussion' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'discussion'"
          >
            {{ text('토론', 'Discussion') }}
          </button>
          <button
            v-if="user"
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'note' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'note'"
          >
            <StickyNote class="h-4 w-4" />
            {{ text('내 메모', 'My notes') }}
          </button>
        </div>
      </div>

      <div v-if="activeTab === 'description'" class="space-y-8">
        <section>
          <h2 class="mb-4 text-lg font-semibold">{{ text('문제 설명', 'Statement') }}</h2>
          <div class="ui-markdown" v-html="statementHtml" />
        </section>

        <section class="grid gap-6 md:grid-cols-2">
          <div>
            <h3 class="mb-2 font-semibold">{{ text('입력', 'Input') }}</h3>
            <div class="ui-markdown bg-muted p-4" v-html="inputHtml" />
          </div>
          <div>
            <h3 class="mb-2 font-semibold">{{ text('출력', 'Output') }}</h3>
            <div class="ui-markdown bg-muted p-4" v-html="outputHtml" />
          </div>
        </section>

        <section>
          <h2 class="mb-4 text-lg font-semibold">{{ text('예시', 'Examples') }}</h2>
          <div v-if="examples.length === 0" class="ui-empty">{{ text('등록된 예시가 없습니다.', 'No examples have been added.') }}</div>
          <div v-else class="space-y-4">
            <div
              v-for="(example, index) in examples"
              :key="`${problem.id}-example-${index}`"
              class="border border-border"
            >
              <div class="border-b border-border bg-muted/50 px-4 py-2">
                <span class="font-medium">{{ text('예시 {index}', 'Example {index}', { index: index + 1 }) }}</span>
              </div>
              <div class="grid divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0">
                <div class="p-4">
                  <h4 class="mb-2 text-sm font-medium text-muted-foreground">{{ text('입력', 'Input') }}</h4>
                  <pre class="overflow-x-auto bg-muted p-3 text-sm">{{ example.input || text('(없음)', '(none)') }}</pre>
                </div>
                <div class="p-4">
                  <h4 class="mb-2 text-sm font-medium text-muted-foreground">{{ text('출력', 'Output') }}</h4>
                  <pre class="overflow-x-auto bg-muted p-3 text-sm">{{ example.output }}</pre>
                </div>
              </div>
              <div
                v-if="example.explanation"
                class="ui-markdown border-t border-border p-4 text-sm text-muted-foreground"
                v-html="useMarkdown(example.explanation)"
              >
              </div>
            </div>
          </div>
        </section>

        <section v-if="problem.constraints?.length || problem.constraintMd">
          <h2 class="mb-4 text-lg font-semibold">{{ text('제약 조건', 'Constraints') }}</h2>
          <div v-if="problem.constraints?.length" class="space-y-2">
            <div
              v-for="constraint in problem.constraints"
              :key="constraint"
              class="rounded-md border border-border bg-muted/40 px-4 py-3 text-sm"
            >
              {{ constraint }}
            </div>
          </div>
          <div v-else class="ui-markdown" v-html="constraintHtml" />
        </section>
      </div>

      <div v-else-if="activeTab === 'submissions'">
        <div v-if="submissions.length === 0" class="ui-empty">{{ text('아직 제출 기록이 없습니다.', 'There are no submissions yet.') }}</div>
        <div v-else class="overflow-x-auto border border-border">
          <table class="w-full caption-bottom text-sm">
            <thead>
              <tr class="border-b">
                <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('사용자', 'User') }}</th>
                <th class="hidden h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground sm:table-cell">{{ text('언어', 'Language') }}</th>
                <th class="h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('결과', 'Result') }}</th>
                <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">{{ text('실행 시간', 'Runtime') }}</th>
                <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell">{{ text('메모리', 'Memory') }}</th>
                <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell">{{ text('코드 길이', 'Code length') }}</th>
                <th class="hidden h-12 w-40 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">{{ text('제출 시각', 'Submitted at') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="submission in submissions"
                :key="submission.id"
                class="border-b transition-colors hover:bg-muted/50"
              >
                <td class="p-4 align-middle">
                  <span class="font-medium">{{ submission.user.displayName }}</span>
                </td>
                <td class="hidden p-4 align-middle sm:table-cell">
                  <span class="ui-badge ui-badge-secondary">
                    {{ getLanguageLabel(submission.languageKey) }}
                  </span>
                </td>
                <td class="p-4 align-middle">
                  <NuxtLink :to="`/submissions/${submission.id}`" class="inline-flex">
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getVerdictClass(submission.status, submission.verdict),
                      ]"
                    >
                      {{ getVerdictLabel(submission.status, submission.verdict) }}
                    </span>
                  </NuxtLink>
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground md:table-cell">
                  {{ submission.runtimeMs ? `${submission.runtimeMs}ms` : '-' }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                  {{ submission.memoryKb ? `${Math.round(submission.memoryKb / 1024)}MB` : '-' }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                  {{ formatSourceLength(submission.sourceLength) }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle text-sm text-muted-foreground md:table-cell">
                  {{ formatDate(submission.submittedAt) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationControls
          v-model:page="submissionsPage"
          :page-size="submissionsPagination.pageSize"
          :total="submissionsPagination.total"
        />
      </div>

      <div v-else-if="activeTab === 'shortcode'" class="space-y-6">
        <div v-if="shortCodeEntries.length === 0" class="ui-empty">
          {{ text('아직 정답 제출이 없어 숏코딩 기록이 없습니다.', 'There are no accepted submissions for short code yet.') }}
        </div>
        <template v-else>
          <div class="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div class="ui-card">
              <div class="ui-card-header">
                <div class="ui-card-title">{{ text('최단 코드 기록', 'Shortest code record') }}</div>
                <div class="ui-card-description">
                  {{ text('가장 짧은 정답 제출 기준입니다.', 'Based on the shortest accepted submission.') }}
                </div>
              </div>
              <div class="ui-card-content">
                <div class="flex flex-wrap items-center gap-3">
                  <span class="text-3xl font-bold">{{ formatSourceLength(shortCodeEntries[0]?.sourceLength) }}</span>
                  <span class="ui-badge ui-badge-secondary">
                    {{ getLanguageLabel(shortCodeEntries[0]?.languageKey) }}
                  </span>
                </div>
                <div class="mt-3 text-sm text-muted-foreground">
                  <NuxtLink
                    :to="`/profile/${shortCodeEntries[0]?.user.handle}`"
                    class="font-medium text-foreground hover:underline"
                  >
                    {{ shortCodeEntries[0]?.user.displayName }}
                  </NuxtLink>
                  · {{ formatDate(shortCodeEntries[0]?.submittedAt) }}
                </div>
              </div>
            </div>

            <div class="ui-card">
              <div class="ui-card-header">
                <div class="ui-card-title">{{ text('언어별 최단 기록', 'Best by language') }}</div>
              </div>
              <div class="ui-card-content">
                <div class="space-y-3">
                  <div
                    v-for="entry in shortCodeByLanguage"
                    :key="entry.languageKey"
                    class="flex items-center justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0"
                  >
                    <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(entry.languageKey) }}</span>
                    <span class="font-mono text-sm text-muted-foreground">
                      {{ formatSourceLength(entry.sourceLength) }}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="space-y-3">
            <div>
              <h3 class="text-lg font-semibold">{{ text('숏코딩 랭킹', 'Short code ranking') }}</h3>
              <p class="text-sm text-muted-foreground">
                {{ text('사용자별 최단 정답 기준입니다.', 'Based on each user’s shortest accepted submission.') }}
              </p>
            </div>
          </div>

          <div v-if="problemRankings.length === 0" class="ui-empty">
            {{ text('아직 정답자가 없습니다.', 'There are no accepted users yet.') }}
          </div>
          <div v-else class="overflow-x-auto border border-border">
            <table class="w-full caption-bottom text-sm">
              <thead>
                <tr class="border-b">
                  <th class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">#</th>
                  <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('사용자', 'User') }}</th>
                  <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('언어', 'Language') }}</th>
                  <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">{{ text('실행 시간', 'Runtime') }}</th>
                  <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell">{{ text('메모리', 'Memory') }}</th>
                  <th class="h-12 w-28 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('코드 길이', 'Code length') }}</th>
                  <th class="hidden h-12 w-40 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">{{ text('정답 시각', 'Solved at') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="entry in problemRankings"
                  :key="entry.id"
                  class="border-b transition-colors hover:bg-muted/50"
                >
                  <td class="p-4 align-middle font-mono text-sm text-muted-foreground">{{ entry.rank }}</td>
                  <td class="p-4 align-middle">
                    <NuxtLink :to="`/profile/${entry.user.handle}`" class="font-medium hover:underline">
                      {{ entry.user.displayName }}
                    </NuxtLink>
                  </td>
                  <td class="p-4 align-middle">
                    <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(entry.languageKey) }}</span>
                  </td>
                  <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground md:table-cell">
                    {{ entry.runtimeMs ? `${entry.runtimeMs}ms` : '-' }}
                  </td>
                  <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                    {{ entry.memoryKb ? `${Math.round(entry.memoryKb / 1024)}MB` : '-' }}
                  </td>
                  <td class="p-4 text-right align-middle font-mono text-sm">
                    {{ formatSourceLength(entry.sourceLength) }}
                  </td>
                  <td class="hidden whitespace-nowrap p-4 text-right align-middle text-sm text-muted-foreground md:table-cell">
                    {{ formatDate(entry.submittedAt) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <PaginationControls
            v-model:page="rankingPage"
            :page-size="rankingPagination.pageSize"
            :total="rankingPagination.total"
          />
        </template>
      </div>

      <div v-else-if="activeTab === 'discussion'">
        <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 class="font-semibold">{{ text('토론', 'Discussion') }}</h3>
          <NuxtLink
            v-if="user"
            :to="`/board/new?problemNumber=${problem.number}&from=problem-discussion`"
            class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
          >
            <MessageSquare class="h-4 w-4" />
            {{ text('글 작성', 'Write post') }}
          </NuxtLink>
        </div>
        <div v-if="discussions.length === 0" class="ui-empty">
          {{ text('아직 등록된 토론이 없습니다.', 'There are no discussion posts yet.') }}
        </div>
        <div v-else class="divide-y divide-border border border-border">
          <NuxtLink
            v-for="post in discussions"
            :key="post.id"
            :to="`/board/${post.id}`"
            class="block p-4 transition-colors hover:bg-muted/50"
          >
            <h4 class="mb-1 font-medium">{{ post.title }}</h4>
            <div class="text-sm text-muted-foreground">
              {{ post.author.displayName }} · {{ text('댓글 {count}', '{count} comments', { count: post.commentCount }) }}
            </div>
          </NuxtLink>
        </div>
        <PaginationControls
          v-model:page="discussionPage"
          :page-size="discussionsPagination.pageSize"
          :total="discussionsPagination.total"
        />
      </div>

      <div v-else-if="user">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <StickyNote class="h-5 w-5" />
              {{ text('내 메모', 'My notes') }}
            </div>
            <div class="ui-card-description">{{ text('본인만 볼 수 있습니다.', 'Only you can see this.') }}</div>
          </div>
          <div class="ui-card-content space-y-4">
            <textarea
              v-model="noteContent"
              :placeholder="text('아이디어나 풀이 메모를 적어 두세요.', 'Write down ideas or solution notes.')"
              class="ui-textarea min-h-[200px] font-mono text-sm"
              @input="noteSaved = false"
            />
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="text-sm text-muted-foreground">
                {{
                  noteBundle.data.value?.note?.updatedAt
                    ? text('최근 저장 {date}', 'Last saved {date}', { date: formatDate(noteBundle.data.value.note.updatedAt) })
                    : text('아직 저장한 메모가 없습니다.', 'You have not saved a note yet.')
                }}
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  v-if="noteContent"
                  type="button"
                  class="ui-button ui-button-outline ui-button-size-sm text-destructive hover:text-destructive"
                  :disabled="noteBusy"
                  @click="deleteNote"
                >
                  <Trash2 class="h-4 w-4" />
                  {{ text('삭제', 'Delete') }}
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-sm"
                  :disabled="noteBusy"
                  @click="saveNote"
                >
                  <Save class="h-4 w-4" />
                  {{
                    noteBusy
                      ? text('저장 중...', 'Saving...')
                      : noteSaved
                        ? text('저장됨', 'Saved')
                        : text('저장', 'Save')
                  }}
                </button>
              </div>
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

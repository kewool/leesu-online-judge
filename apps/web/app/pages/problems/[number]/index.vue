<script setup lang="ts">
import { Bookmark, Clock, Database, MessageSquare, Save, StickyNote, Trash2 } from 'lucide-vue-next'

definePageMeta({
  titleText: { ko: '문제 상세', en: 'Problem' },
  alias: ['/ai-ml/problems/:number'],
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

const route = useRoute()
const router = useRouter()
const { user, loaded } = useSession()
const { text } = useLocale()
const {
  formatDate,
  formatDateTime,
  formatSourceLength,
  getProblemVisibilityLabel,
  getTierClass,
  hasProblemTier,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi()
const { getProblemDisplayNumber, getProblemPath } = useProblemNavigation()

const problemNumber = computed(() => String(route.params.number))
const isAiMlProblemRoute = computed(() => route.path.startsWith('/ai-ml/problems/'))
const problemListStorageKey = computed(() =>
  isAiMlProblemRoute.value
    ? 'loj:last-problem-list:AI_ML'
    : 'loj:last-problem-list:ALGORITHM',
)
const problemDetailEndpoint = computed(() =>
  isAiMlProblemRoute.value
    ? `/problems/track/AI_ML/${problemNumber.value}`
    : `/problems/track/ALGORITHM/${problemNumber.value}`,
)
const loginRedirectPath = computed(() => buildLoginRedirectPath(route.fullPath))
const submissionsPage = ref(1)
const mySubmissionsPage = ref(1)
const shortCodePage = ref(1)
const solvedPage = ref(1)
const discussionPage = ref(1)
const shortCodeLanguageKey = ref(getPreferredLanguageKey())
const solvedLanguageKey = ref(getPreferredLanguageKey())
const solvedSort = ref('time')
const bookmarkBusy = ref(false)
const refreshingProblemPermissions = ref(false)
const pendingProblemPermissionRefresh = ref(false)
const recoveringProblem = ref(false)
const problemRecoveryAttempted = ref(false)
const lastViewerProblemRefreshKey = ref('')
const viewerCacheKey = computed(() =>
  user.value
    ? `${user.value.id}:${user.value.role}`
    : loaded.value
      ? 'guest'
      : 'pending',
)

watch(problemNumber, () => {
  submissionsPage.value = 1
  mySubmissionsPage.value = 1
  shortCodePage.value = 1
  solvedPage.value = 1
  discussionPage.value = 1
  shortCodeLanguageKey.value = getPreferredLanguageKey()
  solvedLanguageKey.value = getPreferredLanguageKey()
  solvedSort.value = 'time'
  recoveringProblem.value = false
  problemRecoveryAttempted.value = false
  lastViewerProblemRefreshKey.value = ''
})

watch(shortCodeLanguageKey, () => {
  shortCodePage.value = 1
})

watch(solvedLanguageKey, () => {
  solvedPage.value = 1
})

watch(solvedSort, () => {
  solvedPage.value = 1
})

watch(
  () => user.value?.preferredLanguage,
  (preferredLanguage) => {
    if (shortCodeLanguageKey.value === 'all' && preferredLanguage) {
      shortCodeLanguageKey.value = preferredLanguage
    }
    if (solvedLanguageKey.value === 'all' && preferredLanguage) {
      solvedLanguageKey.value = preferredLanguage
    }
  },
)

const submissionsQuery = computed(() => {
  const params = new URLSearchParams({
    page: String(submissionsPage.value),
    pageSize: '10',
    problemNumber: effectiveProblemNumber.value,
  })
  return params.toString()
})

const mySubmissionsQuery = computed(() => {
  const params = new URLSearchParams({
    page: String(mySubmissionsPage.value),
    pageSize: '10',
    problemNumber: effectiveProblemNumber.value,
    mine: 'true',
  })
  return params.toString()
})

const shortCodeQuery = computed(() => {
  const params = new URLSearchParams({
    page: String(shortCodePage.value),
    pageSize: '10',
  })

  if (shortCodeLanguageKey.value !== 'all') {
    params.set('languageKey', shortCodeLanguageKey.value)
  }

  return params.toString()
})

const solvedQuery = computed(() => {
  const params = new URLSearchParams({
    page: String(solvedPage.value),
    pageSize: '10',
  })

  if (solvedLanguageKey.value !== 'all') {
    params.set('languageKey', solvedLanguageKey.value)
  }

  if (solvedSort.value !== 'time') {
    params.set('sort', solvedSort.value)
  }

  return params.toString()
})

const { data: problemData } = await useAsyncData(
  'problem-detail',
  () => useApi<any>(problemDetailEndpoint.value),
  { watch: [problemDetailEndpoint, viewerCacheKey] },
)
const { data: languagesData, execute: loadLanguages } = await useLazyAsyncData(
  'problem-detail-languages',
  () => useApi<{ items: Array<{ key: string; label: string }> }>('/languages'),
  { immediate: false },
)

if (import.meta.client) {
  watch(
    problemDetailEndpoint,
    () => {
      problemData.value = null
    },
    { flush: 'sync' },
  )
}

const problemTabs = ['description', 'submissions', 'my-submissions', 'solved', 'shortcode', 'discussion', 'note'] as const
type ProblemTab = (typeof problemTabs)[number]

function normalizeProblemTab(value: unknown): ProblemTab {
  const tab = typeof value === 'string' ? value : ''
  if (!problemTabs.includes(tab as ProblemTab)) {
    return 'description'
  }

  if (tab === 'note' && !user.value) {
    return 'description'
  }

  if (tab === 'my-submissions' && !user.value) {
    return 'description'
  }

  return tab as ProblemTab
}

const activeTab = ref<ProblemTab>(normalizeProblemTab(route.query.tab))
const emptyPagination = { page: 1, pageSize: 10, total: 0 }
const submissionsData = ref<any | null>(null)
const mySubmissionsData = ref<any | null>(null)
const shortCodeRankingData = ref<any | null>(null)
const solvedUsersData = ref<any | null>(null)
const postsData = ref<any | null>(null)
const noteData = ref<any | null>(null)
const submissionsLoading = ref(false)
const mySubmissionsLoading = ref(false)
const shortCodeLoading = ref(false)
const solvedLoading = ref(false)
const discussionsLoading = ref(false)
const noteLoading = ref(false)
let submissionsLoadSeq = 0
let mySubmissionsLoadSeq = 0
let shortCodeLoadSeq = 0
let solvedLoadSeq = 0
let discussionsLoadSeq = 0
let noteLoadSeq = 0
const problem = computed(() => problemData.value?.problem)
const effectiveProblemNumber = computed(() => String(problem.value?.number ?? problemNumber.value))
const problemNumberLabel = computed(() =>
  problem.value ? `#${getProblemDisplayNumber(problem.value)}` : `#${problemNumber.value}`,
)
const problemBasePath = computed(() => {
  if (!problem.value) {
    return isAiMlProblemRoute.value
      ? `/ai-ml/problems/${problemNumber.value}`
      : `/problems/${problemNumber.value}`
  }

  return getProblemPath(problem.value)
})
const submissions = computed(() => submissionsData.value?.items ?? [])
const submissionsPagination = computed(
  () => submissionsData.value?.pagination ?? emptyPagination,
)
const mySubmissions = computed(() => mySubmissionsData.value?.items ?? [])
const mySubmissionsPagination = computed(
  () => mySubmissionsData.value?.pagination ?? emptyPagination,
)
const shortCodeRankings = computed(() => shortCodeRankingData.value?.items ?? [])
const shortCodePagination = computed(
  () => shortCodeRankingData.value?.pagination ?? emptyPagination,
)
const solvedUsers = computed(() => solvedUsersData.value?.items ?? [])
const solvedPagination = computed(
  () => solvedUsersData.value?.pagination ?? emptyPagination,
)
const discussions = computed(() => postsData.value?.items ?? [])
const discussionsPagination = computed(
  () => postsData.value?.pagination ?? emptyPagination,
)
const examples = computed(() => problem.value?.examples ?? [])
function getPreferredLanguageKey() {
  return user.value?.preferredLanguage || 'all'
}

const languageOptions = computed(() => {
  const languages = (languagesData.value?.items ?? []).map((language) => ({
    key: language.key,
    label: language.label,
  }))
  const preferredLanguageKey = getPreferredLanguageKey()
  const preferredLanguage = languages.find(
    (language) => language.key === preferredLanguageKey,
  )
  const restLanguages = preferredLanguage
    ? languages.filter((language) => language.key !== preferredLanguage.key)
    : languages

  return [
    { key: 'all', label: text('전체 언어', 'All languages') },
    ...(preferredLanguage ? [preferredLanguage] : []),
    ...restLanguages,
  ]
})
const solvedSortOptions = computed(() => [
  { value: 'time', label: text('실행 시간순', 'Runtime') },
  { value: 'memory', label: text('메모리순', 'Memory') },
  { value: 'submitted_at', label: text('정답 시각순', 'Solved time') },
] as const)
const showDifficultyVote = computed(() => !!problem.value)
const isOwnPublishedProblem = computed(
  () =>
    !!user.value &&
    !!problem.value &&
    problem.value.visibility === 'PUBLIC' &&
    problem.value.createdBy?.id === user.value.id,
)
const shouldBeAbleToEdit = computed(
  () =>
    !!user.value &&
    !!problem.value &&
    (problem.value.createdBy?.id === user.value.id ||
      problem.value.createdBy?.handle === user.value.handle ||
      user.value.role === 'ADMIN' ||
      user.value.role === 'MODERATOR'),
)
const canEditProblem = computed(() => !!problem.value?.canEdit || shouldBeAbleToEdit.value)
const canSubmit = computed(
  () =>
    problem.value?.judgeDataStatus === 'READY' &&
    ((problem.value?.visibility === 'PUBLIC' && !isOwnPublishedProblem.value) ||
      (problem.value?.visibility !== 'PUBLIC' && canEditProblem.value)),
)
function canViewSubmissionDetail(submission: any) {
  return submission?.canViewDetail === true
}
const submitButtonLabel = computed(() =>
  canEditProblem.value && problem.value?.visibility !== 'PUBLIC'
    ? text('검증 제출', 'Verification submission')
    : text('코드 제출', 'Submit code'),
)

const noteContent = ref('')
const noteSaved = ref(true)
const noteBusy = ref(false)

watchEffect(() => {
  noteContent.value = noteData.value?.note?.contentMd ?? ''
  noteSaved.value = true
})

const statementHtml = computed(() =>
  useMarkdown(problem.value?.description ?? problem.value?.statementMd ?? '', { math: true }),
)
const inputHtml = computed(() =>
  useMarkdown(problem.value?.inputDescription ?? problem.value?.inputSpecMd ?? '', { math: true }),
)
const outputHtml = computed(() =>
  useMarkdown(problem.value?.outputDescription ?? problem.value?.outputSpecMd ?? '', { math: true }),
)
const hasInputDescription = computed(() =>
  !!(problem.value?.inputDescription ?? problem.value?.inputSpecMd ?? '').trim(),
)
const hasOutputDescription = computed(() =>
  !!(problem.value?.outputDescription ?? problem.value?.outputSpecMd ?? '').trim(),
)
const constraintHtml = computed(() => useMarkdown(problem.value?.constraintMd ?? '', { math: true }))

async function reloadProblem() {
  problemData.value = await useApi<any>(problemDetailEndpoint.value)
}

async function recoverProblemIfMissing() {
  if (
    import.meta.server ||
    problem.value ||
    recoveringProblem.value ||
    problemRecoveryAttempted.value
  ) {
    return
  }

  recoveringProblem.value = true
  problemRecoveryAttempted.value = true

  try {
    await reloadProblem()
  } catch {
    // Keep the current not-found state if the client retry also fails.
  } finally {
    recoveringProblem.value = false
  }
}

function resetLazyTabData() {
  submissionsData.value = null
  mySubmissionsData.value = null
  shortCodeRankingData.value = null
  solvedUsersData.value = null
  postsData.value = null
  noteData.value = null
}

async function loadSubmissions() {
  const seq = ++submissionsLoadSeq
  submissionsLoading.value = true
  try {
    const response = await useApi<any>(`/submissions?${submissionsQuery.value}`)
    if (seq === submissionsLoadSeq) {
      submissionsData.value = response
    }
  } finally {
    if (seq === submissionsLoadSeq) {
      submissionsLoading.value = false
    }
  }
}

async function loadMySubmissions() {
  const seq = ++mySubmissionsLoadSeq
  if (!user.value) {
    mySubmissionsData.value = {
      items: [],
      pagination: emptyPagination,
    }
    return
  }

  mySubmissionsLoading.value = true
  try {
    const response = await useApi<any>(`/submissions?${mySubmissionsQuery.value}`)
    if (seq === mySubmissionsLoadSeq) {
      mySubmissionsData.value = response
    }
  } finally {
    if (seq === mySubmissionsLoadSeq) {
      mySubmissionsLoading.value = false
    }
  }
}

async function ensureLanguagesLoaded() {
  if (!languagesData.value) {
    await loadLanguages()
  }
}

async function loadShortCodeRankings() {
  const seq = ++shortCodeLoadSeq
  await ensureLanguagesLoaded()
  shortCodeLoading.value = true
  try {
    const response = await useApi<any>(
      `/problems/${effectiveProblemNumber.value}/shortcode?${shortCodeQuery.value}`,
    )
    if (seq === shortCodeLoadSeq) {
      shortCodeRankingData.value = response
    }
  } finally {
    if (seq === shortCodeLoadSeq) {
      shortCodeLoading.value = false
    }
  }
}

async function loadSolvedUsers() {
  const seq = ++solvedLoadSeq
  await ensureLanguagesLoaded()
  solvedLoading.value = true
  try {
    const response = await useApi<any>(`/problems/${effectiveProblemNumber.value}/solved?${solvedQuery.value}`)
    if (seq === solvedLoadSeq) {
      solvedUsersData.value = response
    }
  } finally {
    if (seq === solvedLoadSeq) {
      solvedLoading.value = false
    }
  }
}

async function loadDiscussions() {
  const seq = ++discussionsLoadSeq
  discussionsLoading.value = true
  try {
    const response = await useApi<any>(
      `/posts?page=${discussionPage.value}&pageSize=10&problemNumber=${effectiveProblemNumber.value}`,
    )
    if (seq === discussionsLoadSeq) {
      postsData.value = response
    }
  } finally {
    if (seq === discussionsLoadSeq) {
      discussionsLoading.value = false
    }
  }
}

async function loadNote() {
  const seq = ++noteLoadSeq
  if (!user.value) {
    noteData.value = null
    return
  }

  noteLoading.value = true
  try {
    const response = await useApi<any>(`/problems/${effectiveProblemNumber.value}/note`)
    if (seq === noteLoadSeq) {
      noteData.value = response
    }
  } finally {
    if (seq === noteLoadSeq) {
      noteLoading.value = false
    }
  }
}

async function ensureActiveTabData(tab: ProblemTab) {
  if (tab === 'submissions' && !submissionsData.value) {
    await loadSubmissions()
  } else if (tab === 'my-submissions' && !mySubmissionsData.value) {
    await loadMySubmissions()
  } else if (tab === 'solved' && !solvedUsersData.value) {
    await loadSolvedUsers()
  } else if (tab === 'shortcode' && !shortCodeRankingData.value) {
    await loadShortCodeRankings()
  } else if (tab === 'discussion' && !postsData.value) {
    await loadDiscussions()
  } else if (tab === 'note' && !noteData.value && user.value) {
    await loadNote()
  }
}

watch(
  () => route.query.tab,
  async (tab) => {
    const normalized = normalizeProblemTab(tab)
    if (activeTab.value !== normalized) {
      activeTab.value = normalized
    }
    await ensureActiveTabData(normalized)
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

watch(problemNumber, () => {
  resetLazyTabData()
})

onMounted(async () => {
  await recoverProblemIfMissing()
  if (shouldBeAbleToEdit.value && !problem.value?.canEdit) {
    await reloadProblem()
  }
})

async function refreshProblemForViewer() {
  if (import.meta.server || !loaded.value || !problem.value) {
    return
  }

  if (
    lastViewerProblemRefreshKey.value === `${problemNumber.value}:${viewerCacheKey.value}` &&
    (!shouldBeAbleToEdit.value || problem.value.canEdit)
  ) {
    return
  }

  if (refreshingProblemPermissions.value) {
    pendingProblemPermissionRefresh.value = true
    return
  }

  refreshingProblemPermissions.value = true
  try {
    do {
      pendingProblemPermissionRefresh.value = false
      const refreshKey = `${problemNumber.value}:${viewerCacheKey.value}`
      lastViewerProblemRefreshKey.value = refreshKey
      await reloadProblem()
    } while (pendingProblemPermissionRefresh.value)
  } finally {
    refreshingProblemPermissions.value = false
  }
}

watch(
  [problemNumber, viewerCacheKey, loaded, () => problem.value?.canEdit ?? false],
  refreshProblemForViewer,
  { immediate: true },
)

watch([effectiveProblemNumber, submissionsPage], async () => {
  if (activeTab.value === 'submissions' || submissionsData.value) {
    await loadSubmissions()
  }
})

watch([effectiveProblemNumber, mySubmissionsPage, () => user.value?.id ?? 'guest'], async () => {
  if (activeTab.value === 'my-submissions' || mySubmissionsData.value) {
    await loadMySubmissions()
  }
})

watch([effectiveProblemNumber, shortCodePage, shortCodeLanguageKey], async () => {
  if (activeTab.value === 'shortcode' || shortCodeRankingData.value) {
    await loadShortCodeRankings()
  }
})

watch([effectiveProblemNumber, solvedPage, solvedLanguageKey, solvedSort], async () => {
  if (activeTab.value === 'solved' || solvedUsersData.value) {
    await loadSolvedUsers()
  }
})

watch([effectiveProblemNumber, discussionPage], async () => {
  if (activeTab.value === 'discussion' || postsData.value) {
    await loadDiscussions()
  }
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
    await loadNote()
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
    await loadNote()
    noteContent.value = ''
    noteSaved.value = true
  } finally {
    noteBusy.value = false
  }
}

async function toggleBookmark() {
  if (!user.value || !problem.value || bookmarkBusy.value) return
  bookmarkBusy.value = true

  try {
    const next = !problem.value.isBookmarkedByMe
    await useApi(`/problems/${problem.value.number}/bookmark`, {
      method: next ? 'POST' : 'DELETE',
    })
    problemData.value = {
      problem: {
        ...problem.value,
        isBookmarkedByMe: next,
      },
    }
  } finally {
    bookmarkBusy.value = false
  }
}

async function goBackToProblemList() {
  const fallbackPath = isAiMlProblemRoute.value ? '/ai-ml' : '/problems'
  if (!import.meta.client) {
    await navigateTo(fallbackPath)
    return
  }

  const returnPath = sessionStorage.getItem(
    getProblemReturnStorageKey(
      isAiMlProblemRoute.value ? 'AI_ML' : 'ALGORITHM',
      problemNumber.value,
    ),
  )
  const isValidReturnPath =
    !!returnPath &&
    returnPath.startsWith('/') &&
    !returnPath.startsWith('//') &&
    returnPath !== route.fullPath
  if (isValidReturnPath) {
    await navigateTo(returnPath)
    return
  }

  const storedPath = sessionStorage.getItem(problemListStorageKey.value)
  const isValidStoredPath = isAiMlProblemRoute.value
    ? storedPath === '/ai-ml' || !!storedPath?.startsWith('/ai-ml?')
    : storedPath === '/problems' || !!storedPath?.startsWith('/problems?')
  await navigateTo(isValidStoredPath ? storedPath : fallbackPath)
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="problem" class="page-container">
      <button
        type="button"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        @click="goBackToProblemList"
      >
        {{ text('문제 목록으로 이동', 'Go to problem list') }}
      </button>

      <div class="mb-8">
        <div class="mb-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0">
            <div class="mb-2 flex flex-wrap items-center gap-3">
              <span class="font-mono text-muted-foreground">{{ problemNumberLabel }}</span>
              <span class="ui-badge ui-badge-secondary">{{ getProblemVisibilityLabel(problem.visibility) }}</span>
            </div>
            <div class="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <h1 class="min-w-0 break-keep text-2xl font-bold leading-tight [overflow-wrap:anywhere] sm:text-3xl">
                {{ problem.title }}
              </h1>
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

          <div class="grid gap-2 sm:grid-cols-2 lg:flex lg:shrink-0 lg:flex-wrap lg:justify-end">
            <button
              v-if="user"
              type="button"
              class="ui-button ui-button-outline ui-button-size-default w-full lg:w-auto"
              :disabled="bookmarkBusy"
              @click="toggleBookmark"
            >
              <Bookmark class="h-4 w-4" />
              {{
                problem.isBookmarkedByMe
                  ? text('북마크 해제', 'Remove bookmark')
                  : text('북마크', 'Bookmark')
              }}
            </button>
            <NuxtLink
              v-if="canEditProblem"
              :to="`${problemBasePath}/judge-data`"
              class="ui-button ui-button-outline ui-button-size-default w-full lg:w-auto"
            >
              {{ text('채점 데이터', 'Judge data') }}
            </NuxtLink>
            <NuxtLink
              v-if="canEditProblem"
              :to="`${problemBasePath}/edit`"
              class="ui-button ui-button-outline ui-button-size-default w-full lg:w-auto"
            >
              {{ text('문제 수정', 'Edit problem') }}
            </NuxtLink>
            <NuxtLink
              v-if="user && canSubmit"
              :to="`${problemBasePath}/submit`"
              class="ui-button ui-button-default ui-button-size-default w-full lg:w-auto"
            >
              {{ submitButtonLabel }}
            </NuxtLink>
            <NuxtLink
              v-else-if="!user && canSubmit"
              :to="loginRedirectPath"
              class="ui-button ui-button-default ui-button-size-default w-full lg:w-auto"
            >
              {{ text('로그인 후 제출', 'Log in to submit') }}
            </NuxtLink>
          </div>
        </div>

        <div class="mb-4 flex flex-wrap gap-2">
          <span
            v-for="tag in problem.tags"
            :key="tag.id"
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
        </div>

        <div
          v-if="isOwnPublishedProblem"
          class="mb-4 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
        >
          {{ text('작성한 공개 문제는 제출하거나 점수에 반영할 수 없습니다.', 'You cannot submit your own published problem or gain score from it.') }}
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

      <div class="mb-6">
        <div class="ui-tabs-list w-full sm:w-auto">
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
            v-if="user"
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'my-submissions' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'my-submissions'"
          >
            {{ text('내 제출', 'My submissions') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'solved' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'solved'"
          >
            {{ text('맞힌 사람', 'Solved users') }}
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
            <div
              v-if="hasInputDescription"
              class="ui-markdown bg-muted p-4"
              v-html="inputHtml"
            />
            <div v-else class="bg-muted p-4 text-sm text-muted-foreground">
              {{ text('(없음)', '(none)') }}
            </div>
          </div>
          <div>
            <h3 class="mb-2 font-semibold">{{ text('출력', 'Output') }}</h3>
            <div
              v-if="hasOutputDescription"
              class="ui-markdown bg-muted p-4"
              v-html="outputHtml"
            />
            <div v-else class="bg-muted p-4 text-sm text-muted-foreground">
              {{ text('(없음)', '(none)') }}
            </div>
          </div>
        </section>

        <section v-if="problem.constraints?.length || problem.constraintMd">
          <h2 class="mb-4 text-lg font-semibold">{{ text('제약 조건', 'Constraints') }}</h2>
          <div v-if="problem.constraints?.length" class="space-y-2">
            <div
              v-for="constraint in problem.constraints"
              :key="constraint"
              class="ui-markdown rounded-md border border-border bg-muted/40 px-4 py-3 text-sm"
              v-html="useMarkdown(constraint, { math: true })"
            />
          </div>
          <div v-else class="ui-markdown" v-html="constraintHtml" />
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
                v-html="useMarkdown(example.explanation, { math: true })"
              >
              </div>
            </div>
          </div>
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
                  <NuxtLink v-if="canViewSubmissionDetail(submission)" :to="`/submissions/${submission.id}`" class="inline-flex">
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getVerdictClass(submission.status, submission.verdict),
                      ]"
                    >
                      {{ getVerdictLabel(submission.status, submission.verdict) }}
                    </span>
                  </NuxtLink>
                  <span
                    v-else
                    :class="[
                      'ui-badge ui-badge-outline cursor-default',
                      getVerdictClass(submission.status, submission.verdict),
                    ]"
                  >
                    {{ getVerdictLabel(submission.status, submission.verdict) }}
                  </span>
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground md:table-cell">
                  {{ formatRuntimeMs(submission.runtimeMs, submission.verdict) }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                  {{ formatMemoryKb(submission.memoryKb, submission.verdict) }}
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

      <div v-else-if="activeTab === 'my-submissions'">
        <div v-if="mySubmissions.length === 0" class="ui-empty">
          {{ text('아직 제출한 기록이 없습니다.', 'You have not submitted anything yet.') }}
        </div>
        <div v-else class="overflow-x-auto border border-border">
          <table class="w-full caption-bottom text-sm">
            <thead>
              <tr class="border-b">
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
                v-for="submission in mySubmissions"
                :key="submission.id"
                class="border-b transition-colors hover:bg-muted/50"
              >
                <td class="hidden p-4 align-middle sm:table-cell">
                  <span class="ui-badge ui-badge-secondary">
                    {{ getLanguageLabel(submission.languageKey) }}
                  </span>
                </td>
                <td class="p-4 align-middle">
                  <NuxtLink v-if="canViewSubmissionDetail(submission)" :to="`/submissions/${submission.id}`" class="inline-flex">
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getVerdictClass(submission.status, submission.verdict),
                      ]"
                    >
                      {{ getVerdictLabel(submission.status, submission.verdict) }}
                    </span>
                  </NuxtLink>
                  <span
                    v-else
                    :class="[
                      'ui-badge ui-badge-outline cursor-default',
                      getVerdictClass(submission.status, submission.verdict),
                    ]"
                  >
                    {{ getVerdictLabel(submission.status, submission.verdict) }}
                  </span>
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground md:table-cell">
                  {{ formatRuntimeMs(submission.runtimeMs, submission.verdict) }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                  {{ formatMemoryKb(submission.memoryKb, submission.verdict) }}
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
          v-model:page="mySubmissionsPage"
          :page-size="mySubmissionsPagination.pageSize"
          :total="mySubmissionsPagination.total"
        />
      </div>

      <div v-else-if="activeTab === 'solved'" class="space-y-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 class="text-lg font-semibold">{{ text('맞힌 사람', 'Solved users') }}</h3>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="flex flex-col gap-2 text-sm text-muted-foreground sm:min-w-48">
              <span>{{ text('정렬', 'Sort') }}</span>
              <select v-model="solvedSort" class="ui-select">
                <option v-for="option in solvedSortOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
            </label>
            <label class="flex flex-col gap-2 text-sm text-muted-foreground sm:min-w-48">
              <span>{{ text('언어', 'Language') }}</span>
              <select v-model="solvedLanguageKey" class="ui-select">
                <option v-for="language in languageOptions" :key="language.key" :value="language.key">
                  {{ language.label }}
                </option>
              </select>
            </label>
          </div>
        </div>

        <div v-if="solvedUsers.length === 0" class="ui-empty">
          {{ text('아직 정답자가 없습니다.', 'There are no accepted users yet.') }}
        </div>
        <div v-else class="overflow-x-auto border border-border">
          <table class="w-full caption-bottom text-sm">
            <thead>
              <tr class="border-b">
                <th class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">#</th>
                <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('사용자', 'User') }}</th>
                <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('언어', 'Language') }}</th>
                <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('실행 시간', 'Runtime') }}</th>
                <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('메모리', 'Memory') }}</th>
                <th class="hidden h-12 w-44 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">{{ text('정답 시각', 'Solved at') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="entry in solvedUsers"
                :key="entry.id"
                class="border-b transition-colors hover:bg-muted/50"
              >
                <td class="p-4 align-middle font-mono text-sm text-muted-foreground">{{ entry.rank }}</td>
                <td class="p-4 align-middle">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <NuxtLink :to="`/profile/${entry.user.handle}`" class="truncate font-medium hover:underline">
                      {{ entry.user.displayName }}
                    </NuxtLink>
                    <span
                      v-if="entry.user.excludeFromSubmissionStatus"
                      :aria-label="text('가려진 유저', 'Hidden user')"
                      class="ui-badge ui-badge-outline shrink-0 border-sky-500/20 bg-sky-500/10 px-1.5 py-0 text-[10px] text-sky-700"
                      :title="text('가려진 유저', 'Hidden user')"
                    >
                      {{ text('가림', 'Hidden') }}
                    </span>
                  </div>
                </td>
                <td class="p-4 align-middle">
                  <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(entry.languageKey) }}</span>
                </td>
                <td class="whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground">
                  {{ formatRuntimeMs(entry.runtimeMs) }}
                </td>
                <td class="whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground">
                  {{ formatMemoryKb(entry.memoryKb) }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle text-sm text-muted-foreground md:table-cell">
                  {{ formatDateTime(entry.submittedAt) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationControls
          v-model:page="solvedPage"
          :page-size="solvedPagination.pageSize"
          :total="solvedPagination.total"
        />
      </div>

      <div v-else-if="activeTab === 'shortcode'" class="space-y-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 class="text-lg font-semibold">{{ text('숏코딩 랭킹', 'Short code ranking') }}</h3>
          </div>
          <label class="flex flex-col gap-2 text-sm text-muted-foreground sm:min-w-52">
            <span>{{ text('언어', 'Language') }}</span>
            <select v-model="shortCodeLanguageKey" class="ui-select">
              <option v-for="language in languageOptions" :key="language.key" :value="language.key">
                {{ language.label }}
              </option>
            </select>
          </label>
        </div>

        <div v-if="shortCodeRankings.length === 0" class="ui-empty">
          {{ text('아직 정답 제출이 없어 숏코딩 기록이 없습니다.', 'There are no accepted submissions for short code yet.') }}
        </div>
        <div v-else class="overflow-x-auto border border-border">
          <table class="w-full caption-bottom text-sm">
            <thead>
              <tr class="border-b">
                <th class="h-12 w-16 px-4 text-left align-middle font-medium text-muted-foreground">#</th>
                <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('사용자', 'User') }}</th>
                <th class="h-12 w-32 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('언어', 'Language') }}</th>
                <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('실행 시간', 'Runtime') }}</th>
                <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('메모리', 'Memory') }}</th>
                <th class="h-12 w-28 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('코드 길이', 'Code length') }}</th>
                <th class="hidden h-12 w-44 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">{{ text('정답 시각', 'Solved at') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="entry in shortCodeRankings"
                :key="entry.id"
                class="border-b transition-colors hover:bg-muted/50"
              >
                <td class="p-4 align-middle font-mono text-sm text-muted-foreground">{{ entry.rank }}</td>
                <td class="p-4 align-middle">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <NuxtLink :to="`/profile/${entry.user.handle}`" class="truncate font-medium hover:underline">
                      {{ entry.user.displayName }}
                    </NuxtLink>
                    <span
                      v-if="entry.user.excludeFromSubmissionStatus"
                      :aria-label="text('가려진 유저', 'Hidden user')"
                      class="ui-badge ui-badge-outline shrink-0 border-sky-500/20 bg-sky-500/10 px-1.5 py-0 text-[10px] text-sky-700"
                      :title="text('가려진 유저', 'Hidden user')"
                    >
                      {{ text('가림', 'Hidden') }}
                    </span>
                  </div>
                </td>
                <td class="p-4 align-middle">
                  <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(entry.languageKey) }}</span>
                </td>
                <td class="whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground">
                  {{ formatRuntimeMs(entry.runtimeMs) }}
                </td>
                <td class="whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground">
                  {{ formatMemoryKb(entry.memoryKb) }}
                </td>
                <td class="p-4 text-right align-middle font-mono text-sm">
                  {{ formatSourceLength(entry.sourceLength) }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle text-sm text-muted-foreground md:table-cell">
                  {{ formatDateTime(entry.submittedAt) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PaginationControls
          v-model:page="shortCodePage"
          :page-size="shortCodePagination.pageSize"
          :total="shortCodePagination.total"
        />
      </div>

      <div v-else-if="activeTab === 'discussion'">
        <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 class="font-semibold">{{ text('토론', 'Discussion') }}</h3>
          <NuxtLink
            v-if="user"
            :to="`/board/new?problemNumber=${problem.number}&returnProblemNumber=${getProblemDisplayNumber(problem)}&returnProblemTrack=${problem.track}&from=problem-discussion`"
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
              :placeholder="text('개인 메모를 적어 두세요.', 'Write down private notes.')"
              class="ui-textarea min-h-[200px] font-mono text-sm"
              @input="noteSaved = false"
            />
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="text-sm text-muted-foreground">
                {{
                  noteData.value?.note?.updatedAt
                    ? text('최근 저장 {date}', 'Last saved {date}', { date: formatDate(noteData.value.note.updatedAt) })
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

    <main v-else-if="recoveringProblem" class="page-container">
      <div class="ui-empty">{{ text('문제를 불러오는 중입니다.', 'Loading problem...') }}</div>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">{{ text('문제를 찾을 수 없습니다.', 'Problem not found.') }}</div>
    </main>
  </div>
</template>

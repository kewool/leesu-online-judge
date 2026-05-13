<script setup lang="ts">
import {
  Building2,
  Calendar,
  CheckCircle,
  Clock,
  Database,
  GraduationCap,
  Languages,
  Target,
  Trophy,
  XCircle,
} from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '프로필', en: 'Profile' } })

const route = useRoute()
const { user } = useSession()
const { text } = useLocale()
const {
  getTierClass,
  getVerdictClass,
  getVerdictLabel,
  getLanguageLabel,
  formatDate,
  formatDateTime,
  formatSourceLength,
} = useUi()
const { getProblemDisplayNumber, getProblemPath, rememberProblemReturn } = useProblemNavigation()

const handle = computed(() => String(route.params.handle))

const solvedPage = ref(1)
const attemptedPage = ref(1)
const submissionsPage = ref(1)
const workbooksPage = ref(1)
const postsPage = ref(1)

watch(handle, () => {
  solvedPage.value = 1
  attemptedPage.value = 1
  submissionsPage.value = 1
  workbooksPage.value = 1
  postsPage.value = 1
})

const profileBundle = await useAsyncData(
  () =>
    `profile-page-${handle.value}-${solvedPage.value}-${attemptedPage.value}-${submissionsPage.value}-${workbooksPage.value}-${postsPage.value}`,
  async () => {
    const [profile, stats, ranking, solved, attempted, submissions, workbooks, posts] =
      await Promise.all([
        useApi<any>(`/users/profile/${handle.value}`),
        useApi<any>(`/users/profile/${handle.value}/stats`),
        useApi<any>(
          `/rankings/users?page=1&pageSize=1&currentHandle=${encodeURIComponent(handle.value)}`,
        ),
        useApi<any>(
          `/problems?solvedByHandle=${encodeURIComponent(handle.value)}&page=${solvedPage.value}&pageSize=24`,
        ),
        useApi<any>(
          `/problems?attemptedByHandle=${encodeURIComponent(handle.value)}&page=${attemptedPage.value}&pageSize=24`,
        ),
        useApi<any>(
          `/submissions?handle=${encodeURIComponent(handle.value)}&page=${submissionsPage.value}&pageSize=10`,
        ),
        useApi<any>(
          `/workbooks?ownerHandle=${encodeURIComponent(handle.value)}&page=${workbooksPage.value}&pageSize=6`,
        ),
        useApi<any>(
          `/posts?authorHandle=${encodeURIComponent(handle.value)}&page=${postsPage.value}&pageSize=10`,
        ),
      ])

    return {
      user: profile.user,
      stats: stats.stats,
      ranking: ranking.current,
      solved,
      attempted,
      submissions,
      workbooks,
      posts,
    }
  },
  {
    watch: [handle, solvedPage, attemptedPage, submissionsPage, workbooksPage, postsPage],
  },
)

const profileUser = computed(() => profileBundle.data.value?.user)
const rankedEntry = computed(() => profileBundle.data.value?.ranking ?? null)
const submissionStats = computed(
  () =>
    profileBundle.data.value?.stats ?? {
      total: 0,
      accepted: 0,
      wrong: 0,
      timeLimitExceeded: 0,
      memoryLimitExceeded: 0,
      outputLimitExceeded: 0,
      runtimeError: 0,
      compileError: 0,
      presentationError: 0,
      systemError: 0,
      partial: 0,
      distinctSolved: 0,
      distinctAttempted: 0,
      acceptanceRate: 0,
      latestSubmissionAt: null,
      languages: [],
      topTags: [],
      contributions: [],
    },
)

const topTagScores = computed(() => submissionStats.value.topTags?.slice(0, 10) ?? [])
const topLanguages = computed(() => submissionStats.value.languages?.slice(0, 6) ?? [])
const solvedProblems = computed(() => profileBundle.data.value?.solved?.items ?? [])
const attemptedProblems = computed(() => profileBundle.data.value?.attempted?.items ?? [])
const userSubmissions = computed(() => profileBundle.data.value?.submissions?.items ?? [])
const userWorkbooks = computed(() => profileBundle.data.value?.workbooks?.items ?? [])
const userPosts = computed(() => profileBundle.data.value?.posts?.items ?? [])

function canViewSubmissionDetail(submission: any) {
  return submission?.canViewDetail === true
}

const solvedPagination = computed(
  () => profileBundle.data.value?.solved?.pagination ?? { page: 1, pageSize: 24, total: 0 },
)
const attemptedPagination = computed(
  () => profileBundle.data.value?.attempted?.pagination ?? { page: 1, pageSize: 24, total: 0 },
)
const submissionsPagination = computed(
  () =>
    profileBundle.data.value?.submissions?.pagination ?? { page: 1, pageSize: 10, total: 0 },
)
const workbooksPagination = computed(
  () => profileBundle.data.value?.workbooks?.pagination ?? { page: 1, pageSize: 6, total: 0 },
)
const postsPagination = computed(
  () => profileBundle.data.value?.posts?.pagination ?? { page: 1, pageSize: 10, total: 0 },
)

const isOwnProfile = computed(() => user.value?.handle === handle.value)
const activeTab = ref<'submissions' | 'workbooks' | 'posts'>('submissions')
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="profileUser" class="page-container">
      <div class="mb-8 flex flex-col gap-6 md:flex-row">
        <UserAvatar
          :name="profileUser.displayName"
          :avatar-url="profileUser.avatarUrl"
          size-class="h-32 w-32 shrink-0"
          text-class="text-4xl"
        />

        <div class="flex-1">
          <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 class="mb-2 text-2xl font-bold">{{ profileUser.displayName }}</h1>
              <div class="flex flex-wrap items-center gap-2">
                <span
                  v-if="rankedEntry"
                  :class="['ui-badge ui-badge-outline', getTierClass(rankedEntry.userTier)]"
                >
                  <Trophy class="mr-1 h-3 w-3" />
                  {{ rankedEntry.userTier }}
                </span>
                <span
                  v-else
                  class="ui-badge ui-badge-outline border-yellow-500/20 bg-yellow-500/10 text-yellow-700"
                >
                  {{ text('랭킹 제외', 'Hidden from rankings') }}
                </span>
                <span class="text-muted-foreground">
                  {{
                    rankedEntry
                      ? text('점수 {score}', 'Score {score}', { score: rankedEntry.score })
                      : text('랭킹 비공개', 'Ranking hidden')
                  }}
                </span>
              </div>
            </div>
            <NuxtLink
              v-if="isOwnProfile"
              to="/profile/edit"
              class="ui-button ui-button-outline ui-button-size-sm"
            >
              {{ text('프로필 수정', 'Edit profile') }}
            </NuxtLink>
          </div>

          <div class="mb-4 border border-border p-4">
            <div class="mb-2 text-sm font-medium">{{ text('자기소개', 'Bio') }}</div>
            <p v-if="profileUser.bio" class="whitespace-pre-line text-sm text-muted-foreground">
              {{ profileUser.bio }}
            </p>
            <p v-else class="text-sm text-muted-foreground">
              {{ text('아직 작성한 소개가 없습니다.', 'No bio has been written yet.') }}
            </p>
          </div>

          <div class="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
            <div class="flex items-center gap-1">
              <Calendar class="h-4 w-4" />
              {{ text('가입일 {date}', 'Joined {date}', { date: formatDate(profileUser.createdAt) }) }}
            </div>
            <div v-if="profileUser.school" class="flex items-center gap-1">
              <GraduationCap class="h-4 w-4" />
              {{ profileUser.school }}
            </div>
            <div v-if="profileUser.countryCode" class="flex items-center gap-1">
              <Building2 class="h-4 w-4" />
              {{ profileUser.countryCode }}
            </div>
          </div>
        </div>
      </div>

      <div class="mb-8">
        <ContributionGraph :contributions="submissionStats.contributions" />
      </div>

      <section class="ui-card mb-8">
        <div class="ui-card-header pb-2">
          <div class="ui-card-title text-base">
            {{ text('상위 10개 태그 점수', 'Top 10 tag scores') }}
          </div>
          <div class="ui-card-description">
            {{
              text(
                '가장 높은 태그 점수를 10각형 그래프로 보여줍니다.',
                'Shows the strongest tag scores in a 10-axis radar chart.',
              )
            }}
          </div>
        </div>
        <div class="ui-card-content">
          <ProfileTagRadarChart :items="topTagScores" />
        </div>
      </section>

      <div class="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">{{ text('순위', 'Rank') }}</div>
            <div class="ui-card-title flex items-center gap-1 text-xl">
              <Trophy class="h-4 w-4 text-yellow-500" />
              {{ rankedEntry?.rank ?? '-' }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">{{ text('해결 문제', 'Solved') }}</div>
            <div class="ui-card-title flex items-center gap-1 text-xl">
              <Target class="h-4 w-4 text-green-500" />
              {{ solvedPagination.total }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">{{ text('시도 문제', 'Attempted') }}</div>
            <div class="ui-card-title text-xl">{{ submissionStats.distinctAttempted }}</div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">{{ text('총 제출', 'Submissions') }}</div>
            <div class="ui-card-title text-xl">{{ submissionStats.total }}</div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">{{ text('정답 수', 'Accepted') }}</div>
            <div class="ui-card-title flex items-center gap-1 text-xl">
              <CheckCircle class="h-4 w-4 text-green-500" />
              {{ submissionStats.accepted }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">{{ text('정답률', 'Acceptance rate') }}</div>
            <div class="ui-card-title text-xl">{{ submissionStats.acceptanceRate }}%</div>
          </div>
        </div>
      </div>

      <div class="mb-8 grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-title text-base">{{ text('판정 분포', 'Verdict breakdown') }}</div>
          </div>
          <div class="ui-card-content">
            <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              <div class="flex items-center gap-2">
                <CheckCircle class="h-4 w-4 text-green-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('정답', 'Accepted') }}</div>
                  <div class="font-semibold">{{ submissionStats.accepted }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <XCircle class="h-4 w-4 text-red-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('오답', 'Wrong answer') }}</div>
                  <div class="font-semibold">{{ submissionStats.wrong }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <Clock class="h-4 w-4 text-orange-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('시간 초과', 'Time limit') }}</div>
                  <div class="font-semibold">{{ submissionStats.timeLimitExceeded }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <Database class="h-4 w-4 text-purple-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('메모리 초과', 'Memory limit') }}</div>
                  <div class="font-semibold">{{ submissionStats.memoryLimitExceeded }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <XCircle class="h-4 w-4 text-yellow-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('출력 초과', 'Output limit') }}</div>
                  <div class="font-semibold">{{ submissionStats.outputLimitExceeded }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <XCircle class="h-4 w-4 text-red-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('런타임 에러', 'Runtime error') }}</div>
                  <div class="font-semibold">{{ submissionStats.runtimeError }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <XCircle class="h-4 w-4 text-gray-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('컴파일 에러', 'Compile error') }}</div>
                  <div class="font-semibold">{{ submissionStats.compileError }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <XCircle class="h-4 w-4 text-blue-500" />
                <div>
                  <div class="text-xs text-muted-foreground">
                    {{ text('표현 오류', 'Presentation error') }}
                  </div>
                  <div class="font-semibold">{{ submissionStats.presentationError }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <XCircle class="h-4 w-4 text-rose-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('시스템 에러', 'System error') }}</div>
                  <div class="font-semibold">{{ submissionStats.systemError }}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <Target class="h-4 w-4 text-cyan-500" />
                <div>
                  <div class="text-xs text-muted-foreground">{{ text('부분 점수', 'Partial') }}</div>
                  <div class="font-semibold">{{ submissionStats.partial }}</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-title flex items-center gap-2 text-base">
              <Languages class="h-4 w-4" />
              {{ text('언어 사용 분포', 'Language usage') }}
            </div>
          </div>
          <div class="ui-card-content">
            <div v-if="topLanguages.length === 0" class="text-sm text-muted-foreground">
              {{ text('아직 제출 기록이 없습니다.', 'There are no submissions yet.') }}
            </div>
            <div v-else class="space-y-3">
              <div
                v-for="language in topLanguages"
                :key="language.languageKey"
                class="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div>
                  <div class="font-medium">{{ getLanguageLabel(language.languageKey) }}</div>
                  <div class="text-xs text-muted-foreground">
                    {{
                      text('정답 {accepted} / 제출 {total}', 'Accepted {accepted} / Submitted {total}', {
                        accepted: language.accepted,
                        total: language.total,
                      })
                    }}
                  </div>
                </div>
                <div class="text-sm font-semibold">
                  {{
                    language.total > 0
                      ? `${((language.accepted / language.total) * 100).toFixed(1)}%`
                      : '0.0%'
                  }}
                </div>
              </div>
            </div>
            <div class="mt-4 text-sm text-muted-foreground">
              {{
                submissionStats.latestSubmissionAt
                  ? text('최근 제출 {date}', 'Latest submission {date}', {
                      date: formatDateTime(submissionStats.latestSubmissionAt),
                    })
                  : text('최근 제출 기록이 없습니다.', 'No recent submissions.')
              }}
            </div>
          </div>
        </div>
      </div>

      <div class="mb-8 grid gap-6 md:grid-cols-2">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-title flex items-center gap-2 text-base">
              <CheckCircle class="h-4 w-4 text-green-500" />
              {{
                text('해결한 문제 ({count})', 'Solved problems ({count})', {
                  count: solvedPagination.total,
                })
              }}
            </div>
          </div>
          <div class="ui-card-content">
            <p v-if="solvedProblems.length === 0" class="text-sm text-muted-foreground">
              {{ text('아직 해결한 문제가 없습니다.', 'No solved problems yet.') }}
            </p>
            <div v-else class="flex flex-wrap gap-1">
              <NuxtLink
                v-for="problem in solvedProblems"
                :key="problem.number"
                :to="getProblemPath(problem)"
                class="bg-green-500/10 px-1.5 py-0.5 font-mono text-xs text-green-600 transition-colors hover:bg-green-500/20"
                @click="rememberProblemReturn(problem)"
              >
                #{{ getProblemDisplayNumber(problem) }}
                <ProblemVisibilityBadge :visibility="problem.visibility" />
              </NuxtLink>
            </div>
            <PaginationControls
              v-model:page="solvedPage"
              :page-size="solvedPagination.pageSize"
              :total="solvedPagination.total"
            />
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-title flex items-center gap-2 text-base">
              <XCircle class="h-4 w-4 text-red-500" />
              {{
                text('시도했지만 못 푼 문제 ({count})', 'Attempted but unsolved ({count})', {
                  count: attemptedPagination.total,
                })
              }}
            </div>
          </div>
          <div class="ui-card-content">
            <p v-if="attemptedProblems.length === 0" class="text-sm text-muted-foreground">
              {{ text('해당 목록의 문제가 없습니다.', 'There are no problems in this list.') }}
            </p>
            <div v-else class="flex flex-wrap gap-1">
              <NuxtLink
                v-for="problem in attemptedProblems"
                :key="problem.number"
                :to="getProblemPath(problem)"
                class="bg-red-500/10 px-1.5 py-0.5 font-mono text-xs text-red-600 transition-colors hover:bg-red-500/20"
                @click="rememberProblemReturn(problem)"
              >
                #{{ getProblemDisplayNumber(problem) }}
                <ProblemVisibilityBadge :visibility="problem.visibility" />
              </NuxtLink>
            </div>
            <PaginationControls
              v-model:page="attemptedPage"
              :page-size="attemptedPagination.pageSize"
              :total="attemptedPagination.total"
            />
          </div>
        </div>
      </div>

      <div class="mb-6">
        <div class="ui-tabs-list">
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'submissions' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'submissions'"
          >
            {{ text('제출 내역', 'Submissions') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'workbooks' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'workbooks'"
          >
            {{ text('문제집', 'Workbooks') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'posts' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'posts'"
          >
            {{ text('게시글', 'Posts') }}
          </button>
        </div>
      </div>

      <div v-if="activeTab === 'submissions'">
        <div v-if="userSubmissions.length === 0" class="ui-empty">
          {{ text('아직 제출 기록이 없습니다.', 'There are no submissions yet.') }}
        </div>
        <div v-else class="divide-y divide-border border border-border">
          <div
            v-for="submission in userSubmissions"
            :key="submission.id"
            class="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <NuxtLink :to="getProblemPath(submission.problem)" class="font-medium hover:underline" @click="rememberProblemReturn(submission.problem)">
                {{ submission.problem.title }}
              </NuxtLink>
              <p class="text-sm text-muted-foreground">{{ formatDateTime(submission.submittedAt) }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 sm:gap-4">
              <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(submission.languageKey) }}</span>
              <NuxtLink v-if="canViewSubmissionDetail(submission)" :to="`/submissions/${submission.id}`" class="inline-flex">
                <span :class="['ui-badge ui-badge-outline', getVerdictClass(submission.status, submission.verdict)]">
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
              <span class="font-mono text-sm text-muted-foreground">
                {{ formatSourceLength(submission.sourceLength) }}
              </span>
            </div>
          </div>
        </div>
        <PaginationControls
          v-model:page="submissionsPage"
          :page-size="submissionsPagination.pageSize"
          :total="submissionsPagination.total"
        />
      </div>

      <div v-else-if="activeTab === 'workbooks'">
        <div v-if="userWorkbooks.length === 0" class="ui-empty">
          {{ text('생성한 문제집이 없습니다.', 'There are no workbooks yet.') }}
        </div>
        <div v-else class="grid gap-4 sm:grid-cols-2">
          <NuxtLink v-for="workbook in userWorkbooks" :key="workbook.id" :to="`/workbooks/${workbook.id}`">
            <div class="ui-card h-full transition-colors hover:border-foreground/20">
              <div class="ui-card-header">
                <div class="ui-card-title text-lg">{{ workbook.title }}</div>
                <div class="ui-card-description line-clamp-2">
                  {{ workbook.description || text('설명이 없습니다.', 'No description.') }}
                </div>
              </div>
              <div class="ui-card-content">
                <div class="text-sm text-muted-foreground">
                  {{ text('{count}문제', '{count} problems', { count: workbook.problemCount }) }}
                </div>
              </div>
            </div>
          </NuxtLink>
        </div>
        <PaginationControls
          v-model:page="workbooksPage"
          :page-size="workbooksPagination.pageSize"
          :total="workbooksPagination.total"
        />
      </div>

      <div v-else>
        <div v-if="userPosts.length === 0" class="ui-empty">
          {{ text('작성한 게시글이 없습니다.', 'There are no posts yet.') }}
        </div>
        <div v-else class="divide-y divide-border border border-border">
          <NuxtLink
            v-for="post in userPosts"
            :key="post.id"
            :to="`/board/${post.id}`"
            class="block p-4 transition-colors hover:bg-muted/50"
          >
            <h4 class="mb-1 font-medium">{{ post.title }}</h4>
            <div class="text-sm text-muted-foreground">
              {{ formatDate(post.createdAt) }} ·
              {{ text('조회 {count}', 'Views {count}', { count: post.viewCount }) }} ·
              {{ text('댓글 {count}', 'Comments {count}', { count: post.commentCount }) }}
            </div>
          </NuxtLink>
        </div>
        <PaginationControls
          v-model:page="postsPage"
          :page-size="postsPagination.pageSize"
          :total="postsPagination.total"
        />
      </div>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">{{ text('사용자를 찾을 수 없습니다.', 'User not found.') }}</div>
    </main>
  </div>
</template>

<script setup lang="ts">
import {
  Building2,
  Calendar,
  CheckCircle,
  Clock,
  Database,
  GraduationCap,
  Target,
  Trophy,
  XCircle,
} from 'lucide-vue-next'

definePageMeta({ title: '프로필' })

const route = useRoute()
const { user, fetchMe } = useSession()
const {
  getTierClass,
  getVerdictClass,
  getVerdictLabel,
  getLanguageLabel,
  formatDate,
  formatDateTime,
} = useUi()

await fetchMe()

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
    const [profile, stats, ranking, solved, attempted, submissions, workbooks, posts] = await Promise.all([
      useApi<any>(`/users/profile/${handle.value}`),
      useApi<any>(`/users/profile/${handle.value}/stats`),
      useApi<any>(`/rankings/users?page=1&pageSize=1&currentHandle=${encodeURIComponent(handle.value)}`),
      useApi<any>(`/problems?solvedByHandle=${encodeURIComponent(handle.value)}&page=${solvedPage.value}&pageSize=24`),
      useApi<any>(`/problems?attemptedByHandle=${encodeURIComponent(handle.value)}&page=${attemptedPage.value}&pageSize=24`),
      useApi<any>(`/submissions?handle=${encodeURIComponent(handle.value)}&page=${submissionsPage.value}&pageSize=10`),
      useApi<any>(`/workbooks?ownerHandle=${encodeURIComponent(handle.value)}&page=${workbooksPage.value}&pageSize=6`),
      useApi<any>(`/posts?authorHandle=${encodeURIComponent(handle.value)}&page=${postsPage.value}&pageSize=10`),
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
      contributions: [],
    },
)

const solvedProblems = computed(() => profileBundle.data.value?.solved?.items ?? [])
const attemptedProblems = computed(() => profileBundle.data.value?.attempted?.items ?? [])
const userSubmissions = computed(() => profileBundle.data.value?.submissions?.items ?? [])
const userWorkbooks = computed(() => profileBundle.data.value?.workbooks?.items ?? [])
const userPosts = computed(() => profileBundle.data.value?.posts?.items ?? [])

const solvedPagination = computed(
  () => profileBundle.data.value?.solved?.pagination ?? { page: 1, pageSize: 24, total: 0 },
)
const attemptedPagination = computed(
  () => profileBundle.data.value?.attempted?.pagination ?? { page: 1, pageSize: 24, total: 0 },
)
const submissionsPagination = computed(
  () => profileBundle.data.value?.submissions?.pagination ?? { page: 1, pageSize: 10, total: 0 },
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
                <span :class="['ui-badge ui-badge-outline', getTierClass(rankedEntry?.userTier ?? 'Bronze')]">
                  <Trophy class="mr-1 h-3 w-3" />
                  {{ rankedEntry?.userTier ?? 'Bronze' }}
                </span>
                <span class="text-muted-foreground">점수 {{ rankedEntry?.score ?? 0 }}</span>
              </div>
            </div>
            <NuxtLink
              v-if="isOwnProfile"
              to="/profile/edit"
              class="ui-button ui-button-outline ui-button-size-sm"
            >
              프로필 수정
            </NuxtLink>
          </div>

          <div class="mb-4 border border-border p-4">
            <div class="mb-2 text-sm font-medium">자기소개</div>
            <p v-if="profileUser.bio" class="whitespace-pre-line text-sm text-muted-foreground">
              {{ profileUser.bio }}
            </p>
            <p v-else class="text-sm text-muted-foreground">아직 작성한 소개가 없습니다.</p>
          </div>

          <div class="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
            <div class="flex items-center gap-1">
              <Calendar class="h-4 w-4" />
              가입일 {{ formatDate(profileUser.createdAt) }}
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

      <div class="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-6">
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">순위</div>
            <div class="ui-card-title flex items-center gap-1 text-xl">
              <Trophy class="h-4 w-4 text-yellow-500" />
              {{ rankedEntry?.rank ?? '-' }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">해결 문제</div>
            <div class="ui-card-title flex items-center gap-1 text-xl">
              <Target class="h-4 w-4 text-green-500" />
              {{ solvedPagination.total }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">총 제출</div>
            <div class="ui-card-title text-xl">{{ submissionStats.total }}</div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">문제집</div>
            <div class="ui-card-title text-xl">{{ workbooksPagination.total }}</div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">정답 제출</div>
            <div class="ui-card-title flex items-center gap-1 text-xl">
              <CheckCircle class="h-4 w-4 text-green-500" />
              {{ submissionStats.accepted }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header p-4 pb-2">
            <div class="ui-card-description text-xs">오답 제출</div>
            <div class="ui-card-title flex items-center gap-1 text-xl">
              <XCircle class="h-4 w-4 text-red-500" />
              {{ submissionStats.total - submissionStats.accepted }}
            </div>
          </div>
        </div>
      </div>

      <div class="ui-card mb-8">
        <div class="ui-card-header pb-2">
          <div class="ui-card-title text-base">오류 유형별 통계</div>
        </div>
        <div class="ui-card-content">
          <div class="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
            <div class="flex items-center gap-2">
              <Clock class="h-4 w-4 text-orange-500" />
              <div>
                <div class="text-xs text-muted-foreground">시간 초과</div>
                <div class="font-semibold">{{ submissionStats.timeLimitExceeded }}</div>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <Database class="h-4 w-4 text-purple-500" />
              <div>
                <div class="text-xs text-muted-foreground">메모리 초과</div>
                <div class="font-semibold">{{ submissionStats.memoryLimitExceeded }}</div>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <XCircle class="h-4 w-4 text-yellow-500" />
              <div>
                <div class="text-xs text-muted-foreground">출력 초과</div>
                <div class="font-semibold">{{ submissionStats.outputLimitExceeded }}</div>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <XCircle class="h-4 w-4 text-red-500" />
              <div>
                <div class="text-xs text-muted-foreground">런타임 에러</div>
                <div class="font-semibold">{{ submissionStats.runtimeError }}</div>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <XCircle class="h-4 w-4 text-gray-500" />
              <div>
                <div class="text-xs text-muted-foreground">컴파일 에러</div>
                <div class="font-semibold">{{ submissionStats.compileError }}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="mb-8 grid gap-6 md:grid-cols-2">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-title flex items-center gap-2 text-base">
              <CheckCircle class="h-4 w-4 text-green-500" />
              해결한 문제 ({{ solvedPagination.total }})
            </div>
          </div>
          <div class="ui-card-content">
            <p v-if="solvedProblems.length === 0" class="text-sm text-muted-foreground">아직 해결한 문제가 없습니다.</p>
            <div v-else class="flex flex-wrap gap-1">
              <NuxtLink
                v-for="problem in solvedProblems"
                :key="problem.number"
                :to="`/problems/${problem.number}`"
                class="bg-green-500/10 px-1.5 py-0.5 font-mono text-xs text-green-600 transition-colors hover:bg-green-500/20"
              >
                #{{ problem.number }}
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
              시도했지만 못 푼 문제 ({{ attemptedPagination.total }})
            </div>
          </div>
          <div class="ui-card-content">
            <p v-if="attemptedProblems.length === 0" class="text-sm text-muted-foreground">해당 문제가 없습니다.</p>
            <div v-else class="flex flex-wrap gap-1">
              <NuxtLink
                v-for="problem in attemptedProblems"
                :key="problem.number"
                :to="`/problems/${problem.number}`"
                class="bg-red-500/10 px-1.5 py-0.5 font-mono text-xs text-red-600 transition-colors hover:bg-red-500/20"
              >
                #{{ problem.number }}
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
            제출 현황
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'workbooks' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'workbooks'"
          >
            문제집
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'posts' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'posts'"
          >
            게시글
          </button>
        </div>
      </div>

      <div v-if="activeTab === 'submissions'">
        <div v-if="userSubmissions.length === 0" class="ui-empty">아직 제출 기록이 없습니다.</div>
        <div v-else class="divide-y divide-border border border-border">
          <div
            v-for="submission in userSubmissions"
            :key="submission.id"
            class="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <NuxtLink :to="`/problems/${submission.problem.number}`" class="font-medium hover:underline">
                {{ submission.problem.title }}
              </NuxtLink>
              <p class="text-sm text-muted-foreground">{{ formatDateTime(submission.submittedAt) }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 sm:gap-4">
              <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(submission.languageKey) }}</span>
              <span :class="['ui-badge ui-badge-outline', getVerdictClass(submission.status, submission.verdict)]">
                {{ getVerdictLabel(submission.status, submission.verdict) }}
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
        <div v-if="userWorkbooks.length === 0" class="ui-empty">생성한 문제집이 없습니다.</div>
        <div v-else class="grid gap-4 sm:grid-cols-2">
          <NuxtLink v-for="workbook in userWorkbooks" :key="workbook.id" :to="`/workbooks/${workbook.id}`">
            <div class="ui-card h-full transition-colors hover:border-foreground/20">
              <div class="ui-card-header">
                <div class="ui-card-title text-lg">{{ workbook.title }}</div>
                <div class="ui-card-description line-clamp-2">
                  {{ workbook.description || '설명이 없습니다.' }}
                </div>
              </div>
              <div class="ui-card-content">
                <div class="text-sm text-muted-foreground">{{ workbook.problemCount }}문제</div>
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
        <div v-if="userPosts.length === 0" class="ui-empty">작성한 게시글이 없습니다.</div>
        <div v-else class="divide-y divide-border border border-border">
          <NuxtLink
            v-for="post in userPosts"
            :key="post.id"
            :to="`/board/${post.id}`"
            class="block p-4 transition-colors hover:bg-muted/50"
          >
            <h4 class="mb-1 font-medium">{{ post.title }}</h4>
            <div class="text-sm text-muted-foreground">
              {{ formatDate(post.createdAt) }} · 조회 {{ post.viewCount }} · 댓글 {{ post.commentCount }}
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
      <div class="ui-empty">사용자를 찾을 수 없습니다.</div>
    </main>
  </div>
</template>

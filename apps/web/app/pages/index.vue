<script setup lang="ts">
import { ArrowRight, BookOpen, Code, MessageSquare, Target, Trophy, Users, Zap } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '홈', en: 'Home' } })

const runtimeConfig = useRuntimeConfig()
const { user } = useSession()
const { locale, text } = useLocale()
const { getTierClass, hasProblemTier } = useUi()
const { getProblemDisplayNumber, getProblemPath, rememberProblemReturn } = useProblemNavigation()

const rankingCurrentHandle = computed(() => user.value?.handle ?? '')

const { data: problemsData } = await useAsyncData('home-problems', () => useApi<any>('/problems?page=1&pageSize=5&publicOnly=1&sort=newest'))
const { data: rankingsData, status: rankingsStatus } = useLazyAsyncData(
  'home-rankings',
  () => useApi<any>(`/rankings/users?page=1&pageSize=5${rankingCurrentHandle.value ? `&currentHandle=${encodeURIComponent(rankingCurrentHandle.value)}` : ''}`),
  { watch: [rankingCurrentHandle] },
)
const { data: workbooksData, status: workbooksStatus } = await useAsyncData(
  'home-workbooks',
  () => useApi<any>('/workbooks?page=1&pageSize=3'),
)
const { data: submissionsData } = await useAsyncData(
  'home-submissions',
  () => useApi<any>('/submissions?page=1&pageSize=1&publicOnly=1'),
)
const { data: postsData, status: postsStatus } = await useAsyncData(
  'home-posts',
  () => useApi<any>('/posts?page=1&pageSize=3'),
)

const problems = computed(() => problemsData.value?.items ?? [])
const rankings = computed(() => rankingsData.value?.items ?? [])
const workbooks = computed(() => workbooksData.value?.items ?? [])
const posts = computed(() => postsData.value?.items ?? [])
const rankingsLoading = computed(() => rankingsStatus.value === 'pending')
const workbooksLoading = computed(() => workbooksStatus.value === 'pending')
const postsLoading = computed(() => postsStatus.value === 'pending')

const totals = computed(() => ({
  problems: problemsData.value?.pagination?.total ?? null,
  workbooks: workbooksData.value?.pagination?.total ?? null,
  submissions: submissionsData.value?.pagination?.total ?? null,
}))

const formatTotal = (value: number | null) => value == null ? '-' : value.toLocaleString()

const structuredData = computed(() => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'Leesu Online Judge',
  url: runtimeConfig.public.siteUrl || 'https://algohub.example.com',
  description: text(
    '알고리즘 문제 풀이와 채점을 제공하는 온라인 저지 플랫폼입니다.',
    'An online judge platform for solving algorithm problems and receiving judged results.',
  ),
  inLanguage: locale.value === 'en' ? 'en-US' : 'ko-KR',
}))

useHead(() => ({
  script: [
    {
      id: 'leesu-online-judge-structured-data',
      type: 'application/ld+json',
      children: JSON.stringify(structuredData.value),
    },
  ],
}))
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main>
      <section class="border-b border-border">
        <div class="mx-auto max-w-7xl px-4 py-16 md:py-24">
          <div class="max-w-3xl">
            <h1 class="mb-4 text-3xl font-bold leading-tight text-balance sm:text-4xl md:text-5xl">
              {{ text('알고리즘 문제를 풀고', 'Solve algorithm problems') }}
              <br />
              {{ text('실력을 기록하세요', 'and track your growth') }}
            </h1>
            <p class="mb-8 max-w-xl text-lg text-muted-foreground">
              {{ text('실제 채점 환경에서 제출하고, 질문을 나누며, 랭킹으로 성장 흐름을 확인할 수 있습니다.', 'Submit in a real judged environment, ask questions, and measure your progress through rankings.') }}
            </p>
            <div class="flex flex-wrap gap-4">
              <template v-if="user">
                <NuxtLink to="/problems" class="ui-button ui-button-default ui-button-size-lg">
                  {{ text('문제 풀기', 'Solve problems') }}
                  <ArrowRight class="h-4 w-4" />
                </NuxtLink>
              </template>
              <template v-else>
                <NuxtLink to="/register" class="ui-button ui-button-default ui-button-size-lg">
                  {{ text('시작하기', 'Get started') }}
                </NuxtLink>
                <NuxtLink to="/problems" class="ui-button ui-button-outline ui-button-size-lg">
                  {{ text('문제 둘러보기', 'Browse problems') }}
                </NuxtLink>
              </template>
            </div>
          </div>
        </div>
      </section>

      <section class="border-b border-border bg-muted/30">
        <div class="mx-auto max-w-7xl px-4 py-12">
          <div class="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            <div class="text-center">
              <div class="mb-1 text-3xl font-bold">{{ formatTotal(totals.problems) }}</div>
              <div class="text-sm text-muted-foreground">{{ text('문제', 'Problems') }}</div>
            </div>
            <div class="text-center">
              <div class="mb-1 text-3xl font-bold">{{ formatTotal(totals.workbooks) }}</div>
              <div class="text-sm text-muted-foreground">{{ text('문제집', 'Workbooks') }}</div>
            </div>
            <div class="text-center sm:col-span-2 lg:col-span-1">
              <div class="mb-1 text-3xl font-bold">{{ formatTotal(totals.submissions) }}</div>
              <div class="text-sm text-muted-foreground">{{ text('누적 제출', 'Submissions') }}</div>
            </div>
          </div>
        </div>
      </section>

      <section class="border-b border-border">
        <div class="mx-auto max-w-7xl px-4 py-16">
          <h2 class="mb-8 text-center text-2xl font-bold">{{ text('Leesu Online Judge 기능', 'What Leesu Online Judge offers') }}</h2>
          <div class="grid gap-6 md:grid-cols-3">
            <div class="ui-card">
              <div class="ui-card-header">
                <Target class="mb-2 h-8 w-8" />
                <div class="ui-card-title">{{ text('단계별 문제', 'Progressive problems') }}</div>
                <div class="ui-card-description">{{ text('기초 구현부터 심화 알고리즘까지 단계별로 풀 수 있습니다.', 'Practice in a clear progression from fundamentals to advanced algorithms.') }}</div>
              </div>
            </div>
            <div class="ui-card">
              <div class="ui-card-header">
                <Zap class="mb-2 h-8 w-8" />
                <div class="ui-card-title">{{ text('즉시 채점', 'Fast judging') }}</div>
                <div class="ui-card-description">{{ text('제출 직후 실행 결과와 피드백을 확인할 수 있습니다.', 'See runtime feedback and judged results right after you submit.') }}</div>
              </div>
            </div>
            <div class="ui-card">
              <div class="ui-card-header">
                <Users class="mb-2 h-8 w-8" />
                <div class="ui-card-title">{{ text('커뮤니티', 'Community') }}</div>
                <div class="ui-card-description">{{ text('문제별 토론과 게시판으로 질문과 학습 기록을 나눌 수 있습니다.', 'Ask questions and share learning notes through problem discussions and boards.') }}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="mx-auto max-w-7xl px-4 py-12">
        <div class="grid gap-8 lg:grid-cols-3">
          <div class="lg:col-span-2">
            <div class="mb-4 flex items-center justify-between">
              <h2 class="flex items-center gap-2 text-xl font-bold">
                <Code class="h-5 w-5" />
                {{ text('최신 문제', 'Latest problems') }}
              </h2>
              <NuxtLink to="/problems" class="ui-button ui-button-ghost ui-button-size-sm">
                {{ text('전체 보기', 'View all') }}
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="divide-y divide-border border border-border">
              <NuxtLink
                v-for="problem in problems"
                :key="problem.id"
                :to="getProblemPath(problem)"
                class="flex flex-col gap-2 p-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between"
                @click="rememberProblemReturn(problem)"
              >
                <div>
                  <span class="mr-2 font-mono text-sm text-muted-foreground">#{{ getProblemDisplayNumber(problem) }}</span>
                  <span class="font-medium">{{ problem.title }}</span>
                </div>
                <span
                  v-if="hasProblemTier(problem.problemTier)"
                  :class="['ui-badge ui-badge-outline', getTierClass(problem.problemTier)]"
                >
                  {{ problem.problemTier }}
                </span>
              </NuxtLink>
            </div>
          </div>

          <div>
            <div class="mb-4 flex items-center justify-between">
              <h2 class="flex items-center gap-2 text-xl font-bold">
                <Trophy class="h-5 w-5" />
                {{ text('랭킹', 'Ranking') }}
              </h2>
              <NuxtLink to="/ranking" class="ui-button ui-button-ghost ui-button-size-sm">
                {{ text('전체 보기', 'View all') }}
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="divide-y divide-border border border-border">
              <div v-if="rankingsLoading && rankings.length === 0" class="p-4 text-sm text-muted-foreground">
                {{ text('랭킹을 불러오는 중입니다.', 'Loading rankings.') }}
              </div>
              <NuxtLink
                v-for="entry in rankings"
                :key="entry.handle"
                :to="`/profile/${entry.handle}`"
                class="flex items-center gap-4 p-4 transition-colors hover:bg-muted/50"
              >
                <span
                  :class="[
                    'w-6 font-bold',
                    entry.rank === 1 ? 'text-yellow-500' : entry.rank === 2 ? 'text-gray-400' : entry.rank === 3 ? 'text-amber-600' : '',
                  ]"
                >
                  #{{ entry.rank }}
                </span>
                <div class="flex-1">
                  <div class="font-medium">{{ entry.displayName }}</div>
                  <div class="text-xs text-muted-foreground">
                    {{ text('{score}점 · {count}문제 해결', '{score} pts · {count} solved', { score: entry.score, count: entry.solvedCount }) }}
                  </div>
                </div>
                <span :class="['ui-badge ui-badge-outline', getTierClass(entry.userTier)]">
                  {{ entry.userTier }}
                </span>
              </NuxtLink>
            </div>
          </div>
        </div>

        <div class="mt-12 grid gap-8 md:grid-cols-2">
          <div>
            <div class="mb-4 flex items-center justify-between">
              <h2 class="flex items-center gap-2 text-xl font-bold">
                <BookOpen class="h-5 w-5" />
                {{ text('인기 문제집', 'Popular workbooks') }}
              </h2>
              <NuxtLink to="/workbooks" class="ui-button ui-button-ghost ui-button-size-sm">
                {{ text('전체 보기', 'View all') }}
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="space-y-4">
              <div v-if="workbooksLoading && workbooks.length === 0" class="ui-card p-4 text-sm text-muted-foreground">
                {{ text('문제집을 불러오는 중입니다.', 'Loading workbooks.') }}
              </div>
              <NuxtLink v-for="workbook in workbooks" :key="workbook.id" :to="`/workbooks/${workbook.id}`">
                <div class="ui-card transition-colors hover:border-foreground/20">
                  <div class="ui-card-header pb-2">
                    <div class="ui-card-title text-base">{{ workbook.title }}</div>
                    <div class="ui-card-description line-clamp-1">
                      {{ workbook.description || text('설명이 없습니다.', 'No description.') }}
                    </div>
                  </div>
                  <div class="ui-card-content">
                    <div class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                      <span>{{ text('{count}문제', '{count} problems', { count: workbook.problemCount }) }}</span>
                      <span>{{ text('{count} 좋아요', '{count} likes', { count: workbook.likeCount }) }}</span>
                    </div>
                  </div>
                </div>
              </NuxtLink>
            </div>
          </div>

          <div>
            <div class="mb-4 flex items-center justify-between">
              <h2 class="flex items-center gap-2 text-xl font-bold">
                <MessageSquare class="h-5 w-5" />
                {{ text('최신 게시글', 'Latest posts') }}
              </h2>
              <NuxtLink to="/board" class="ui-button ui-button-ghost ui-button-size-sm">
                {{ text('전체 보기', 'View all') }}
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="divide-y divide-border border border-border">
              <div v-if="postsLoading && posts.length === 0" class="p-4 text-sm text-muted-foreground">
                {{ text('게시글을 불러오는 중입니다.', 'Loading posts.') }}
              </div>
              <NuxtLink
                v-for="post in posts"
                :key="post.id"
                :to="`/board/${post.id}`"
                class="block p-4 transition-colors hover:bg-muted/50"
              >
                <h4 class="mb-1 line-clamp-1 font-medium">{{ post.title }}</h4>
                <div class="flex items-center gap-2 text-sm text-muted-foreground">
                  <span>{{ post.author.displayName }}</span>
                  <span>·</span>
                  <span>{{ text('댓글 {count}', '{count} comments', { count: post.commentCount }) }}</span>
                </div>
              </NuxtLink>
            </div>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ArrowRight, BookOpen, Code, MessageSquare, Target, Trophy, Users, Zap } from 'lucide-vue-next'

definePageMeta({ title: '홈' })

const runtimeConfig = useRuntimeConfig()
const { user, fetchMe } = useSession()
const { getTierClass } = useUi()

await fetchMe()

const [{ data: problemsData }, { data: rankingsData }, { data: workbooksData }, { data: postsData }] =
  await Promise.all([
    useAsyncData('home-problems', () => useApi<any>('/problems?pageSize=5')),
    useAsyncData('home-rankings', () => useApi<any>('/rankings/users')),
    useAsyncData('home-workbooks', () => useApi<any>('/workbooks')),
    useAsyncData('home-posts', () => useApi<any>('/posts?pageSize=3')),
  ])

const problems = computed(() => problemsData.value?.items ?? [])
const rankings = computed(() => (rankingsData.value?.items ?? []).slice(0, 5))
const workbooks = computed(() => (workbooksData.value?.items ?? []).slice(0, 3))
const posts = computed(() => (postsData.value?.items ?? []).slice(0, 3))

const structuredData = computed(() => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'AlgoHub',
  url: runtimeConfig.public.siteUrl || 'https://algohub.example.com',
  description: '알고리즘 문제 풀이와 채점을 제공하는 온라인 저지 플랫폼',
  inLanguage: 'ko-KR',
}))

useHead({
  script: [
    {
      id: 'algohub-structured-data',
      type: 'application/ld+json',
      children: JSON.stringify(structuredData.value),
    },
  ],
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main>
      <section class="border-b border-border">
        <div class="mx-auto max-w-7xl px-4 py-16 md:py-24">
          <div class="max-w-3xl">
            <h1 class="mb-4 text-3xl font-bold leading-tight text-balance sm:text-4xl md:text-5xl">
              알고리즘 문제를 풀고
              <br />
              실력을 꾸준히 올리세요
            </h1>
            <p class="mb-8 max-w-xl text-lg text-muted-foreground">
              실제 채점 환경에서 제출하고, 풀이를 공유하고, 랭킹으로 성장 흐름을 확인할 수 있습니다.
            </p>
            <div class="flex flex-wrap gap-4">
              <template v-if="user">
                <NuxtLink to="/problems" class="ui-button ui-button-default ui-button-size-lg">
                  문제 풀기
                  <ArrowRight class="h-4 w-4" />
                </NuxtLink>
              </template>
              <template v-else>
                <NuxtLink to="/register" class="ui-button ui-button-default ui-button-size-lg">
                  시작하기
                </NuxtLink>
                <NuxtLink to="/problems" class="ui-button ui-button-outline ui-button-size-lg">
                  문제 둘러보기
                </NuxtLink>
              </template>
            </div>
          </div>
        </div>
      </section>

      <section class="border-b border-border bg-muted/30">
        <div class="mx-auto max-w-7xl px-4 py-12">
          <div class="grid grid-cols-2 gap-8 md:grid-cols-4">
            <div class="text-center">
              <div class="mb-1 text-3xl font-bold">{{ problems.length }}+</div>
              <div class="text-sm text-muted-foreground">문제</div>
            </div>
            <div class="text-center">
              <div class="mb-1 text-3xl font-bold">{{ rankings.length }}+</div>
              <div class="text-sm text-muted-foreground">사용자</div>
            </div>
            <div class="text-center">
              <div class="mb-1 text-3xl font-bold">{{ workbooks.length }}+</div>
              <div class="text-sm text-muted-foreground">문제집</div>
            </div>
            <div class="text-center">
              <div class="mb-1 text-3xl font-bold">{{ posts.length }}+</div>
              <div class="text-sm text-muted-foreground">게시글</div>
            </div>
          </div>
        </div>
      </section>

      <section class="border-b border-border">
        <div class="mx-auto max-w-7xl px-4 py-16">
          <h2 class="mb-8 text-center text-2xl font-bold">AlgoHub 기능</h2>
          <div class="grid gap-6 md:grid-cols-3">
            <div class="ui-card">
              <div class="ui-card-header">
                <Target class="mb-2 h-8 w-8" />
                <div class="ui-card-title">선별된 문제</div>
                <div class="ui-card-description">기초 출력부터 구현, 자료구조까지 단계별로 풀 수 있습니다.</div>
              </div>
            </div>
            <div class="ui-card">
              <div class="ui-card-header">
                <Zap class="mb-2 h-8 w-8" />
                <div class="ui-card-title">즉시 채점</div>
                <div class="ui-card-description">제출 직후 실행 결과와 언어별 피드백을 확인할 수 있습니다.</div>
              </div>
            </div>
            <div class="ui-card">
              <div class="ui-card-header">
                <Users class="mb-2 h-8 w-8" />
                <div class="ui-card-title">커뮤니티</div>
                <div class="ui-card-description">문제별 토론과 게시판으로 풀이 아이디어를 공유할 수 있습니다.</div>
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
                최신 문제
              </h2>
              <NuxtLink to="/problems" class="ui-button ui-button-ghost ui-button-size-sm">
                전체 보기
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="divide-y divide-border border border-border">
              <NuxtLink
                v-for="problem in problems"
                :key="problem.id"
                :to="`/problems/${problem.number}`"
                class="flex flex-col gap-2 p-4 transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <span class="mr-2 font-mono text-sm text-muted-foreground">#{{ problem.number }}</span>
                  <span class="font-medium">{{ problem.title }}</span>
                </div>
                <span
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
                랭킹
              </h2>
              <NuxtLink to="/ranking" class="ui-button ui-button-ghost ui-button-size-sm">
                전체 보기
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="divide-y divide-border border border-border">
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
                    {{ entry.score }}점 · {{ entry.solvedCount }}문제 해결
                  </div>
                </div>
                <span
                  :class="['ui-badge ui-badge-outline', getTierClass(entry.userTier)]"
                >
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
                인기 문제집
              </h2>
              <NuxtLink to="/workbooks" class="ui-button ui-button-ghost ui-button-size-sm">
                전체 보기
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="space-y-4">
              <NuxtLink v-for="workbook in workbooks" :key="workbook.slug" :to="`/workbooks/${workbook.slug}`">
                <div class="ui-card transition-colors hover:border-foreground/20">
                  <div class="ui-card-header pb-2">
                    <div class="ui-card-title text-base">{{ workbook.title }}</div>
                    <div class="ui-card-description line-clamp-1">
                      {{ workbook.description || '설명이 아직 등록되지 않았습니다.' }}
                    </div>
                  </div>
                  <div class="ui-card-content">
                    <div class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                      <span>{{ workbook.problemCount }}개 문제</span>
                      <span>{{ workbook.likeCount }}개 좋아요</span>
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
                최신 게시글
              </h2>
              <NuxtLink to="/board" class="ui-button ui-button-ghost ui-button-size-sm">
                전체 보기
                <ArrowRight class="h-4 w-4" />
              </NuxtLink>
            </div>
            <div class="divide-y divide-border border border-border">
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
                  <span>댓글 {{ post.commentCount }}</span>
                </div>
              </NuxtLink>
            </div>
          </div>
        </div>
      </div>

      <section v-if="!user" class="border-t border-border bg-muted/30">
        <div class="mx-auto max-w-7xl px-4 py-16 text-center">
          <h2 class="mb-4 text-2xl font-bold">지금 바로 시작하세요</h2>
          <p class="mx-auto mb-8 max-w-lg text-muted-foreground">
            꾸준한 제출과 문제 풀이 기록으로 실력을 쌓아 보세요.
          </p>
          <NuxtLink to="/register" class="ui-button ui-button-default ui-button-size-lg">
            무료 계정 만들기
          </NuxtLink>
        </div>
      </section>
    </main>

    <AppFooter />
  </div>
</template>

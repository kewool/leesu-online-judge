<script setup lang="ts">
import { Eye, MessageSquare, Plus } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '게시판', en: 'Board' } })

const { user } = useSession()
const { text } = useLocale()
const { formatRelativeDate } = useUi()
const { getProblemDisplayNumber } = useProblemNavigation()

const activeTab = ref<'all' | 'general' | 'problem' | 'qna' | 'notice' | 'tips'>('all')
const search = ref('')
const page = ref(1)
const pageSize = 15

watch([activeTab, search], () => {
  page.value = 1
})

const queryString = computed(() => {
  const params = new URLSearchParams({
    page: String(page.value),
    pageSize: String(pageSize),
  })

  if (search.value.trim()) {
    params.set('search', search.value.trim())
  }

  if (activeTab.value !== 'all') {
    params.set('kind', activeTab.value)
  }

  return params.toString()
})

const { data, pending, refresh } = useLazyAsyncData(
  () => `board-page-posts-${queryString.value}`,
  () => useApi<any>(`/posts?${queryString.value}`),
  { watch: [queryString] },
)

const boardLabels = computed<Record<'general' | 'problem' | 'qna' | 'notice' | 'tips', string>>(() => ({
  general: text('자유', 'General'),
  problem: text('문제 토론', 'Problem'),
  qna: text('질문/도움', 'Q&A'),
  notice: text('공지사항', 'Notice'),
  tips: text('팁', 'Tips'),
}))

function getBoardType(post: any) {
  if (post.board?.kind === 'NOTICE') return 'notice'
  if (post.board?.kind === 'TIPS') return 'tips'
  if (post.board?.kind === 'QNA') return 'qna'
  if (post.problem) return 'problem'
  return 'general'
}

const posts = computed(() =>
  (data.value?.items ?? []).map((post: any) => ({
    ...post,
    boardType: getBoardType(post),
  })),
)
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })
const postsLoading = computed(() => pending.value && !data.value)

const tabs = computed(() => [
  { key: 'all', label: text('전체', 'All') },
  { key: 'general', label: text('자유', 'General') },
  { key: 'problem', label: text('문제', 'Problem') },
  { key: 'qna', label: text('질문', 'Q&A') },
  { key: 'tips', label: text('팁', 'Tips') },
  { key: 'notice', label: text('공지사항', 'Notice') },
] as const)
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="page-header-responsive">
        <div>
          <h1 class="mb-2 text-3xl font-bold">{{ text('게시판', 'Board') }}</h1>
          <p class="text-muted-foreground">{{ text('문제 토론과 질문, 공지사항, 팁을 확인할 수 있습니다.', 'Read problem discussions, questions, notices, and tips.') }}</p>
        </div>
        <NuxtLink
          v-if="user"
          to="/board/new"
          class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
        >
          <Plus class="h-4 w-4" />
          {{ text('글 작성', 'Write post') }}
        </NuxtLink>
      </div>

      <div class="mb-6 flex flex-col gap-4 sm:flex-row">
        <div class="ui-tabs-list">
          <button
            v-for="tab in tabs"
            :key="tab.key"
            type="button"
            :class="['ui-tabs-trigger', activeTab === tab.key ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>

        <div class="flex flex-1 gap-2 sm:max-w-xl">
          <input
            v-model="search"
            type="search"
            :placeholder="text('게시글 검색', 'Search posts')"
            class="ui-input"
          />
          <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="refresh()">
            {{ text('새로고침', 'Refresh') }}
          </button>
        </div>
      </div>

      <div v-if="postsLoading" class="border border-border py-12 text-center text-muted-foreground">
        {{ text('게시글을 불러오는 중입니다.', 'Loading posts...') }}
      </div>

      <div v-else-if="posts.length === 0" class="border border-border py-12 text-center text-muted-foreground">
        {{ text('게시글이 없습니다.', 'There are no posts.') }}
      </div>

      <template v-else>
        <div class="space-y-3 md:hidden">
          <NuxtLink
            v-for="post in posts"
            :key="post.id"
            :to="`/board/${post.id}`"
            class="block border border-border p-4 transition-colors hover:bg-muted/50"
          >
            <div class="mb-3 flex items-start justify-between gap-3">
              <span class="ui-badge ui-badge-secondary text-xs">
                {{ boardLabels[post.boardType] }}
              </span>
              <span class="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{{ formatRelativeDate(post.createdAt) }}</span>
            </div>

            <div class="break-keep font-medium leading-6 [overflow-wrap:anywhere]">
              {{ post.title }}
            </div>

            <div class="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
              <span>{{ post.board.title }}</span>
              <span v-if="post.problem" class="flex min-w-0 flex-wrap items-center gap-1 break-keep [overflow-wrap:anywhere]">
                <span>#{{ getProblemDisplayNumber(post.problem) }} {{ post.problem.title }}</span>
                <ProblemVisibilityBadge :visibility="post.problem.visibility" />
              </span>
            </div>

            <div class="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {{ post.author.displayName }}
              </span>
              <div class="flex items-center gap-3">
                <span class="flex items-center gap-1">
                  <Eye class="h-3 w-3" />
                  {{ post.viewCount }}
                </span>
                <span class="flex items-center gap-1">
                  <MessageSquare class="h-3 w-3" />
                  {{ post.commentCount }}
                </span>
              </div>
            </div>
          </NuxtLink>
        </div>

        <div class="hidden overflow-x-auto border border-border md:block">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 w-24 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('분류', 'Type') }}</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('제목', 'Title') }}</th>
              <th class="hidden h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">{{ text('작성자', 'Author') }}</th>
              <th class="hidden h-12 w-28 px-4 text-center align-middle font-medium text-muted-foreground md:table-cell">{{ text('통계', 'Stats') }}</th>
              <th class="h-12 w-32 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('날짜', 'Date') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="post in posts" :key="post.id" class="border-b transition-colors hover:bg-muted/50">
              <td class="p-4 align-middle">
                <span class="ui-badge ui-badge-secondary text-xs">
                  {{ boardLabels[post.boardType] }}
                </span>
              </td>
              <td class="p-4 align-middle">
                <NuxtLink :to="`/board/${post.id}`" class="font-medium hover:underline">
                  {{ post.title }}
                </NuxtLink>
                <div v-if="post.problem" class="mt-1">
                  <ProblemVisibilityBadge :visibility="post.problem.visibility" />
                </div>
                <div class="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>{{ text('게시판 {title}', 'Board {title}', { title: post.board.title }) }}</span>
                  <span v-if="post.problem">{{ text('문제 #{number} {title}', 'Problem #{number} {title}', { number: getProblemDisplayNumber(post.problem), title: post.problem.title }) }}</span>
                </div>
              </td>
              <td class="hidden p-4 align-middle md:table-cell">
                <NuxtLink :to="`/profile/${post.author.handle}`" class="text-muted-foreground hover:text-foreground">
                  {{ post.author.displayName }}
                </NuxtLink>
              </td>
              <td class="hidden p-4 align-middle md:table-cell">
                <div class="flex items-center justify-center gap-3 text-xs text-muted-foreground">
                  <span class="flex items-center gap-1">
                    <Eye class="h-3 w-3" />
                    {{ post.viewCount }}
                  </span>
                  <span class="flex items-center gap-1">
                    <MessageSquare class="h-3 w-3" />
                    {{ post.commentCount }}
                  </span>
                </div>
              </td>
              <td class="whitespace-nowrap p-4 text-right align-middle text-sm text-muted-foreground">
                {{ formatRelativeDate(post.createdAt) }}
              </td>
            </tr>
          </tbody>
        </table>
        </div>
      </template>

      <PaginationControls
        v-model:page="page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
      />
    </main>
  </div>
</template>

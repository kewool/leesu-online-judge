<script setup lang="ts">
import { Eye, MessageSquare, Plus } from 'lucide-vue-next'

definePageMeta({ title: '게시판' })

const { user, fetchMe } = useSession()
const { formatRelativeDate } = useUi()

await fetchMe()

const { data } = await useAsyncData('board-page-posts', () => useApi<any>('/posts?pageSize=100'))

const activeTab = ref<'all' | 'general' | 'problem' | 'qna' | 'tips'>('all')
const search = ref('')
const page = ref(1)
const itemsPerPage = 15

function getBoardType(post: any) {
  const slug = String(post.board?.slug || '').toLowerCase()
  const title = String(post.board?.title || '').toLowerCase()

  if (post.problem) return 'problem'
  if (slug.includes('qna') || title.includes('질문')) return 'qna'
  if (slug.includes('tip') || slug.includes('announce') || title.includes('공지')) return 'tips'
  return 'general'
}

const boardLabels: Record<'general' | 'problem' | 'qna' | 'tips', string> = {
  general: '자유',
  problem: '문제 토론',
  qna: '질문/답변',
  tips: '공지/팁',
}

const posts = computed(() =>
  (data.value?.items ?? []).map((post: any) => ({
    ...post,
    boardType: getBoardType(post),
  })),
)

const filteredPosts = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  return posts.value.filter((post: any) => {
    const matchesTab = activeTab.value === 'all' || post.boardType === activeTab.value
    const matchesSearch =
      !keyword ||
      post.title.toLowerCase().includes(keyword) ||
      post.author.displayName.toLowerCase().includes(keyword) ||
      post.author.handle.toLowerCase().includes(keyword) ||
      (post.problem?.title || '').toLowerCase().includes(keyword)
    return matchesTab && matchesSearch
  })
})

const total = computed(() => filteredPosts.value.length)
const paginatedPosts = computed(() => {
  const start = (page.value - 1) * itemsPerPage
  return filteredPosts.value.slice(start, start + itemsPerPage)
})

watch([activeTab, search], () => {
  page.value = 1
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="page-header-responsive">
        <div>
          <h1 class="mb-2 text-3xl font-bold">게시판</h1>
          <p class="text-muted-foreground">문제 토론과 질문, 공지를 확인하세요.</p>
        </div>
        <NuxtLink
          v-if="user"
          to="/board/new"
          class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
        >
          <Plus class="h-4 w-4" />
          글 작성
        </NuxtLink>
      </div>

      <div class="mb-6 flex flex-col gap-4 sm:flex-row">
        <div class="ui-tabs-list">
          <button
            v-for="tab in ['all', 'general', 'problem', 'qna', 'tips']"
            :key="tab"
            type="button"
            :class="['ui-tabs-trigger', activeTab === tab ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = tab as typeof activeTab"
          >
            {{
              tab === 'all'
                ? '전체'
                : tab === 'general'
                  ? '자유'
                  : tab === 'problem'
                    ? '문제'
                    : tab === 'qna'
                      ? '질문'
                      : '공지/팁'
            }}
          </button>
        </div>

        <div class="relative flex-1 sm:max-w-md">
          <input v-model="search" type="search" placeholder="게시글 검색..." class="ui-input" />
        </div>
      </div>

      <div v-if="paginatedPosts.length === 0" class="border border-border py-12 text-center text-muted-foreground">
        게시글이 없습니다.
      </div>

      <div v-else class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 w-24 px-4 text-left align-middle font-medium text-muted-foreground">분류</th>
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">제목</th>
              <th class="hidden h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">작성자</th>
              <th class="hidden h-12 w-28 px-4 text-center align-middle font-medium text-muted-foreground md:table-cell">통계</th>
              <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">날짜</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="post in paginatedPosts" :key="post.id" class="border-b transition-colors hover:bg-muted/50">
              <td class="p-4 align-middle">
                <span class="ui-badge ui-badge-secondary text-xs">
                  {{ boardLabels[post.boardType] }}
                </span>
              </td>
              <td class="p-4 align-middle">
                <NuxtLink :to="`/board/${post.id}`" class="font-medium hover:underline">
                  {{ post.title }}
                </NuxtLink>
                <div class="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span>게시판 {{ post.board.title }}</span>
                  <span v-if="post.problem">· 문제 #{{ post.problem.number }} {{ post.problem.title }}</span>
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
              <td class="p-4 text-right align-middle text-sm text-muted-foreground">
                {{ formatRelativeDate(post.createdAt) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <PaginationControls v-model:page="page" :page-size="itemsPerPage" :total="total" />
    </main>
  </div>
</template>

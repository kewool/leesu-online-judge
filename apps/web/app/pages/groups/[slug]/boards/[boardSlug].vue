<script setup lang="ts">
import { MessageSquare, Plus } from 'lucide-vue-next'

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const boardSlug = computed(() => String(route.params.boardSlug))
const { user } = useSession()
const { text } = useLocale()
const { formatDate } = useUi()

const { data, refresh } = await useAsyncData(
  () => `group-board-posts-${slug.value}-${boardSlug.value}`,
  () => useApi<any>(`/groups/${slug.value}/boards/${boardSlug.value}/posts`),
  { watch: [slug, boardSlug] },
)

const board = computed(() => data.value?.board)
const posts = computed(() => data.value?.posts ?? [])
const showCreate = ref(false)
const saving = ref(false)
const form = reactive({ title: '', contentMd: '' })

async function createPost() {
  if (!form.title.trim() || !form.contentMd.trim()) return

  saving.value = true
  try {
    const response = await useApi<any>(`/groups/${slug.value}/boards/${boardSlug.value}/posts`, {
      method: 'POST',
      body: { ...form },
    })
    await navigateTo(`/board/${response.post.id}`)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="board" class="page-container">
      <NuxtLink :to="`/groups/${slug}/boards`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('게시판 목록으로 돌아가기', 'Back to boards') }}
      </NuxtLink>

      <div class="page-header-responsive">
        <div>
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h1 class="text-3xl font-bold">{{ board.title }}</h1>
            <span class="ui-badge ui-badge-secondary">{{ board.kind }}</span>
          </div>
          <p class="text-muted-foreground">{{ board.description || text('설명이 없습니다.', 'No description.') }}</p>
        </div>
        <button v-if="user" class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto" @click="showCreate = !showCreate">
          <Plus class="h-4 w-4" />
          {{ showCreate ? text('목록 보기', 'Show list') : text('글 작성', 'Write post') }}
        </button>
      </div>

      <section v-if="showCreate" class="mb-6 overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div class="border-b border-border/80 bg-muted/20 px-6 py-6 sm:px-8">
          <h2 class="text-2xl font-semibold tracking-tight text-foreground">{{ text('글 작성', 'Write post') }}</h2>
          <p class="mt-2 text-sm text-muted-foreground">
            {{ text('이 그룹 게시판에 글을 작성합니다.', 'Write a post in this group board.') }}
          </p>
        </div>

        <form class="space-y-8 px-6 py-6 sm:px-8 sm:py-8" @submit.prevent="createPost">
          <div class="space-y-2">
            <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
            <input id="title" v-model="form.title" class="ui-input h-11" required :placeholder="text('제목을 입력하세요', 'Enter a title')" />
          </div>

          <ClientOnly>
            <BoardMarkdownEditorField
            id="contentMd"
            v-model="form.contentMd"
            :label="text('내용', 'Content')"
            :placeholder="text('내용을 작성하세요', 'Write your content')"
            height="360px"
              :required="true"
            />
            <template #fallback>
              <MarkdownEditorField
                id="contentMd"
                v-model="form.contentMd"
                :label="text('내용', 'Content')"
                :placeholder="text('내용을 작성하세요', 'Write your content')"
                min-height-class="min-h-[320px]"
                :required="true"
              />
            </template>
          </ClientOnly>

          <div class="flex flex-col gap-3 border-t border-border/80 pt-6 sm:flex-row sm:justify-end">
            <button type="button" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto" @click="showCreate = false">
              {{ text('취소', 'Cancel') }}
            </button>
            <button
              type="submit"
              class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              :disabled="saving || !form.title.trim() || !form.contentMd.trim()"
            >
              {{ saving ? text('게시 중...', 'Posting...') : text('게시하기', 'Publish') }}
            </button>
          </div>
        </form>
      </section>

      <div v-if="posts.length === 0" class="ui-empty">{{ text('게시글이 없습니다.', 'No posts.') }}</div>
      <div v-else class="overflow-x-auto border border-border">
        <table class="w-full caption-bottom text-sm">
          <thead>
            <tr class="border-b">
              <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('제목', 'Title') }}</th>
              <th class="hidden h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground md:table-cell">{{ text('작성자', 'Author') }}</th>
              <th class="hidden h-12 w-28 px-4 text-center align-middle font-medium text-muted-foreground md:table-cell">{{ text('댓글', 'Comments') }}</th>
              <th class="h-12 w-40 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('날짜', 'Date') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="post in posts" :key="post.id" class="border-b transition-colors hover:bg-muted/50">
              <td class="p-4 align-middle">
                <NuxtLink :to="`/board/${post.id}`" class="font-medium hover:underline">
                  {{ post.title }}
                </NuxtLink>
                <div class="mt-1 text-xs text-muted-foreground md:hidden">
                  {{ post.author.displayName }} (@{{ post.author.handle }}) · {{ post._count?.comments ?? 0 }} comments
                </div>
              </td>
              <td class="hidden p-4 align-middle md:table-cell">
                <NuxtLink :to="`/profile/${post.author.handle}`" class="text-muted-foreground hover:text-foreground">
                  {{ post.author.displayName }}
                </NuxtLink>
              </td>
              <td class="hidden p-4 text-center align-middle text-muted-foreground md:table-cell">
                <span class="inline-flex items-center gap-1">
                  <MessageSquare class="h-3 w-3" />
                  {{ post._count?.comments ?? 0 }}
                </span>
              </td>
              <td class="whitespace-nowrap p-4 text-right align-middle text-sm text-muted-foreground">
                {{ formatDate(post.createdAt) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>
  </div>
</template>

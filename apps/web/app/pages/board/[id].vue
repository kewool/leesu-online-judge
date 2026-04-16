<script setup lang="ts">
import { ArrowLeft, Calendar, Edit, Eye, Heart, MessageSquare, Trash2, User } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '게시글', en: 'Post' } })

const route = useRoute()
const { user, fetchMe } = useSession()
const { formatDateTime } = useUi()

await fetchMe()

const { data, refresh } = await useAsyncData(
  () => `board-post-${String(route.params.id)}`,
  () => useApi<any>(`/posts/${route.params.id}`),
)

const post = computed(() => data.value?.post)
const isAuthor = computed(() => !!user.value && user.value.id === post.value?.author?.id)
const commentText = ref('')
const isSubmitting = ref(false)
const isDeleting = ref(false)
const error = ref('')

async function addComment() {
  if (!commentText.value.trim()) return

  isSubmitting.value = true
  error.value = ''
  try {
    await useApi(`/posts/${route.params.id}/comments`, {
      method: 'POST',
      body: {
        contentMd: commentText.value,
      },
    })
    commentText.value = ''
    await refresh()
  } catch {
    error.value = '댓글 등록에 실패했습니다.'
  } finally {
    isSubmitting.value = false
  }
}

async function deletePost() {
  if (!import.meta.client || !window.confirm('이 게시글을 삭제하시겠습니까?')) {
    return
  }

  isDeleting.value = true
  try {
    await useApi(`/posts/${route.params.id}`, { method: 'DELETE' })
    await navigateTo('/board')
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="post" class="mx-auto max-w-4xl px-4 py-8">
      <NuxtLink
        to="/board"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        게시판으로 돌아가기
      </NuxtLink>

      <article class="mb-8">
        <div class="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <span class="ui-badge ui-badge-secondary">{{ post.board.title }}</span>
              <NuxtLink
                v-if="post.problem"
                :to="`/problems/${post.problem.number}`"
                class="ui-badge ui-badge-outline hover:border-foreground/30"
              >
                #{{ post.problem.number }} {{ post.problem.title }}
              </NuxtLink>
            </div>
            <h1 class="text-2xl font-bold">{{ post.title }}</h1>
          </div>

          <div v-if="isAuthor" class="flex w-full flex-wrap gap-2 sm:w-auto">
            <NuxtLink :to="`/board/${post.id}/edit`" class="ui-button ui-button-outline ui-button-size-sm">
              <Edit class="h-4 w-4" />
              수정
            </NuxtLink>
            <button
              type="button"
              class="ui-button ui-button-destructive ui-button-size-sm"
              :disabled="isDeleting"
              @click="deletePost"
            >
              <Trash2 class="h-4 w-4" />
              {{ isDeleting ? '삭제 중...' : '삭제' }}
            </button>
          </div>
        </div>

        <div class="mb-6 flex flex-wrap gap-4 text-sm text-muted-foreground">
          <div class="flex items-center gap-1">
            <User class="h-4 w-4" />
            <NuxtLink :to="`/profile/${post.author.handle}`" class="hover:underline">
              {{ post.author.displayName }}
            </NuxtLink>
          </div>
          <div class="flex items-center gap-1">
            <Calendar class="h-4 w-4" />
            {{ formatDateTime(post.createdAt) }}
          </div>
          <div class="flex items-center gap-1">
            <Eye class="h-4 w-4" />
            {{ post.viewCount }} 조회
          </div>
          <div class="flex items-center gap-1">
            <Heart class="h-4 w-4" />
            {{ post.likeCount }} 좋아요
          </div>
        </div>

        <div class="ui-markdown border border-border bg-muted/30 p-4 sm:p-6" v-html="useMarkdown(post.contentMd)" />
      </article>

      <div class="ui-separator" />

      <section>
        <h2 class="mb-4 flex items-center gap-2 text-lg font-semibold">
          <MessageSquare class="h-5 w-5" />
          댓글 ({{ post.commentCount }})
        </h2>

        <div v-if="user" class="mb-6">
          <textarea
            v-model="commentText"
            placeholder="댓글을 작성하세요."
            class="ui-textarea mb-2 min-h-[100px]"
          />
          <div v-if="error" class="mb-2 text-sm text-destructive">{{ error }}</div>
          <button
            type="button"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="isSubmitting || !commentText.trim()"
            @click="addComment"
          >
            {{ isSubmitting ? '등록 중...' : '댓글 등록' }}
          </button>
        </div>

        <div v-else class="mb-6 border border-border bg-muted/50 p-4 text-center">
          <p class="mb-2 text-muted-foreground">댓글을 작성하려면 로그인해야 합니다.</p>
          <NuxtLink to="/login" class="ui-button ui-button-outline ui-button-size-sm">
            로그인
          </NuxtLink>
        </div>

        <div v-if="(post.comments?.length ?? 0) === 0" class="ui-empty">
          아직 댓글이 없습니다.
        </div>

        <div v-else class="space-y-4">
          <div v-for="comment in post.comments" :key="comment.id" class="border border-border p-4">
            <div class="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <NuxtLink :to="`/profile/${comment.author.handle}`" class="font-medium hover:underline">
                {{ comment.author.displayName }}
              </NuxtLink>
              <span class="text-xs text-muted-foreground">{{ formatDateTime(comment.createdAt) }}</span>
            </div>
            <div class="whitespace-pre-wrap text-sm">{{ comment.contentMd }}</div>
          </div>
        </div>
      </section>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">게시글을 찾을 수 없습니다.</div>
    </main>
  </div>
</template>

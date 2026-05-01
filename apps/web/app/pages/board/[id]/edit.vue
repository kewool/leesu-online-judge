<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '글 수정', en: 'Edit Post' } })

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const boardOrder = {
  GENERAL: 0,
  QNA: 1,
  TIPS: 2,
  NOTICE: 3,
} as const

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

const postId = computed(() => String(route.params.id))

const [{ data: postData }, { data: boardsData }] = await Promise.all([
  useAsyncData(
    () => `edit-post-${postId.value}`,
    () => useApi<any>(`/posts/${postId.value}`),
    { watch: [postId] },
  ),
  useAsyncData('edit-post-boards', () => useApi<any>('/boards?scope=GLOBAL')),
])

const post = computed(() => postData.value?.post)
const boards = computed(() => {
  const items = boardsData.value?.items ?? []
  const visibleBoards =
    user.value?.role === 'ADMIN' || user.value?.role === 'MODERATOR'
      ? items
      : items.filter(
          (board: any) => board.kind !== 'NOTICE' || board.slug === post.value?.board?.slug,
        )

  return [...visibleBoards].sort((a: any, b: any) => {
    const orderA = boardOrder[a.kind as keyof typeof boardOrder] ?? 99
    const orderB = boardOrder[b.kind as keyof typeof boardOrder] ?? 99
    return orderA - orderB || String(a.title).localeCompare(String(b.title))
  })
})
const canManage = computed(() => {
  if (!user.value || !post.value) return false
  return (
    user.value.id === post.value.author.id ||
    user.value.role === 'ADMIN' ||
    user.value.role === 'MODERATOR'
  )
})
const isProblemDiscussionPost = computed(() => !!post.value?.problem)

const form = reactive({
  boardSlug: '',
  title: '',
  contentMd: '',
})
const isSaving = ref(false)

watch(
  post,
  (value) => {
    if (!value) return
    form.boardSlug = value.board.slug
    form.title = value.title
    form.contentMd = value.contentMd
  },
  { immediate: true },
)

watchEffect(async () => {
  if (post.value && !canManage.value) {
    await navigateTo(`/board/${postId.value}`)
  }
})

async function handleSubmit() {
  if (!form.boardSlug || !form.title.trim() || !form.contentMd.trim()) return

  isSaving.value = true
  try {
    await useApi(`/posts/${postId.value}`, {
      method: 'PATCH',
      body: {
        boardSlug: form.boardSlug,
        title: form.title,
        contentMd: form.contentMd,
      },
    })
    await navigateTo(`/board/${postId.value}`)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="post && canManage" class="mx-auto max-w-4xl px-4 py-8">
      <NuxtLink
        :to="`/board/${postId}`"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        {{ text('게시글로 돌아가기', 'Back to post') }}
      </NuxtLink>

      <section class="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div class="border-b border-border/80 bg-muted/20 px-6 py-6 sm:px-8">
          <h1 class="text-2xl font-semibold tracking-tight text-foreground">
            {{ text('글 수정', 'Edit post') }}
          </h1>
          <p class="mt-2 text-sm text-muted-foreground">
            {{ text('게시글 내용을 수정합니다.', 'Update the post content.') }}
          </p>
        </div>

        <form class="space-y-8 px-6 py-6 sm:px-8 sm:py-8" @submit.prevent="handleSubmit">
          <div v-if="!isProblemDiscussionPost" class="space-y-2">
            <label for="boardSlug" class="text-sm font-medium">{{ text('게시판', 'Board') }}</label>
            <select id="boardSlug" v-model="form.boardSlug" class="ui-select h-11">
              <option v-for="board in boards" :key="board.slug" :value="board.slug">
                {{ board.title }}
              </option>
            </select>
          </div>
          <div v-else class="space-y-2">
            <label for="boardSlug" class="text-sm font-medium">{{ text('게시판', 'Board') }}</label>
            <select id="boardSlug" class="ui-select h-11" disabled>
              <option>{{ text('문제 토론', 'Problem discussion') }}</option>
            </select>
          </div>

          <div class="space-y-2">
            <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
            <input
              id="title"
              v-model="form.title"
              class="ui-input h-11"
              :placeholder="text('제목을 입력하세요', 'Enter a title')"
              required
            />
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
            <NuxtLink
              :to="`/board/${postId}`"
              class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
            >
              {{ text('취소', 'Cancel') }}
            </NuxtLink>
            <button
              type="submit"
              class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              :disabled="isSaving || !form.title.trim() || !form.contentMd.trim()"
            >
              {{ isSaving ? text('저장 중...', 'Saving...') : text('변경사항 저장', 'Save changes') }}
            </button>
          </div>
        </form>
      </section>
    </main>
  </div>
</template>

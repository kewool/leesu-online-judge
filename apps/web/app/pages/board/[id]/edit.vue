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
  await navigateTo('/login')
}

const [{ data: postData }, { data: boardsData }] = await Promise.all([
  useAsyncData(
    () => `edit-post-${String(route.params.id)}`,
    () => useApi<any>(`/posts/${route.params.id}`),
  ),
  useAsyncData('edit-post-boards', () => useApi<any>('/boards')),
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

const form = reactive({
  boardSlug: '',
  title: '',
  contentMd: '',
  problemNumber: null as number | null,
})

watchEffect(() => {
  if (!post.value) return
  form.boardSlug = post.value.board.slug
  form.title = post.value.title
  form.contentMd = post.value.contentMd
  form.problemNumber = post.value.problem?.number ?? null
})

watchEffect(async () => {
  if (post.value && !canManage.value) {
    await navigateTo(`/board/${route.params.id}`)
  }
})

const isSaving = ref(false)

async function handleSubmit() {
  if (!form.boardSlug || !form.title.trim() || !form.contentMd.trim()) return

  isSaving.value = true
  try {
    await useApi(`/posts/${route.params.id}`, {
      method: 'PATCH',
      body: {
        boardSlug: form.boardSlug,
        title: form.title,
        contentMd: form.contentMd,
        problemNumber: form.problemNumber,
      },
    })
    await navigateTo(`/board/${route.params.id}`)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="post && canManage" class="mx-auto max-w-3xl px-4 py-8">
      <NuxtLink
        :to="`/board/${route.params.id}`"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        게시글로 돌아가기
      </NuxtLink>

      <div class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('글 수정', 'Edit post') }}</div>
          <div class="ui-card-description">{{ text('게시글 내용을 수정합니다.', 'Update the post content.') }}</div>
        </div>

        <div class="ui-card-content">
          <form class="space-y-6" @submit.prevent="handleSubmit">
            <div class="space-y-2">
              <label for="boardSlug" class="text-sm font-medium">게시판</label>
              <select id="boardSlug" v-model="form.boardSlug" class="ui-select">
                <option v-for="board in boards" :key="board.slug" :value="board.slug">
                  {{ board.title }}
                </option>
              </select>
            </div>

            <div class="space-y-2">
              <label for="problemNumber" class="text-sm font-medium">연결 문제 번호</label>
              <input
                id="problemNumber"
                v-model.number="form.problemNumber"
                type="number"
                min="1"
                class="ui-input"
                placeholder="선택 사항"
              />
            </div>

            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">제목</label>
              <input
                id="title"
                v-model="form.title"
                class="ui-input"
                placeholder="제목을 입력하세요"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="contentMd" class="text-sm font-medium">내용</label>
              <textarea
                id="contentMd"
                v-model="form.contentMd"
                class="ui-textarea min-h-[200px]"
                placeholder="내용을 작성하세요"
                required
              />
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:gap-4">
              <button
                type="submit"
                class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
                :disabled="isSaving || !form.title.trim() || !form.contentMd.trim()"
              >
                {{ isSaving ? '저장 중...' : '변경사항 저장' }}
              </button>
              <NuxtLink
                :to="`/board/${route.params.id}`"
                class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              >
                취소
              </NuxtLink>
            </div>
          </form>
        </div>
      </div>
    </main>
  </div>
</template>

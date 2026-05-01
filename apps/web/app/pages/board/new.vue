<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '글 작성', en: 'Write Post' } })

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

const { data: boardsData } = await useAsyncData('board-new-boards', () => useApi<any>('/boards?scope=GLOBAL'))

const boards = computed(() => {
  const items = boardsData.value?.items ?? []
  const visibleBoards =
    user.value?.role === 'ADMIN' || user.value?.role === 'MODERATOR'
      ? items
      : items.filter((board: any) => board.kind !== 'NOTICE')

  return [...visibleBoards].sort((a: any, b: any) => {
    const orderA = boardOrder[a.kind as keyof typeof boardOrder] ?? 99
    const orderB = boardOrder[b.kind as keyof typeof boardOrder] ?? 99
    return orderA - orderB || String(a.title).localeCompare(String(b.title))
  })
})
const initialProblemNumber =
  typeof route.query.problemNumber === 'string' && /^\d+$/.test(route.query.problemNumber)
    ? Number(route.query.problemNumber)
    : null
const originProblemNumber = initialProblemNumber
const originDisplayProblemNumber =
  typeof route.query.returnProblemNumber === 'string' && /^\d+$/.test(route.query.returnProblemNumber)
    ? Number(route.query.returnProblemNumber)
    : originProblemNumber
const originProblemTrack =
  typeof route.query.returnProblemTrack === 'string' ? route.query.returnProblemTrack : 'ALGORITHM'
const isProblemDiscussionEntry = computed(
  () => route.query.from === 'problem-discussion' && originProblemNumber !== null,
)
const backHref = computed(() =>
  isProblemDiscussionEntry.value
    ? originProblemTrack === 'AI_ML'
      ? `/ai-ml/problems/${originDisplayProblemNumber}?tab=discussion`
      : `/problems/${originDisplayProblemNumber}?tab=discussion`
    : '/board',
)
const backLabel = computed(() =>
  isProblemDiscussionEntry.value
    ? text('토론으로 돌아가기', 'Back to discussion')
    : text('게시판으로 돌아가기', 'Back to board'),
)
const linkedProblemNumber = computed(() =>
  isProblemDiscussionEntry.value ? originProblemNumber : null,
)
const linkedProblemDisplayNumber = computed(() =>
  isProblemDiscussionEntry.value ? originDisplayProblemNumber : null,
)

const form = reactive({
  boardSlug: '',
  title: '',
  contentMd: '',
})

const selectedBoard = computed(
  () => boards.value.find((board: any) => board.slug === form.boardSlug) ?? null,
)
const problemDiscussionBoard = computed(
  () =>
    boards.value.find((board: any) => board.kind === 'GENERAL' && board.scope === 'GLOBAL') ??
    boards.value[0] ??
    null,
)
const isSaving = ref(false)
const errorMessage = ref('')
const draftAssetKey = ref(
  globalThis.crypto?.randomUUID?.() ??
    `board-draft-${Math.random().toString(36).slice(2, 14)}`,
)

watchEffect(() => {
  if (isProblemDiscussionEntry.value && problemDiscussionBoard.value) {
    form.boardSlug = problemDiscussionBoard.value.slug
    return
  }

  if (form.boardSlug && boards.value.some((board: any) => board.slug === form.boardSlug)) {
    return
  }

  if (boards.value.length > 0) {
    form.boardSlug = boards.value[0].slug
  }
})

async function handleUploadImage(file: File) {
  const formData = new FormData()
  formData.append('file', file)

  const response = await useApi<any>(`/board-drafts/${draftAssetKey.value}/assets`, {
    method: 'POST',
    body: formData,
  })

  return response.asset.markdown as string
}

async function handleSubmit() {
  if (!form.boardSlug || !form.title.trim() || !form.contentMd.trim()) return

  errorMessage.value = ''
  isSaving.value = true
  try {
    const response = await useApi<any>(`/boards/${form.boardSlug}/posts`, {
      method: 'POST',
      body: {
        title: form.title,
        contentMd: form.contentMd,
        problemNumber: linkedProblemNumber.value ?? undefined,
        draftAssetKey: draftAssetKey.value,
      },
    })
    await navigateTo(`/board/${response.post.id}`)
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ?? text('글을 작성하지 못했습니다.', 'Failed to publish the post.')
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-4xl px-4 py-8">
      <NuxtLink
        :to="backHref"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        {{ backLabel }}
      </NuxtLink>

      <section class="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div class="border-b border-border/80 bg-muted/20 px-6 py-6 sm:px-8">
          <h1 class="text-2xl font-semibold tracking-tight text-foreground">
            {{ text('글 작성', 'Write post') }}
          </h1>
          <p class="mt-2 text-sm text-muted-foreground">
            {{ text('토론, 질문, 팁을 작성할 수 있습니다.', 'Write discussion posts, questions, and tips.') }}
          </p>
        </div>

        <form class="space-y-8 px-6 py-6 sm:px-8 sm:py-8" @submit.prevent="handleSubmit">
          <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div v-if="!isProblemDiscussionEntry" class="space-y-2">
              <label for="boardSlug" class="text-sm font-medium">{{ text('게시판', 'Board') }}</label>
              <select id="boardSlug" v-model="form.boardSlug" class="ui-select h-11">
                <option v-for="board in boards" :key="board.slug" :value="board.slug">
                  {{ board.title }}
                </option>
              </select>
              <p v-if="selectedBoard?.description" class="text-sm text-muted-foreground">
                {{ selectedBoard.description }}
              </p>
            </div>
            <div v-else class="space-y-2">
              <label for="boardSlug" class="text-sm font-medium">{{ text('게시판', 'Board') }}</label>
              <select id="boardSlug" class="ui-select h-11" disabled>
                <option>{{ text('문제 토론', 'Problem discussion') }}</option>
              </select>
            </div>

            <div
              v-if="linkedProblemNumber"
              class="rounded-xl border border-border bg-muted/30 p-4"
            >
              <div class="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                {{ text('연결 문제', 'Linked problem') }}
              </div>
              <div class="mt-3 flex items-center gap-2">
                <span class="inline-flex items-center rounded-full border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground">
                  #{{ linkedProblemDisplayNumber }}
                </span>
                <span class="text-sm font-medium text-foreground">
                  {{ text('문제 토론에서 작성 중', 'Posting from problem discussion') }}
                </span>
              </div>
            </div>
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
              :upload-image="handleUploadImage"
            />
            <template #fallback>
              <MarkdownEditorField
                id="contentMd"
                v-model="form.contentMd"
                :label="text('내용', 'Content')"
                :placeholder="text('내용을 작성하세요', 'Write your content')"
                min-height-class="min-h-[320px]"
                :required="true"
                :upload-image="handleUploadImage"
              />
            </template>
          </ClientOnly>

          <div v-if="errorMessage" class="ui-alert ui-alert-destructive">
            {{ errorMessage }}
          </div>

          <div class="flex flex-col gap-3 border-t border-border/80 pt-6 sm:flex-row sm:justify-end">
            <NuxtLink :to="backHref" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
              {{ text('취소', 'Cancel') }}
            </NuxtLink>
            <button
              type="submit"
              class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              :disabled="isSaving || !form.title.trim() || !form.contentMd.trim()"
            >
              {{ isSaving ? text('게시 중...', 'Posting...') : text('게시하기', 'Publish') }}
            </button>
          </div>
        </form>
      </section>
    </main>
  </div>
</template>

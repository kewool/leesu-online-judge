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
  await navigateTo('/login')
}

const { data: boardsData } = await useAsyncData('board-new-boards', () => useApi<any>('/boards'))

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
const isProblemDiscussionEntry = computed(
  () => route.query.from === 'problem-discussion' && originProblemNumber !== null,
)
const backHref = computed(() =>
  isProblemDiscussionEntry.value
    ? `/problems/${originProblemNumber}?tab=discussion`
    : '/board',
)
const backLabel = computed(() =>
  isProblemDiscussionEntry.value
    ? text('토론으로 돌아가기', 'Back to discussion')
    : text('게시판으로 돌아가기', 'Back to board'),
)

const form = reactive({
  boardSlug: '',
  title: '',
  contentMd: '',
  problemNumber: initialProblemNumber as number | null,
})

const isSaving = ref(false)

watchEffect(() => {
  if (form.boardSlug && boards.value.some((board: any) => board.slug === form.boardSlug)) {
    return
  }

  if (boards.value.length > 0) {
    form.boardSlug = boards.value[0].slug
  }
})

async function handleSubmit() {
  if (!form.boardSlug || !form.title.trim() || !form.contentMd.trim()) return

  isSaving.value = true
  try {
    const response = await useApi<any>(`/boards/${form.boardSlug}/posts`, {
      method: 'POST',
      body: {
        title: form.title,
        contentMd: form.contentMd,
        problemNumber: form.problemNumber || undefined,
      },
    })
    await navigateTo(`/board/${response.post.id}`)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-3xl px-4 py-8">
      <NuxtLink
        :to="backHref"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        {{ backLabel }}
      </NuxtLink>

      <div class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('글 작성', 'Write post') }}</div>
          <div class="ui-card-description">{{ text('토론글, 질문, 팁을 작성할 수 있습니다.', 'Write discussion posts, questions, and tips.') }}</div>
        </div>

        <div class="ui-card-content">
          <form class="space-y-6" @submit.prevent="handleSubmit">
            <div class="space-y-2">
              <label for="boardSlug" class="text-sm font-medium">{{ text('게시판', 'Board') }}</label>
              <select id="boardSlug" v-model="form.boardSlug" class="ui-select">
                <option v-for="board in boards" :key="board.slug" :value="board.slug">
                  {{ board.title }}
                </option>
              </select>
            </div>

            <div class="space-y-2">
              <label for="problemNumber" class="text-sm font-medium">{{ text('연결 문제 번호', 'Linked problem number') }}</label>
              <input
                id="problemNumber"
                v-model.number="form.problemNumber"
                type="number"
                min="1"
                class="ui-input"
                :placeholder="text('선택 사항', 'Optional')"
              />
            </div>

            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
              <input
                id="title"
                v-model="form.title"
                class="ui-input"
                :placeholder="text('제목을 입력하세요', 'Enter a title')"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="contentMd" class="text-sm font-medium">{{ text('내용', 'Content') }}</label>
              <textarea
                id="contentMd"
                v-model="form.contentMd"
                class="ui-textarea min-h-[200px]"
                :placeholder="text('내용을 작성하세요', 'Write your content')"
                required
              />
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:gap-4">
              <button
                type="submit"
                class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
                :disabled="isSaving || !form.title.trim() || !form.contentMd.trim()"
              >
                {{ isSaving ? text('게시 중...', 'Posting...') : text('게시하기', 'Publish') }}
              </button>
              <NuxtLink :to="backHref" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
                {{ text('취소', 'Cancel') }}
              </NuxtLink>
            </div>
          </form>
        </div>
      </div>
    </main>
  </div>
</template>

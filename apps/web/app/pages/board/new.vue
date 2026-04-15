<script setup lang="ts">
import { ArrowLeft } from 'lucide-vue-next'

definePageMeta({ title: '글 작성' })

const route = useRoute()
const { user, fetchMe } = useSession()

await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const [{ data: boardsData }, { data: problemsData }] = await Promise.all([
  useAsyncData('board-new-boards', () => useApi<any>('/boards')),
  useAsyncData('board-new-problems', () => useApi<any>('/problems?pageSize=100')),
])

const boards = computed(() => boardsData.value?.items ?? [])
const problems = computed(() => problemsData.value?.items ?? [])
const initialProblemNumber =
  typeof route.query.problemNumber === 'string' && /^\d+$/.test(route.query.problemNumber)
    ? Number(route.query.problemNumber)
    : ''

const form = reactive({
  boardSlug: '',
  title: '',
  contentMd: '',
  problemNumber: initialProblemNumber as number | '',
})

const isSaving = ref(false)

watchEffect(() => {
  if (!form.boardSlug && boards.value.length > 0) {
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
        problemNumber: typeof form.problemNumber === 'number' ? form.problemNumber : undefined,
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
        to="/board"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        게시판으로 돌아가기
      </NuxtLink>

      <div class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">글 작성</div>
          <div class="ui-card-description">토론글과 질문을 작성합니다.</div>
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
              <label for="problemNumber" class="text-sm font-medium">연결 문제</label>
              <select id="problemNumber" v-model="form.problemNumber" class="ui-select">
                <option value="">선택 안 함</option>
                <option v-for="problem in problems" :key="problem.number" :value="problem.number">
                  #{{ problem.number }} {{ problem.title }}
                </option>
              </select>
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
                {{ isSaving ? '게시 중...' : '게시하기' }}
              </button>
              <NuxtLink to="/board" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
                취소
              </NuxtLink>
            </div>
          </form>
        </div>
      </div>
    </main>
  </div>
</template>

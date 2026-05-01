<script setup lang="ts">
import { Plus } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '그룹 게시판', en: 'Group Boards' } })

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { text } = useLocale()

const { data: groupData } = await useAsyncData(
  () => `group-board-header-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data, refresh } = await useAsyncData(
  () => `group-boards-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}/boards`),
  { watch: [slug] },
)

const group = computed(() => groupData.value?.group)
const boards = computed(() => data.value?.items ?? [])
const showCreate = ref(false)
const saving = ref(false)
const form = reactive({ title: '', slug: '', description: '', kind: 'GENERAL' })

useAutoSlug(() => form.title, toRef(form, 'slug'))

function getLocalBoardSlug(board: any) {
  return String(board.slug).startsWith(`${slug.value}-`)
    ? String(board.slug).slice(slug.value.length + 1)
    : String(board.slug)
}

async function createBoard() {
  if (!form.title.trim() || !form.slug.trim()) return

  saving.value = true
  try {
    const response = await useApi<any>(`/groups/${slug.value}/boards`, {
      method: 'POST',
      body: { ...form },
    })
    await refresh()
    const localSlug = getLocalBoardSlug(response.board)
    await navigateTo(`/groups/${slug.value}/boards/${localSlug}`)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="group" class="page-container">
      <NuxtLink :to="`/groups/${slug}`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('그룹으로 돌아가기', 'Back to group') }}
      </NuxtLink>

      <div class="page-header-responsive">
        <div>
          <h1 class="mb-2 text-3xl font-bold">{{ text('그룹 게시판', 'Group boards') }}</h1>
          <p class="text-muted-foreground">
            {{ text('그룹 공지, 질문, 팁을 분리해서 운영합니다.', 'Organize group notices, questions, and tips.') }}
          </p>
        </div>
        <button v-if="group.canManage" class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto" @click="showCreate = !showCreate">
          <Plus class="h-4 w-4" />
          {{ showCreate ? text('목록 보기', 'Show list') : text('게시판 만들기', 'Create board') }}
        </button>
      </div>

      <form v-if="showCreate" class="ui-card mb-6" @submit.prevent="createBoard">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('게시판 정보', 'Board details') }}</div>
        </div>
        <div class="ui-card-content space-y-4">
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
              <input id="title" v-model="form.title" class="ui-input" required :placeholder="text('제목을 입력하세요', 'Enter a title')" />
            </div>
            <div class="space-y-2">
              <label for="slugInput" class="text-sm font-medium">URL slug</label>
              <input id="slugInput" v-model="form.slug" class="ui-input font-mono" required placeholder="qna" />
            </div>
          </div>
          <div class="space-y-2">
            <label for="description" class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
            <textarea id="description" v-model="form.description" class="ui-textarea min-h-[80px]" />
          </div>
          <div class="space-y-2">
            <label for="kind" class="text-sm font-medium">{{ text('유형', 'Type') }}</label>
            <select id="kind" v-model="form.kind" class="ui-select">
              <option value="GENERAL">{{ text('자유', 'General') }}</option>
              <option value="NOTICE">{{ text('공지', 'Notice') }}</option>
              <option value="QNA">{{ text('질문', 'Q&A') }}</option>
              <option value="TIPS">{{ text('팁', 'Tips') }}</option>
            </select>
          </div>
        </div>
        <div class="ui-card-footer flex gap-3">
          <button class="ui-button ui-button-default ui-button-size-default" :disabled="saving">
            {{ saving ? text('생성 중...', 'Creating...') : text('게시판 만들기', 'Create board') }}
          </button>
          <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="showCreate = false">
            {{ text('취소', 'Cancel') }}
          </button>
        </div>
      </form>

      <div v-if="boards.length === 0" class="ui-empty">{{ text('게시판이 없습니다.', 'No boards.') }}</div>
      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink v-for="board in boards" :key="board.id" :to="`/groups/${slug}/boards/${getLocalBoardSlug(board)}`" class="ui-card block hover:border-foreground/20">
          <div class="ui-card-header">
            <div class="flex items-center gap-2">
              <div class="ui-card-title">{{ board.title }}</div>
              <span class="ui-badge ui-badge-secondary">{{ board.kind }}</span>
            </div>
            <div class="ui-card-description">{{ board.description || '-' }}</div>
          </div>
          <div class="ui-card-content text-sm text-muted-foreground">
            {{ text('{count}개 글', '{count} posts', { count: board._count?.posts ?? 0 }) }}
          </div>
        </NuxtLink>
      </div>
    </main>
  </div>
</template>

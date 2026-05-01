<script setup lang="ts">
import { Plus } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '그룹 문제집', en: 'Group Problem Sets' } })

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { text } = useLocale()

const { data: groupData } = await useAsyncData(
  () => `group-problem-set-group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data, refresh } = await useAsyncData(
  () => `group-problem-sets-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}/problem-sets`),
  { watch: [slug] },
)

const group = computed(() => groupData.value?.group)
const items = computed(() => data.value?.items ?? [])
const showCreate = ref(false)
const saving = ref(false)
const form = reactive({
  title: '',
  description: '',
  visibility: 'GROUP',
  selectedProblems: [] as Array<{ number: number; track?: string | null; trackNumber?: number | null; visibility?: string | null; title: string; problemTier?: string | null }>,
})

async function createSet() {
  if (!form.title.trim() || form.selectedProblems.length === 0) return

  saving.value = true
  try {
    const response = await useApi<any>(`/groups/${slug.value}/problem-sets`, {
      method: 'POST',
      body: {
        title: form.title,
        description: form.description,
        visibility: form.visibility,
        items: form.selectedProblems.map((problem, index) => ({
          problemNumber: problem.number,
          order: index + 1,
        })),
      },
    })
    await refresh()
    await navigateTo(`/groups/${slug.value}/problem-sets/${response.problemSet.number}`)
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
          <h1 class="mb-2 text-3xl font-bold">{{ text('그룹 문제집', 'Group problem sets') }}</h1>
          <p class="text-muted-foreground">
            {{ text('그룹 안에서 함께 볼 문제 목록을 만듭니다.', 'Create problem lists shared inside this group.') }}
          </p>
        </div>
        <button v-if="group.canManage" class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto" @click="showCreate = !showCreate">
          <Plus class="h-4 w-4" />
          {{ showCreate ? text('목록 보기', 'Show list') : text('문제집 만들기', 'Create set') }}
        </button>
      </div>

      <form v-if="showCreate" class="space-y-6" @submit.prevent="createSet">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('문제집 정보', 'Problem set details') }}</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
              <input id="title" v-model="form.title" class="ui-input" required :placeholder="text('제목을 입력하세요', 'Enter a title')" />
            </div>
            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
              <textarea id="description" v-model="form.description" class="ui-textarea min-h-[80px]" :placeholder="text('문제집 설명을 입력하세요', 'Enter a description')" />
            </div>
            <div class="space-y-2">
              <label for="visibility" class="text-sm font-medium">{{ text('공개 범위', 'Visibility') }}</label>
              <select id="visibility" v-model="form.visibility" class="ui-select">
                <option value="PUBLIC">{{ text('공개', 'Public') }}</option>
                <option value="GROUP">{{ text('그룹 멤버', 'Group members') }}</option>
                <option value="MANAGER">{{ text('관리자만', 'Managers only') }}</option>
              </select>
            </div>
          </div>
        </div>

        <ProblemSelectionEditor v-model:selected-problems="form.selectedProblems" />

        <div class="flex flex-col gap-3 sm:flex-row">
          <button
            type="submit"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="saving || !form.title.trim() || form.selectedProblems.length === 0"
          >
            {{ saving ? text('생성 중...', 'Creating...') : text('문제집 만들기', 'Create problem set') }}
          </button>
          <button type="button" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto" @click="showCreate = false">
            {{ text('취소', 'Cancel') }}
          </button>
        </div>
      </form>

      <template v-else>
        <div v-if="items.length === 0" class="ui-empty">{{ text('문제집이 없습니다.', 'No problem sets.') }}</div>
        <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <NuxtLink v-for="set in items" :key="set.id" :to="`/groups/${slug}/problem-sets/${set.number}`" class="ui-card block hover:border-foreground/20">
            <div class="ui-card-header">
              <div class="ui-card-title">{{ set.title }}</div>
              <div class="ui-card-description">{{ set.description || '-' }}</div>
            </div>
            <div class="ui-card-content flex justify-between text-sm text-muted-foreground">
              <span>{{ set.visibility }}</span>
              <span>{{ set._count?.items ?? 0 }} problems</span>
            </div>
          </NuxtLink>
        </div>
      </template>
    </main>
  </div>
</template>

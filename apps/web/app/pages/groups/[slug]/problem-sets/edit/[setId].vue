<script setup lang="ts">
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const setId = computed(() => String(route.params.setId))
const { text } = useLocale()

const { data: groupData } = await useAsyncData(
  () => `group-problem-set-edit-group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data } = await useAsyncData(
  () => `group-problem-set-edit-${slug.value}-${setId.value}`,
  () => useApi<any>(`/groups/${slug.value}/problem-sets/${setId.value}`),
  { watch: [slug, setId] },
)

const group = computed(() => groupData.value?.group)
const problemSet = computed(() => data.value?.problemSet)
const saving = ref(false)
const form = reactive({
  title: '',
  description: '',
  visibility: 'GROUP',
  selectedProblems: [] as Array<{ number: number; track?: string | null; trackNumber?: number | null; visibility?: string | null; title: string; problemTier?: string | null }>,
})

watch(problemSet, (value) => {
  if (!value) return
  Object.assign(form, {
    title: value.title ?? '',
    description: value.description ?? '',
    visibility: value.visibility ?? 'GROUP',
    selectedProblems: (value.items ?? []).map((item: any) => ({
      number: item.problem.number,
      track: item.problem.track,
      trackNumber: item.problem.trackNumber,
      visibility: item.problem.visibility,
      title: item.problem.title,
      problemTier: item.problem.problemTier,
    })),
  })
}, { immediate: true })

useHead(() => ({ title: problemSet.value ? `${problemSet.value.title} 수정 | Leesu Online Judge` : 'Edit Problem Set' }))

async function saveProblemSet() {
  if (!problemSet.value || !form.title.trim() || form.selectedProblems.length === 0) return

  saving.value = true
  try {
    const response = await useApi<any>(`/groups/${slug.value}/problem-sets/${problemSet.value.number}`, {
      method: 'PATCH',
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
    await navigateTo(`/groups/${slug.value}/problem-sets/${response.problemSet.number}`)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="group && problemSet" class="page-container">
      <NuxtLink :to="`/groups/${slug}/problem-sets/${problemSet.number}`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('문제집으로 돌아가기', 'Back to problem set') }}
      </NuxtLink>

      <div class="mb-6">
        <h1 class="mb-2 text-3xl font-bold">{{ text('문제집 수정', 'Edit problem set') }}</h1>
        <p class="text-muted-foreground">{{ problemSet.title }}</p>
      </div>

      <form v-if="group.canManage" class="space-y-6" @submit.prevent="saveProblemSet">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('문제집 정보', 'Problem set details') }}</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
              <input id="title" v-model="form.title" class="ui-input" required />
            </div>
            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
              <textarea id="description" v-model="form.description" class="ui-textarea min-h-[80px]" />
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
            {{ saving ? text('저장 중...', 'Saving...') : text('저장', 'Save') }}
          </button>
          <NuxtLink :to="`/groups/${slug}/problem-sets/${problemSet.number}`" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
            {{ text('취소', 'Cancel') }}
          </NuxtLink>
        </div>
      </form>

      <div v-else class="ui-empty">{{ text('수정 권한이 없습니다.', 'You do not have permission to edit this.') }}</div>
    </main>
  </div>
</template>

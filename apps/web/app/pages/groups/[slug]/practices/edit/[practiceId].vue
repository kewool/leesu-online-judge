<script setup lang="ts">
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const practiceId = computed(() => String(route.params.practiceId))
const { text } = useLocale()

const { data: groupData } = await useAsyncData(
  () => `group-practice-edit-group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data } = await useAsyncData(
  () => `group-practice-edit-${slug.value}-${practiceId.value}`,
  () => useApi<any>(`/groups/${slug.value}/practices/${practiceId.value}`),
  { watch: [slug, practiceId] },
)
const { data: problemSetsData } = await useAsyncData(
  () => `group-practice-edit-source-sets-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}/problem-sets`),
  { watch: [slug] },
)

const group = computed(() => groupData.value?.group)
const practice = computed(() => data.value?.practice)
const problemSets = computed(() => problemSetsData.value?.items ?? [])
const sourceSetNumber = ref('')
const saving = ref(false)
const form = reactive({
  title: '',
  description: '',
  startsAt: '',
  endsAt: '',
  freshSolveRequired: true,
  showMemberProgress: true,
  selectedProblems: [] as Array<{ number: number; track?: string | null; trackNumber?: number | null; visibility?: string | null; title: string; problemTier?: string | null; required?: boolean }>,
})

watch(practice, (value) => {
  if (!value) return
  Object.assign(form, {
    title: value.title ?? '',
    description: value.description ?? '',
    startsAt: toDateTimeLocal(value.startsAt),
    endsAt: toDateTimeLocal(value.endsAt),
    freshSolveRequired: value.freshSolveRequired !== false,
    showMemberProgress: value.showMemberProgress !== false,
    selectedProblems: (value.items ?? []).map((item: any) => ({
      number: item.problem.number,
      track: item.problem.track,
      trackNumber: item.problem.trackNumber,
      visibility: item.problem.visibility,
      title: item.problem.title,
      problemTier: item.problem.problemTier,
      required: item.required ?? true,
    })),
  })
}, { immediate: true })

useHead(() => ({ title: practice.value ? `${practice.value.title} 수정 | Leesu Online Judge` : 'Edit Practice' }))

function toDateTimeLocal(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  const offsetMs = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16)
}

async function importProblemSet() {
  if (!sourceSetNumber.value) return
  const response = await useApi<any>(`/groups/${slug.value}/problem-sets/${sourceSetNumber.value}`)
  form.selectedProblems = (response.problemSet?.items ?? []).map((item: any) => ({
    number: item.problem.number,
    track: item.problem.track,
    trackNumber: item.problem.trackNumber,
    visibility: item.problem.visibility,
    title: item.problem.title,
    problemTier: item.problem.problemTier,
    required: true,
  }))
}

async function savePractice() {
  if (!practice.value || !form.title.trim() || form.selectedProblems.length === 0) return

  saving.value = true
  try {
    const response = await useApi<any>(`/groups/${slug.value}/practices/${practice.value.number}`, {
      method: 'PATCH',
      body: {
        title: form.title,
        description: form.description,
        startsAt: form.startsAt || undefined,
        endsAt: form.endsAt || undefined,
        freshSolveRequired: form.freshSolveRequired,
        showMemberProgress: form.showMemberProgress,
        items: form.selectedProblems.map((problem, index) => ({
          problemNumber: problem.number,
          order: index + 1,
          required: problem.required ?? true,
        })),
      },
    })
    await navigateTo(`/groups/${slug.value}/practices/${response.practice.number}`)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="group && practice" class="page-container">
      <NuxtLink :to="`/groups/${slug}/practices/${practice.number}`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('연습으로 돌아가기', 'Back to practice') }}
      </NuxtLink>

      <div class="mb-6">
        <h1 class="mb-2 text-3xl font-bold">{{ text('연습 수정', 'Edit practice') }}</h1>
        <p class="text-muted-foreground">{{ practice.title }}</p>
      </div>

      <form v-if="group.canManage" class="space-y-6" @submit.prevent="savePractice">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('연습 정보', 'Practice details') }}</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div v-if="problemSets.length > 0" class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <select v-model="sourceSetNumber" class="ui-select">
                <option value="">{{ text('가져올 문제집 선택', 'Select a problem set to import') }}</option>
                <option v-for="set in problemSets" :key="set.id" :value="set.number">
                  {{ set.title }} ({{ set._count?.items ?? 0 }})
                </option>
              </select>
              <button type="button" class="ui-button ui-button-outline ui-button-size-default" :disabled="!sourceSetNumber" @click="importProblemSet">
                {{ text('문제 가져오기', 'Import problems') }}
              </button>
            </div>
            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">{{ text('제목', 'Title') }}</label>
              <input id="title" v-model="form.title" class="ui-input" required />
            </div>
            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
              <textarea id="description" v-model="form.description" class="ui-textarea min-h-[80px]" />
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="grid gap-1 text-sm">
                <span class="text-muted-foreground">{{ text('시작 시각', 'Start time') }}</span>
                <input v-model="form.startsAt" class="ui-input" type="datetime-local" />
              </label>
              <label class="grid gap-1 text-sm">
                <span class="text-muted-foreground">{{ text('종료 시각', 'End time') }}</span>
                <input v-model="form.endsAt" class="ui-input" type="datetime-local" />
              </label>
            </div>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.freshSolveRequired" type="checkbox" />
              {{ text('시작 이후 제출만 인정', 'Require fresh solves') }}
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.showMemberProgress" type="checkbox" />
              {{ text('멤버 진행률 공개', 'Show member progress') }}
            </label>
          </div>
        </div>

        <ProblemSelectionEditor v-model:selected-problems="form.selectedProblems" show-required />

        <div class="flex flex-col gap-3 sm:flex-row">
          <button
            type="submit"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="saving || !form.title.trim() || form.selectedProblems.length === 0"
          >
            {{ saving ? text('저장 중...', 'Saving...') : text('저장', 'Save') }}
          </button>
          <NuxtLink :to="`/groups/${slug}/practices/${practice.number}`" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
            {{ text('취소', 'Cancel') }}
          </NuxtLink>
        </div>
      </form>

      <div v-else class="ui-empty">{{ text('수정 권한이 없습니다.', 'You do not have permission to edit this.') }}</div>
    </main>
  </div>
</template>

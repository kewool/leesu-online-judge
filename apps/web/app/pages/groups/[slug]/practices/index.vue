<script setup lang="ts">
import { Plus } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '그룹 연습', en: 'Group Practices' } })

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { text } = useLocale()

const { data: groupData } = await useAsyncData(
  () => `group-practice-group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data, refresh } = await useAsyncData(
  () => `group-practices-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}/practices`),
  { watch: [slug] },
)
const { data: problemSetsData } = await useAsyncData(
  () => `group-practice-source-sets-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}/problem-sets`),
  { watch: [slug] },
)

const group = computed(() => groupData.value?.group)
const items = computed(() => data.value?.items ?? [])
const problemSets = computed(() => problemSetsData.value?.items ?? [])
const showCreate = ref(false)
const saving = ref(false)
const sourceSetNumber = ref('')
const form = reactive({
  title: '',
  description: '',
  startsAt: '',
  endsAt: '',
  freshSolveRequired: false,
  showMemberProgress: true,
  selectedProblems: [] as Array<{ number: number; track?: string | null; trackNumber?: number | null; visibility?: string | null; title: string; problemTier?: string | null; required?: boolean }>,
})

function formatDate(value?: string | null) {
  if (!value) return '-'
  return new Date(value).toLocaleDateString()
}

function formatPeriod(startsAt?: string | null, endsAt?: string | null) {
  if (!startsAt && !endsAt) return '-'
  return `${formatDate(startsAt)} - ${formatDate(endsAt)}`
}

function progressText(practice: any) {
  const progress = practice.myProgress
  if (!progress) return '-'
  const total = progress.requiredProblems || progress.totalProblems || practice._count?.items || 0
  return `${progress.requiredSolvedCount} / ${total}`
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
  }))
}

async function createPractice() {
  if (!form.title.trim() || form.selectedProblems.length === 0) return

  saving.value = true
  try {
    const response = await useApi<any>(`/groups/${slug.value}/practices`, {
      method: 'POST',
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
    await refresh()
    await navigateTo(`/groups/${slug.value}/practices/${response.practice.number}`)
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
          <h1 class="mb-2 text-3xl font-bold">{{ text('그룹 연습', 'Group practices') }}</h1>
          <p class="text-muted-foreground">
            {{ text('연습은 마감이나 점수보다 진행률 확인에 초점을 둔 문제 목록입니다.', 'Practices are problem lists focused on progress tracking rather than grades and deadlines.') }}
          </p>
        </div>
        <button v-if="group.canManage" class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto" @click="showCreate = !showCreate">
          <Plus class="h-4 w-4" />
          {{ showCreate ? text('목록 보기', 'Show list') : text('연습 만들기', 'Create practice') }}
        </button>
      </div>

      <form v-if="showCreate" class="space-y-6" @submit.prevent="createPractice">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('연습 정보', 'Practice details') }}</div>
            <div class="ui-card-description">
              {{ text('그룹 문제집을 가져와 시작하거나 직접 문제를 추가할 수 있습니다.', 'Start from a group problem set or add problems manually.') }}
            </div>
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
              <input id="title" v-model="form.title" class="ui-input" required :placeholder="text('제목을 입력하세요', 'Enter a title')" />
            </div>
            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
              <textarea id="description" v-model="form.description" class="ui-textarea min-h-[80px]" />
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <input v-model="form.startsAt" class="ui-input" type="datetime-local" />
              <input v-model="form.endsAt" class="ui-input" type="datetime-local" />
            </div>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.freshSolveRequired" type="checkbox" />
              {{ text('시작 이후 제출만 진행률에 반영', 'Require fresh solves') }}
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
            {{ saving ? text('생성 중...', 'Creating...') : text('연습 만들기', 'Create practice') }}
          </button>
          <button type="button" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto" @click="showCreate = false">
            {{ text('취소', 'Cancel') }}
          </button>
        </div>
      </form>

      <template v-else>
        <div v-if="items.length === 0" class="ui-empty">{{ text('연습이 없습니다.', 'No practices.') }}</div>
        <div v-else class="overflow-hidden border border-border">
          <NuxtLink
            v-for="practice in items"
            :key="practice.id"
            :to="`/groups/${slug}/practices/${practice.number}`"
            class="grid min-h-14 items-center gap-2 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-muted/40 md:grid-cols-[minmax(0,1fr)_130px_180px_80px]"
          >
            <div class="min-w-0">
              <div class="truncate font-semibold">{{ practice.title }}</div>
              <div class="mt-0.5 truncate text-xs text-muted-foreground">#{{ practice.number }}</div>
            </div>
            <div class="text-sm">
              <div class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">{{ progressText(practice) }}</span>
                <span v-if="practice.myProgress" class="text-xs text-muted-foreground">{{ practice.myProgress.progressPercent }}%</span>
              </div>
              <div v-if="practice.myProgress" class="mt-1 h-1 overflow-hidden bg-muted">
                <div class="h-full bg-green-500" :style="{ width: `${practice.myProgress.progressPercent}%` }" />
              </div>
            </div>
            <div class="truncate text-sm text-muted-foreground md:text-right">
              {{ formatPeriod(practice.startsAt, practice.endsAt) }}
            </div>
            <div class="text-sm text-muted-foreground md:text-right">
              {{ text('문제 {count}', '{count} problems', { count: practice._count?.items ?? 0 }) }}
            </div>
          </NuxtLink>
        </div>
      </template>
    </main>
  </div>
</template>

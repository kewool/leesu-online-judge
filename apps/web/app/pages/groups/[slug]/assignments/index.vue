<script setup lang="ts">
import { Plus } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '그룹 과제', en: 'Group Assignments' } })

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { text } = useLocale()

const { data: groupData } = await useAsyncData(
  () => `group-assignment-group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data, refresh } = await useAsyncData(
  () => `group-assignments-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}/assignments`),
  { watch: [slug] },
)
const { data: problemSetsData } = await useAsyncData(
  () => `group-assignment-source-sets-${slug.value}`,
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
  status: 'DRAFT',
  startsAt: '',
  dueAt: '',
  lateUntil: '',
  allowLateSubmissions: false,
  freshSolveRequired: true,
  showMemberProgress: true,
  selectedProblems: [] as Array<{ number: number; track?: string | null; trackNumber?: number | null; visibility?: string | null; title: string; problemTier?: string | null; required?: boolean; score?: number | null }>,
})

function formatDate(value?: string | null) {
  if (!value) return '-'
  return new Date(value).toLocaleDateString()
}

function statusLabel(status: string) {
  if (status === 'DRAFT') return text('초안', 'Draft')
  if (status === 'OPEN') return text('진행 중', 'Open')
  if (status === 'CLOSED') return text('마감', 'Closed')
  if (status === 'ARCHIVED') return text('보관', 'Archived')
  return status
}

function progressText(assignment: any) {
  const progress = assignment.myProgress
  if (!progress) return '-'
  const total = progress.requiredProblems || progress.totalProblems || assignment._count?.items || 0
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
    required: true,
    score: 1,
  }))
}

async function createAssignment() {
  if (!form.title.trim() || form.selectedProblems.length === 0) return
  if (form.allowLateSubmissions && (!form.dueAt || !form.lateUntil)) return

  saving.value = true
  try {
    const response = await useApi<any>(`/groups/${slug.value}/assignments`, {
      method: 'POST',
      body: {
        title: form.title,
        description: form.description,
        status: form.status,
        startsAt: form.startsAt || undefined,
        dueAt: form.dueAt || undefined,
        allowLateSubmissions: form.allowLateSubmissions,
        lateUntil: form.allowLateSubmissions ? form.lateUntil || undefined : undefined,
        freshSolveRequired: form.freshSolveRequired,
        showMemberProgress: form.showMemberProgress,
        items: form.selectedProblems.map((problem, index) => ({
          problemNumber: problem.number,
          order: index + 1,
          required: problem.required ?? true,
          score: problem.score ?? (problem.required === false ? 0 : 1),
        })),
      },
    })
    await refresh()
    await navigateTo(`/groups/${slug.value}/assignments/${response.assignment.number}`)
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
          <h1 class="mb-2 text-3xl font-bold">{{ text('그룹 과제', 'Group assignments') }}</h1>
          <p class="text-muted-foreground">
            {{ text('과제는 상태, 마감, 점수, 늦은 제출 정책을 가진 평가용 문제 목록입니다.', 'Assignments are graded problem lists with status, deadlines, scores, and late-submission policy.') }}
          </p>
        </div>
        <button v-if="group.canManage" class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto" @click="showCreate = !showCreate">
          <Plus class="h-4 w-4" />
          {{ showCreate ? text('목록 보기', 'Show list') : text('과제 만들기', 'Create assignment') }}
        </button>
      </div>

      <form v-if="showCreate" class="space-y-6" @submit.prevent="createAssignment">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('과제 정보', 'Assignment details') }}</div>
            <div class="ui-card-description">
              {{ text('그룹 문제집을 가져와 과제를 만들거나 직접 문제를 추가할 수 있습니다.', 'Import a group problem set or add problems manually.') }}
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
            <div>
              <select v-model="form.status" class="ui-select">
                <option value="DRAFT">{{ text('초안', 'Draft') }}</option>
                <option value="OPEN">{{ text('진행 중', 'Open') }}</option>
                <option value="CLOSED">{{ text('마감', 'Closed') }}</option>
                <option value="ARCHIVED">{{ text('보관', 'Archived') }}</option>
              </select>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="grid gap-1 text-sm">
                <span class="text-muted-foreground">{{ text('시작 시각', 'Start time') }}</span>
                <input v-model="form.startsAt" class="ui-input" type="datetime-local" />
              </label>
              <label class="grid gap-1 text-sm">
                <span class="text-muted-foreground">{{ text('마감 시각', 'Due time') }}</span>
                <input v-model="form.dueAt" class="ui-input" type="datetime-local" />
              </label>
            </div>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="form.allowLateSubmissions" type="checkbox" />
              {{ text('마감 후 정답도 진행률에 포함', 'Count solves after deadline') }}
            </label>
            <label v-if="form.allowLateSubmissions" class="grid gap-1 text-sm">
              <span class="text-muted-foreground">{{ text('늦은 제출 종료 시각', 'Late submission end time') }}</span>
              <input v-model="form.lateUntil" class="ui-input" type="datetime-local" required />
            </label>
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

        <ProblemSelectionEditor v-model:selected-problems="form.selectedProblems" show-required show-score />

        <div class="flex flex-col gap-3 sm:flex-row">
          <button
            type="submit"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="saving || !form.title.trim() || form.selectedProblems.length === 0 || (form.allowLateSubmissions && (!form.dueAt || !form.lateUntil))"
          >
            {{ saving ? text('생성 중...', 'Creating...') : text('과제 만들기', 'Create assignment') }}
          </button>
          <button type="button" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto" @click="showCreate = false">
            {{ text('취소', 'Cancel') }}
          </button>
        </div>
      </form>

      <template v-else>
        <div v-if="items.length === 0" class="ui-empty">{{ text('과제가 없습니다.', 'No assignments.') }}</div>
        <div v-else class="overflow-hidden border border-border">
          <NuxtLink
            v-for="assignment in items"
            :key="assignment.id"
            :to="`/groups/${slug}/assignments/${assignment.number}`"
            class="grid min-h-14 items-center gap-2 border-b border-border px-4 py-3 transition-colors last:border-b-0 hover:bg-muted/40 md:grid-cols-[minmax(0,1fr)_90px_130px_130px_80px]"
          >
            <div class="min-w-0">
              <div class="truncate font-semibold">{{ assignment.title }}</div>
              <div class="mt-0.5 truncate text-xs text-muted-foreground">#{{ assignment.number }}</div>
            </div>
            <div class="text-sm md:text-right">
              <span class="ui-badge ui-badge-outline">{{ statusLabel(assignment.status) }}</span>
            </div>
            <div class="text-sm">
              <div class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">{{ progressText(assignment) }}</span>
                <span v-if="assignment.myProgress" class="text-xs text-muted-foreground">{{ assignment.myProgress.progressPercent }}%</span>
              </div>
              <div v-if="assignment.myProgress" class="mt-1 h-1 overflow-hidden bg-muted">
                <div class="h-full bg-green-500" :style="{ width: `${assignment.myProgress.progressPercent}%` }" />
              </div>
            </div>
            <div class="truncate text-sm text-muted-foreground md:text-right">
              {{ text('마감 {date}', 'Due {date}', { date: formatDate(assignment.dueAt) }) }}
            </div>
            <div class="text-sm text-muted-foreground md:text-right">
              {{ text('문제 {count}', '{count} problems', { count: assignment._count?.items ?? 0 }) }}
            </div>
          </NuxtLink>
        </div>
      </template>
    </main>
  </div>
</template>

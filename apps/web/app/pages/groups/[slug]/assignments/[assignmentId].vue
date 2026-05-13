<script setup lang="ts">
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const assignmentId = computed(() => String(route.params.assignmentId))
const { text } = useLocale()
const { getProblemDisplayNumber } = useProblemNavigation()

const { data: groupData } = await useAsyncData(
  () => `group-assignment-detail-group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data, refresh } = await useAsyncData(
  () => `group-assignment-${slug.value}-${assignmentId.value}`,
  () => useApi<any>(`/groups/${slug.value}/assignments/${assignmentId.value}`),
  { watch: [slug, assignmentId] },
)
const { data: submissionsData, refresh: refreshSubmissions } = await useAsyncData(
  () => `group-assignment-submissions-${slug.value}-${assignmentId.value}-${groupData.value?.group?.canManage ? 'manage' : 'view'}`,
  () => groupData.value?.group?.canManage
    ? useApi<any>(`/groups/${slug.value}/assignments/${assignmentId.value}/submissions`)
    : Promise.resolve({ items: [] }),
  { watch: [slug, assignmentId, groupData] },
)

const group = computed(() => groupData.value?.group)
const assignment = computed(() => data.value?.assignment)
const progress = computed(() => data.value?.progress)
const myProgress = computed(() => progress.value?.members?.[0])
const submissions = computed(() => submissionsData.value?.items ?? [])
const editing = ref(false)
const saving = ref(false)
const closing = ref(false)
const deleting = ref(false)
const loadingSubmissionId = ref('')
const selectedSubmission = ref<any>(null)
const editForm = reactive({
  title: '',
  description: '',
  status: 'DRAFT',
  startsAt: '',
  dueAt: '',
  lateUntil: '',
  allowLateSubmissions: false,
  freshSolveRequired: true,
  showMemberProgress: true,
  problems: '',
})

const canCloseAssignment = computed(() => {
  return !!group.value?.canManage && !assignment.value?.closedAt && assignment.value?.status !== 'ARCHIVED'
})

useHead(() => ({ title: assignment.value ? `${assignment.value.title} | Leesu Online Judge` : 'Assignment' }))

watch(assignment, (value) => {
  if (!value) return
  Object.assign(editForm, {
    title: value.title ?? '',
    description: value.description ?? '',
    status: value.status ?? 'DRAFT',
    startsAt: toDateTimeLocal(value.startsAt),
    dueAt: toDateTimeLocal(value.dueAt),
    lateUntil: toDateTimeLocal(value.lateUntil),
    allowLateSubmissions: !!value.allowLateSubmissions,
    freshSolveRequired: value.freshSolveRequired !== false,
    showMemberProgress: value.showMemberProgress !== false,
    problems: (value.items ?? []).map((item: any) => item.problem?.number).filter(Boolean).join(' '),
  })
}, { immediate: true })

function formatDate(value?: string | null) {
  if (!value) return '-'
  return new Date(value).toLocaleString()
}

function toDateTimeLocal(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  const offsetMs = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16)
}

function parseProblems() {
  return editForm.problems
    .split(/[\s,]+/)
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0)
    .map((problemNumber, index) => ({ problemNumber, order: index + 1, required: true }))
}

async function saveAssignment() {
  if (!assignment.value) return
  saving.value = true
  try {
    await useApi(`/groups/${slug.value}/assignments/${assignment.value.number}`, {
      method: 'PATCH',
      body: {
        title: editForm.title,
        description: editForm.description,
        status: editForm.status,
        startsAt: editForm.startsAt || undefined,
        dueAt: editForm.dueAt || undefined,
        allowLateSubmissions: editForm.allowLateSubmissions,
        lateUntil: editForm.allowLateSubmissions ? editForm.lateUntil || undefined : undefined,
        freshSolveRequired: editForm.freshSolveRequired,
        showMemberProgress: editForm.showMemberProgress,
        items: parseProblems(),
      },
    })
    editing.value = false
    await refresh()
  } finally {
    saving.value = false
  }
}

async function closeAssignment() {
  if (!assignment.value || !canCloseAssignment.value || closing.value) return
  closing.value = true
  try {
    const result = await useApi<any>(`/groups/${slug.value}/assignments/${assignment.value.number}/close`, { method: 'POST' })
    if (data.value?.assignment) {
      data.value = {
        ...data.value,
        assignment: result?.assignment ?? { ...data.value.assignment, status: 'CLOSED' },
      }
    }
    await refresh()
    await refreshSubmissions()
  } finally {
    closing.value = false
  }
}

function timingLabel(timing?: string) {
  if (timing === 'LATE') return text('늦은 제출', 'Late')
  return text('정시', 'Regular')
}

async function viewAssignmentSubmission(submissionId: string) {
  loadingSubmissionId.value = submissionId
  try {
    selectedSubmission.value = await useApi<any>(`/groups/${slug.value}/assignments/${assignmentId.value}/submissions/${submissionId}`)
  } finally {
    loadingSubmissionId.value = ''
  }
}

async function deleteAssignment() {
  if (!assignment.value || !confirm(text('과제를 삭제할까요?', 'Delete this assignment?'))) return
  deleting.value = true
  try {
    await useApi(`/groups/${slug.value}/assignments/${assignment.value.number}`, { method: 'DELETE' })
    await navigateTo(`/groups/${slug.value}/assignments`)
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="assignment" class="page-container">
      <NuxtLink :to="`/groups/${slug}/assignments`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('과제 목록으로 돌아가기', 'Back to assignments') }}
      </NuxtLink>

      <div class="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h1 class="text-2xl font-bold">{{ assignment.title }}</h1>
            <span class="ui-badge ui-badge-secondary">{{ assignment.status }}</span>
            <span v-if="assignment.freshSolveRequired" class="ui-badge ui-badge-outline">{{ text('신규 제출', 'Fresh solve') }}</span>
          </div>
          <p class="whitespace-pre-wrap text-muted-foreground">{{ assignment.description || text('설명이 없습니다.', 'No description.') }}</p>
        </div>
        <div v-if="group?.canManage" class="flex gap-2">
          <NuxtLink :to="`/groups/${slug}/assignments/edit/${assignment.number}`" class="ui-button ui-button-outline ui-button-size-default">
            {{ text('수정', 'Edit') }}
          </NuxtLink>
          <button v-if="canCloseAssignment" class="ui-button ui-button-outline ui-button-size-default" :disabled="closing" @click="closeAssignment">{{ text('마감 처리', 'Close') }}</button>
          <button class="ui-button ui-button-destructive ui-button-size-default" :disabled="deleting" @click="deleteAssignment">{{ text('삭제', 'Delete') }}</button>
        </div>
      </div>

      <section class="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div class="border border-border p-3">
          <div class="text-sm text-muted-foreground">{{ text('시작', 'Start') }}</div>
          <div class="font-medium">{{ formatDate(assignment.startsAt) }}</div>
        </div>
        <div class="border border-border p-3">
          <div class="text-sm text-muted-foreground">{{ text('마감', 'Due') }}</div>
          <div class="font-medium">{{ formatDate(assignment.dueAt) }}</div>
        </div>
        <div class="border border-border p-3">
          <div class="text-sm text-muted-foreground">{{ text('늦은 제출 종료', 'Late until') }}</div>
          <div class="font-medium">{{ formatDate(assignment.lateUntil) }}</div>
        </div>
        <div class="border border-border p-3">
          <div class="text-sm text-muted-foreground">{{ text('문제 수', 'Problems') }}</div>
          <div class="font-medium">{{ assignment.items?.length ?? 0 }}</div>
        </div>
        <div class="border border-border p-3">
          <div class="text-sm text-muted-foreground">{{ text('마감 후 인정', 'Late solves') }}</div>
          <div class="font-medium">{{ assignment.allowLateSubmissions ? text('예', 'Yes') : text('아니오', 'No') }}</div>
        </div>
        <div class="border border-border p-3">
          <div class="text-sm text-muted-foreground">{{ text('마감 처리', 'Closed at') }}</div>
          <div class="font-medium">{{ formatDate(assignment.closedAt) }}</div>
        </div>
      </section>

      <section v-if="myProgress" class="ui-card mb-6">
        <div class="ui-card-content pt-6">
          <div class="mb-2 flex items-center justify-between text-sm">
            <span>{{ text('내 진행률', 'My progress') }}</span>
            <span>{{ myProgress.requiredSolvedCount }} / {{ progress.requiredProblems || progress.totalProblems }}</span>
          </div>
          <div class="h-2 overflow-hidden bg-muted">
            <div class="h-full bg-green-500" :style="{ width: `${myProgress.progressPercent}%` }" />
          </div>
          <div class="mt-2 text-right text-sm text-muted-foreground">{{ myProgress.earnedScore }} / {{ progress.totalScore }} pts</div>
        </div>
      </section>

      <div class="overflow-x-auto border border-border">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b">
              <th class="p-3 text-left">#</th>
              <th class="p-3 text-left">{{ text('문제', 'Problem') }}</th>
              <th class="p-3 text-right">{{ text('점수', 'Score') }}</th>
              <th class="p-3 text-right">{{ text('필수', 'Required') }}</th>
              <th class="p-3 text-right">{{ text('상태', 'Status') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in assignment.items" :key="item.id" class="border-b">
              <td class="p-3 font-mono">{{ item.order }}</td>
              <td class="p-3">
                <NuxtLink :to="`/problems/${item.problem.number}`" class="font-medium hover:underline">
                  #{{ getProblemDisplayNumber(item.problem) }} {{ item.problem.title }}
                </NuxtLink>
                <ProblemTierBadge :tier="item.problem.problemTier" class="ml-2" />
                <div v-if="item.note" class="mt-1 text-xs text-muted-foreground">{{ item.note }}</div>
              </td>
              <td class="p-3 text-right">{{ item.score ?? (item.required ? 1 : 0) }}</td>
              <td class="p-3 text-right">{{ item.required ? text('필수', 'Required') : text('선택', 'Optional') }}</td>
              <td class="p-3 text-right">{{ item.problem.isSolvedByMe ? text('해결', 'Solved') : '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <section v-if="group?.canManage" class="ui-card mt-6">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('제출 기록', 'Submissions') }}</div>
          <div class="ui-card-description">{{ text('그룹 멤버가 이 과제 문제에 제출한 기록입니다.', 'Submissions by group members for this assignment.') }}</div>
        </div>
        <div class="ui-card-content p-0">
          <div v-if="submissions.length === 0" class="p-4 text-sm text-muted-foreground">{{ text('제출 기록이 없습니다.', 'No submissions.') }}</div>
          <table v-else class="w-full text-sm">
            <thead>
              <tr class="border-b">
                <th class="p-3 text-left">{{ text('사용자', 'User') }}</th>
                <th class="p-3 text-left">{{ text('문제', 'Problem') }}</th>
                <th class="p-3 text-left">{{ text('결과', 'Result') }}</th>
                <th class="p-3 text-left">{{ text('구분', 'Timing') }}</th>
                <th class="p-3 text-right">{{ text('제출 시각', 'Submitted') }}</th>
                <th class="p-3 text-right">{{ text('코드', 'Code') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="submission in submissions" :key="submission.id" class="border-b">
                <td class="p-3">{{ submission.user.displayName }} (@{{ submission.user.handle }})</td>
                <td class="p-3">#{{ getProblemDisplayNumber(submission.problem) }} {{ submission.problem.title }}</td>
                <td class="p-3">{{ submission.verdict }}</td>
                <td class="p-3">
                  <span class="ui-badge" :class="submission.timing === 'LATE' ? 'ui-badge-secondary' : 'ui-badge-outline'">{{ timingLabel(submission.timing) }}</span>
                </td>
                <td class="p-3 text-right">{{ formatDate(submission.submittedAt) }}</td>
                <td class="p-3 text-right">
                  <button class="text-sm underline" :disabled="loadingSubmissionId === submission.id" @click="viewAssignmentSubmission(submission.id)">
                    {{ loadingSubmissionId === submission.id ? text('불러오는 중', 'Loading') : text('보기', 'View') }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="selectedSubmission" class="border-t border-border p-4">
            <div class="mb-2 text-sm font-medium">#{{ selectedSubmission.submission?.problem?.number }} {{ selectedSubmission.submission?.problem?.title }}</div>
            <pre class="max-h-[480px] overflow-auto bg-muted p-4 text-xs"><code>{{ selectedSubmission.sourceCode }}</code></pre>
          </div>
        </div>
      </section>

      <section v-if="progress?.members?.length > 1" class="ui-card mt-6">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('멤버 진행률', 'Member progress') }}</div>
        </div>
        <div class="ui-card-content p-0">
          <table class="w-full text-sm">
            <tbody>
              <tr v-for="member in progress.members" :key="member.user.id" class="border-b">
                <td class="p-3">{{ member.user.displayName }} (@{{ member.user.handle }})</td>
                <td class="p-3 text-right">{{ member.requiredSolvedCount }} / {{ progress.requiredProblems || progress.totalProblems }}</td>
                <td class="p-3 text-right">{{ member.earnedScore }} / {{ progress.totalScore }} pts</td>
                <td class="p-3 text-right">{{ member.progressPercent }}%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>
  </div>
</template>

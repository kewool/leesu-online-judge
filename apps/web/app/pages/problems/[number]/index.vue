<script setup lang="ts">
import { Clock, Database, MessageSquare, Save, StickyNote, Trash2 } from 'lucide-vue-next'

definePageMeta({
  title: '문제 상세',
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

const route = useRoute()
const { user, fetchMe } = useSession()
const {
  formatDate,
  getJudgeDataStatusLabel,
  getProblemVisibilityLabel,
  getProblemVerificationLabel,
  getTierClass,
  hasProblemTier,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi()

await fetchMe()

const problemNumber = computed(() => String(route.params.number))

const { data: problemData } = await useAsyncData(
  () => `problem-${problemNumber.value}`,
  () => useApi<any>(`/problems/${problemNumber.value}`),
)

const { data: submissionsData } = await useAsyncData(
  () => `problem-submissions-${problemNumber.value}`,
  () => useApi<any>(`/submissions?pageSize=20&problemNumber=${problemNumber.value}`),
)

const { data: postsData } = await useAsyncData(
  () => `problem-posts-${problemNumber.value}`,
  () => useApi<any>(`/posts?pageSize=10&problemNumber=${problemNumber.value}`),
)

const noteBundle = user.value
  ? await useAsyncData(
      () => `problem-note-${problemNumber.value}`,
      () => useApi<any>(`/problems/${problemNumber.value}/note`),
    )
  : { data: ref(null), refresh: async () => undefined }

const activeTab = ref<'description' | 'submissions' | 'discussion' | 'note'>('description')
const problem = computed(() => problemData.value?.problem)
const submissions = computed(() => submissionsData.value?.items ?? [])
const discussions = computed(() => postsData.value?.items ?? [])
const examples = computed(() => problem.value?.examples ?? [])
const showDifficultyVote = computed(
  () => !!user.value && !!problem.value?.canVoteDifficulty,
)
const canSubmit = computed(
  () =>
    problem.value?.judgeDataStatus === 'READY' &&
    (problem.value?.visibility === 'PUBLIC' || problem.value?.canEdit),
)
const submitButtonLabel = computed(() =>
  problem.value?.canEdit && problem.value?.visibility !== 'PUBLIC' ? '검증 제출' : '코드 제출',
)

const noteContent = ref('')
const noteSaved = ref(true)
const noteBusy = ref(false)

watchEffect(() => {
  noteContent.value = noteBundle.data.value?.note?.contentMd ?? ''
  noteSaved.value = true
})

const statementHtml = computed(() => useMarkdown(problem.value?.description ?? problem.value?.statementMd ?? ''))
const inputHtml = computed(() => useMarkdown(problem.value?.inputDescription ?? problem.value?.inputSpecMd ?? ''))
const outputHtml = computed(() => useMarkdown(problem.value?.outputDescription ?? problem.value?.outputSpecMd ?? ''))
const constraintHtml = computed(() => useMarkdown(problem.value?.constraintMd ?? ''))

function handleDifficultyVoteUpdated(updatedProblem: any) {
  problemData.value = {
    problem: updatedProblem,
  }
}

async function saveNote() {
  if (!user.value || !problem.value) return
  noteBusy.value = true

  try {
    await useApi(`/problems/${problem.value.number}/note`, {
      method: 'PATCH',
      body: {
        contentMd: noteContent.value,
      },
    })
    await noteBundle.refresh()
    noteSaved.value = true
  } finally {
    noteBusy.value = false
  }
}

async function deleteNote() {
  if (!user.value || !problem.value) return
  noteBusy.value = true

  try {
    await useApi(`/problems/${problem.value.number}/note`, {
      method: 'DELETE',
    })
    await noteBundle.refresh()
    noteContent.value = ''
    noteSaved.value = true
  } finally {
    noteBusy.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="problem" class="page-container">
      <NuxtLink
        to="/problems"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        문제 목록으로 돌아가기
      </NuxtLink>

      <div class="mb-8">
        <div class="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="mb-2 flex flex-wrap items-center gap-3">
              <span class="font-mono text-muted-foreground">#{{ problem.number }}</span>
              <span class="ui-badge ui-badge-secondary">{{ getProblemVisibilityLabel(problem.visibility) }}</span>
              <span class="ui-badge ui-badge-secondary">{{ getJudgeDataStatusLabel(problem.judgeDataStatus) }}</span>
              <span v-if="problem.canEdit" class="ui-badge ui-badge-secondary">
                {{ getProblemVerificationLabel(problem.verificationStatus) }}
              </span>
            </div>
            <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <h1 class="text-2xl font-bold">{{ problem.title }}</h1>
              <span
                v-if="hasProblemTier(problem.problemTier)"
                :class="['ui-badge ui-badge-outline shrink-0', getTierClass(problem.problemTier)]"
              >
                {{ problem.problemTier }}
              </span>
            </div>
            <div v-if="problem.createdBy" class="mt-2 text-sm text-muted-foreground">
              작성자
              <NuxtLink :to="`/profile/${problem.createdBy.handle}`" class="hover:underline">
                {{ problem.createdBy.displayName }}
              </NuxtLink>
            </div>
          </div>

          <div class="flex flex-col gap-2 sm:flex-row">
            <NuxtLink
              v-if="problem.canEdit"
              :to="`/problems/${problem.number}/judge-data`"
              class="ui-button ui-button-outline ui-button-size-default"
            >
              채점 데이터
            </NuxtLink>
            <NuxtLink
              v-if="problem.canEdit"
              :to="`/problems/${problem.number}/edit`"
              class="ui-button ui-button-outline ui-button-size-default"
            >
              문제 수정
            </NuxtLink>
            <NuxtLink
              v-if="user && canSubmit"
              :to="`/problems/${problem.number}/submit`"
              class="ui-button ui-button-default ui-button-size-default"
            >
              {{ submitButtonLabel }}
            </NuxtLink>
            <NuxtLink
              v-else-if="!user && canSubmit"
              to="/login"
              class="ui-button ui-button-default ui-button-size-default"
            >
              로그인 후 제출
            </NuxtLink>
          </div>
        </div>

        <div v-if="problem.canEdit && problem.judgeDataStatus !== 'READY'" class="mb-4 ui-alert">
          채점 데이터를 저장한 뒤 공개할 수 있습니다.
        </div>
        <div
          v-else-if="problem.canEdit && problem.verificationStatus !== 'VERIFIED'"
          class="mb-4 ui-alert"
        >
          정답 제출을 통과해야 공개할 수 있습니다.
        </div>

        <div class="mb-4 flex flex-wrap gap-2">
          <span
            v-for="tag in problem.tags"
            :key="tag.slug"
            class="ui-badge ui-badge-secondary"
          >
            {{ tag.name }}
          </span>
        </div>

        <div class="flex flex-wrap gap-6 text-sm text-muted-foreground">
          <div class="flex items-center gap-2">
            <Clock class="h-4 w-4" />
            <span>시간 제한: {{ problem.timeLimit }}</span>
          </div>
          <div class="flex items-center gap-2">
            <Database class="h-4 w-4" />
            <span>메모리 제한: {{ problem.memoryLimit }}</span>
          </div>
          <div>
            정답 비율:
            {{
              problem.submissionCount > 0
                ? `${((problem.acceptedCount / problem.submissionCount) * 100).toFixed(1)}% (${problem.acceptedCount}/${problem.submissionCount})`
                : '0.0%'
            }}
          </div>
        </div>
      </div>

      <div v-if="showDifficultyVote" class="mb-8">
        <ProblemDifficultyVote
          :problem-number="problem.number"
          :current-tier="problem.problemTier"
          :vote-count="problem.difficultyVoteCount ?? 0"
          :initial-vote="problem.viewerDifficultyVote"
          :can-vote="problem.canVoteDifficulty"
          @updated="handleDifficultyVoteUpdated"
        />
      </div>

      <div class="mb-6 flex flex-wrap gap-2">
        <div class="ui-tabs-list">
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'description' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'description'"
          >
            문제 설명
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'submissions' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'submissions'"
          >
            제출 현황
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'discussion' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'discussion'"
          >
            토론
          </button>
          <button
            v-if="user"
            type="button"
            :class="['ui-tabs-trigger', activeTab === 'note' ? 'ui-tabs-trigger-active' : '']"
            @click="activeTab = 'note'"
          >
            <StickyNote class="h-4 w-4" />
            내 메모
          </button>
        </div>
      </div>

      <div v-if="activeTab === 'description'" class="space-y-8">
        <section>
          <h2 class="mb-4 text-lg font-semibold">문제 설명</h2>
          <div class="ui-markdown" v-html="statementHtml" />
        </section>

        <section class="grid gap-6 md:grid-cols-2">
          <div>
            <h3 class="mb-2 font-semibold">입력</h3>
            <div class="ui-markdown bg-muted p-4" v-html="inputHtml" />
          </div>
          <div>
            <h3 class="mb-2 font-semibold">출력</h3>
            <div class="ui-markdown bg-muted p-4" v-html="outputHtml" />
          </div>
        </section>

        <section>
          <h2 class="mb-4 text-lg font-semibold">예시</h2>
          <div v-if="examples.length === 0" class="ui-empty">등록된 예시가 없습니다.</div>
          <div v-else class="space-y-4">
            <div
              v-for="(example, index) in examples"
              :key="`${problem.id}-example-${index}`"
              class="border border-border"
            >
              <div class="border-b border-border bg-muted/50 px-4 py-2">
                <span class="font-medium">예시 {{ index + 1 }}</span>
              </div>
              <div class="grid divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0">
                <div class="p-4">
                  <h4 class="mb-2 text-sm font-medium text-muted-foreground">입력</h4>
                  <pre class="overflow-x-auto bg-muted p-3 text-sm">{{ example.input || '(없음)' }}</pre>
                </div>
                <div class="p-4">
                  <h4 class="mb-2 text-sm font-medium text-muted-foreground">출력</h4>
                  <pre class="overflow-x-auto bg-muted p-3 text-sm">{{ example.output }}</pre>
                </div>
              </div>
              <div
                v-if="example.explanation"
                class="border-t border-border p-4 text-sm text-muted-foreground"
              >
                {{ example.explanation }}
              </div>
            </div>
          </div>
        </section>

        <section v-if="problem.constraints?.length || problem.constraintMd">
          <h2 class="mb-4 text-lg font-semibold">제약 조건</h2>
          <div v-if="problem.constraints?.length" class="space-y-2">
            <div
              v-for="constraint in problem.constraints"
              :key="constraint"
              class="rounded-md border border-border bg-muted/40 px-4 py-3 text-sm"
            >
              {{ constraint }}
            </div>
          </div>
          <div v-else class="ui-markdown" v-html="constraintHtml" />
        </section>
      </div>

      <div v-else-if="activeTab === 'submissions'">
        <div v-if="submissions.length === 0" class="ui-empty">아직 제출 기록이 없습니다.</div>
        <div v-else class="overflow-x-auto border border-border">
          <table class="w-full caption-bottom text-sm">
            <thead>
              <tr class="border-b">
                <th class="h-12 px-4 text-left align-middle font-medium text-muted-foreground">사용자</th>
                <th class="hidden h-12 w-28 px-4 text-left align-middle font-medium text-muted-foreground sm:table-cell">언어</th>
                <th class="h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground">결과</th>
                <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">실행 시간</th>
                <th class="hidden h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground lg:table-cell">메모리</th>
                <th class="hidden h-12 w-40 px-4 text-right align-middle font-medium text-muted-foreground md:table-cell">제출 시각</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="submission in submissions.slice(0, 10)"
                :key="submission.id"
                class="border-b transition-colors hover:bg-muted/50"
              >
                <td class="p-4 align-middle">
                  <span class="font-medium">{{ submission.user.displayName }}</span>
                </td>
                <td class="hidden p-4 align-middle sm:table-cell">
                  <span class="ui-badge ui-badge-secondary">
                    {{ getLanguageLabel(submission.languageKey) }}
                  </span>
                </td>
                <td class="p-4 align-middle">
                  <span
                    :class="[
                      'ui-badge ui-badge-outline',
                      getVerdictClass(submission.status, submission.verdict),
                    ]"
                  >
                    {{ getVerdictLabel(submission.status, submission.verdict) }}
                  </span>
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground md:table-cell">
                  {{ submission.runtimeMs ? `${submission.runtimeMs}ms` : '-' }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle font-mono text-sm text-muted-foreground lg:table-cell">
                  {{ submission.memoryKb ? `${Math.round(submission.memoryKb / 1024)}MB` : '-' }}
                </td>
                <td class="hidden whitespace-nowrap p-4 text-right align-middle text-sm text-muted-foreground md:table-cell">
                  {{ formatDate(submission.submittedAt) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-else-if="activeTab === 'discussion'">
        <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 class="font-semibold">토론</h3>
          <NuxtLink
            v-if="user"
            :to="`/board/new?problemNumber=${problem.number}`"
            class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
          >
            <MessageSquare class="h-4 w-4" />
            글 작성
          </NuxtLink>
        </div>
        <div v-if="discussions.length === 0" class="ui-empty">
          아직 등록된 토론이 없습니다.
        </div>
        <div v-else class="divide-y divide-border border border-border">
          <NuxtLink
            v-for="post in discussions"
            :key="post.id"
            :to="`/board/${post.id}`"
            class="block p-4 transition-colors hover:bg-muted/50"
          >
            <h4 class="mb-1 font-medium">{{ post.title }}</h4>
            <div class="text-sm text-muted-foreground">
              {{ post.author.displayName }} · 댓글 {{ post.commentCount }}
            </div>
          </NuxtLink>
        </div>
      </div>

      <div v-else-if="user">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <StickyNote class="h-5 w-5" />
              내 메모
            </div>
            <div class="ui-card-description">본인만 볼 수 있습니다.</div>
          </div>
          <div class="ui-card-content space-y-4">
            <textarea
              v-model="noteContent"
              placeholder="아이디어나 풀이 메모를 적어 두세요."
              class="ui-textarea min-h-[200px] font-mono text-sm"
              @input="noteSaved = false"
            />
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="text-sm text-muted-foreground">
                {{
                  noteBundle.data.value?.note?.updatedAt
                    ? `최근 저장 ${formatDate(noteBundle.data.value.note.updatedAt)}`
                    : '아직 저장한 메모가 없습니다.'
                }}
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  v-if="noteContent"
                  type="button"
                  class="ui-button ui-button-outline ui-button-size-sm text-destructive hover:text-destructive"
                  :disabled="noteBusy"
                  @click="deleteNote"
                >
                  <Trash2 class="h-4 w-4" />
                  삭제
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-sm"
                  :disabled="noteBusy"
                  @click="saveNote"
                >
                  <Save class="h-4 w-4" />
                  {{ noteBusy ? '저장 중...' : noteSaved ? '저장됨' : '저장' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">문제를 찾을 수 없습니다.</div>
    </main>
  </div>
</template>

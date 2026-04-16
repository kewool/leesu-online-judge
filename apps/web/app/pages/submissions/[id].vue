<script setup lang="ts">
definePageMeta({ titleText: { ko: '제출 상세', en: 'Submission Detail' } })

import CodeEditor from '~/components/CodeEditor.client.vue'

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const {
  formatDateTime,
  formatSourceLength,
  getLanguageLabel,
  getVerdictClass,
  getVerdictLabel,
} = useUi()

await fetchMe()

const submissionId = computed(() => String(route.params.id ?? ''))

const { data } = await useAsyncData(
  () => `submission-detail-${submissionId.value}`,
  () => useApi<any>(`/submissions/${submissionId.value}`),
  {
    watch: [submissionId],
  },
)

const submission = computed(() => data.value?.submission ?? null)
const canViewSource = computed(() => typeof submission.value?.sourceCode === 'string')
const testcaseResults = computed(() => submission.value?.testcaseResults ?? [])
const sourceLineCount = computed(() =>
  canViewSource.value
    ? Math.max(1, String(submission.value?.sourceCode ?? '').split(/\r\n|\r|\n/).length)
    : 0,
)
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="submission" class="page-container space-y-6">
      <div>
        <NuxtLink
          to="/submissions"
          class="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          {{ text('제출 현황으로 돌아가기', 'Back to submissions') }}
        </NuxtLink>

        <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 class="text-3xl font-bold">{{ text('제출 상세', 'Submission Detail') }}</h1>
            <p class="mt-2 font-mono text-sm text-muted-foreground">{{ submission.id }}</p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <span
              :class="[
                'ui-badge ui-badge-outline',
                getVerdictClass(submission.status, submission.verdict),
              ]"
            >
              {{ getVerdictLabel(submission.status, submission.verdict) }}
            </span>
            <span class="ui-badge ui-badge-secondary">{{ getLanguageLabel(submission.languageKey) }}</span>
            <span class="ui-badge ui-badge-outline">{{ formatSourceLength(submission.sourceLength) }}</span>
          </div>
        </div>
      </div>

      <section class="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">{{ text('문제', 'Problem') }}</div>
            <NuxtLink :to="`/problems/${submission.problem.number}`" class="ui-card-title text-lg hover:underline">
              #{{ submission.problem.number }} {{ submission.problem.title }}
            </NuxtLink>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">{{ text('사용자', 'User') }}</div>
            <NuxtLink :to="`/profile/${submission.user.handle}`" class="ui-card-title text-lg hover:underline">
              {{ submission.user.displayName }}
            </NuxtLink>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">{{ text('제출 시각', 'Submitted at') }}</div>
            <div class="ui-card-title text-lg">{{ formatDateTime(submission.submittedAt) }}</div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">{{ text('채점 완료', 'Finished at') }}</div>
            <div class="ui-card-title text-lg">
              {{ submission.finishedAt ? formatDateTime(submission.finishedAt) : '-' }}
            </div>
          </div>
        </div>
      </section>

      <section class="grid gap-4 md:grid-cols-3">
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">{{ text('점수', 'Score') }}</div>
            <div class="ui-card-title text-xl font-mono">{{ submission.score }}</div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">{{ text('실행 시간', 'Runtime') }}</div>
            <div class="ui-card-title text-xl font-mono">
              {{ submission.runtimeMs ? `${submission.runtimeMs}ms` : '-' }}
            </div>
          </div>
        </div>
        <div class="ui-card">
          <div class="ui-card-header pb-2">
            <div class="ui-card-description text-xs">{{ text('메모리', 'Memory') }}</div>
            <div class="ui-card-title text-xl font-mono">
              {{ submission.memoryKb ? `${Math.round(submission.memoryKb / 1024)}MB` : '-' }}
            </div>
          </div>
        </div>
      </section>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('소스 코드', 'Source code') }}</div>
        </div>
        <div class="ui-card-content">
          <div
            v-if="canViewSource"
            class="overflow-hidden border border-border bg-card shadow-sm"
          >
            <div class="flex items-center justify-between border-b border-border bg-muted px-4 py-2 text-xs text-muted-foreground">
              <span class="font-medium">{{ getLanguageLabel(submission.languageKey) }}</span>
              <span class="font-mono">
                {{ text('줄 수 {count}', '{count} lines', { count: sourceLineCount }) }}
              </span>
            </div>

            <ClientOnly>
              <CodeEditor
                :model-value="submission.sourceCode"
                :language-key="submission.languageKey"
                readonly
              />
              <template #fallback>
                <pre
                  class="max-h-[400px] overflow-auto bg-muted px-4 py-3 font-mono text-sm leading-6 whitespace-pre"
                >{{ submission.sourceCode }}</pre>
              </template>
            </ClientOnly>
          </div>
          <div v-else class="text-sm text-muted-foreground">
            {{ text('코드는 작성자와 운영진만 볼 수 있습니다.', 'Only the author and staff can view the source code.') }}
          </div>
        </div>
      </section>

      <section v-if="submission.compilerOutput || submission.stdoutPreview || submission.stderrPreview" class="grid gap-4 lg:grid-cols-3">
        <div v-if="submission.compilerOutput" class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">{{ text('컴파일 출력', 'Compiler output') }}</div>
          </div>
          <div class="ui-card-content">
            <pre class="max-h-[280px] overflow-auto border border-border bg-muted p-4 font-mono text-xs leading-6 whitespace-pre">{{ submission.compilerOutput }}</pre>
          </div>
        </div>

        <div v-if="submission.stdoutPreview" class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">stdout</div>
          </div>
          <div class="ui-card-content">
            <pre class="max-h-[280px] overflow-auto border border-border bg-muted p-4 font-mono text-xs leading-6 whitespace-pre">{{ submission.stdoutPreview }}</pre>
          </div>
        </div>

        <div v-if="submission.stderrPreview" class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">stderr</div>
          </div>
          <div class="ui-card-content">
            <pre class="max-h-[280px] overflow-auto border border-border bg-muted p-4 font-mono text-xs leading-6 whitespace-pre">{{ submission.stderrPreview }}</pre>
          </div>
        </div>
      </section>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('테스트케이스 결과', 'Test case results') }}</div>
        </div>
        <div class="ui-card-content">
          <div v-if="testcaseResults.length === 0" class="text-sm text-muted-foreground">
            {{ text('표시할 테스트케이스 결과가 없습니다.', 'There are no test case results to show.') }}
          </div>
          <div v-else class="overflow-x-auto border border-border">
            <table class="w-full caption-bottom text-sm">
              <thead>
                <tr class="border-b">
                  <th class="h-12 w-20 px-4 text-left align-middle font-medium text-muted-foreground">#</th>
                  <th class="h-12 w-36 px-4 text-left align-middle font-medium text-muted-foreground">{{ text('결과', 'Result') }}</th>
                  <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('시간', 'Runtime') }}</th>
                  <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('메모리', 'Memory') }}</th>
                  <th class="h-12 w-24 px-4 text-right align-middle font-medium text-muted-foreground">{{ text('점수', 'Score') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="item in testcaseResults"
                  :key="item.id"
                  class="border-b transition-colors hover:bg-muted/50"
                >
                  <td class="p-4 align-middle font-mono">{{ item.caseIndex + 1 }}</td>
                  <td class="p-4 align-middle">
                    <span :class="['ui-badge ui-badge-outline', getVerdictClass(null, item.verdict)]">
                      {{ getVerdictLabel(null, item.verdict) }}
                    </span>
                  </td>
                  <td class="p-4 text-right align-middle font-mono text-muted-foreground">
                    {{ item.runtimeMs ? `${item.runtimeMs}ms` : '-' }}
                  </td>
                  <td class="p-4 text-right align-middle font-mono text-muted-foreground">
                    {{ item.memoryKb ? `${Math.round(item.memoryKb / 1024)}MB` : '-' }}
                  </td>
                  <td class="p-4 text-right align-middle font-mono text-muted-foreground">
                    {{ item.score }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">{{ text('제출을 찾을 수 없습니다.', 'Submission not found.') }}</div>
    </main>
  </div>
</template>

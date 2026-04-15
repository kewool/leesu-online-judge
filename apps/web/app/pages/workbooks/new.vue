<script setup lang="ts">
import { ArrowLeft, Search } from 'lucide-vue-next'

definePageMeta({ title: '문제집 만들기' })

const { user, fetchMe } = useSession()
const { getTierClass } = useUi()

await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const { data } = await useAsyncData('workbook-new-problems', () => useApi<any>('/problems?pageSize=100'))

const problems = computed(() => data.value?.items ?? [])

const form = reactive({
  title: '',
  description: '',
  visibility: 'PUBLIC',
  selectedProblems: [] as number[],
})

const search = ref('')
const isSaving = ref(false)

const filteredProblems = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return problems.value

  return problems.value.filter((problem: any) => {
    return problem.title.toLowerCase().includes(keyword) || String(problem.number).includes(keyword)
  })
})

function toggleProblem(problemNumber: number) {
  if (form.selectedProblems.includes(problemNumber)) {
    form.selectedProblems = form.selectedProblems.filter((item) => item !== problemNumber)
  } else {
    form.selectedProblems = [...form.selectedProblems, problemNumber]
  }
}

function toSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9가-힣\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function handleSubmit() {
  if (!form.title.trim() || form.selectedProblems.length === 0) return

  isSaving.value = true
  try {
    const response = await useApi<any>('/workbooks', {
      method: 'POST',
      body: {
        slug: toSlug(form.title),
        title: form.title,
        description: form.description,
        visibility: form.visibility,
        problems: form.selectedProblems.map((problemNumber, index) => ({
          problemNumber,
          order: index + 1,
        })),
      },
    })

    await navigateTo(`/workbooks/${response.workbook.slug}`)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-4xl px-4 py-8">
      <NuxtLink
        to="/workbooks"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        문제집 목록으로
      </NuxtLink>

      <h1 class="mb-6 text-2xl font-bold">문제집 만들기</h1>

      <form class="space-y-6" @submit.prevent="handleSubmit">
        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">문제집 정보</div>
            <div class="ui-card-description">제목과 설명을 입력하세요.</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="space-y-2">
              <label for="title" class="text-sm font-medium">제목</label>
              <input
                id="title"
                v-model="form.title"
                class="ui-input"
                placeholder="예: 출력 연습 문제집"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">설명</label>
              <textarea
                id="description"
                v-model="form.description"
                class="ui-textarea min-h-[80px]"
                placeholder="문제집 설명을 입력하세요."
              />
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div class="text-sm font-medium">공개</div>
                <p class="text-sm text-muted-foreground">모든 사용자가 이 문제집을 볼 수 있습니다.</p>
              </div>
              <button
                type="button"
                :class="['ui-switch', form.visibility === 'PUBLIC' ? 'ui-switch-on' : 'ui-switch-off']"
                role="switch"
                :aria-checked="form.visibility === 'PUBLIC'"
                @click="form.visibility = form.visibility === 'PUBLIC' ? 'PRIVATE' : 'PUBLIC'"
              >
                <span
                  :class="[
                    'ui-switch-thumb',
                    form.visibility === 'PUBLIC' ? 'translate-x-5' : 'translate-x-0',
                  ]"
                />
              </button>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title">문제 선택</div>
            <div class="ui-card-description">
              문제집에 포함할 문제를 고르세요. ({{ form.selectedProblems.length }}개 선택)
            </div>
          </div>
          <div class="ui-card-content">
            <div class="relative mb-4">
              <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input v-model="search" type="search" placeholder="문제 검색..." class="ui-input pl-10" />
            </div>

            <div class="max-h-[400px] overflow-y-auto border border-border">
              <label
                v-for="problem in filteredProblems"
                :key="problem.number"
                class="flex cursor-pointer flex-wrap items-center gap-3 border-b border-border p-3 hover:bg-muted/50 sm:flex-nowrap"
              >
                <input
                  type="checkbox"
                  class="h-4 w-4"
                  :checked="form.selectedProblems.includes(problem.number)"
                  @change="toggleProblem(problem.number)"
                />
                <span class="w-12 font-mono text-sm text-muted-foreground">#{{ problem.number }}</span>
                <span class="flex-1 font-medium">{{ problem.title }}</span>
                <span :class="['ui-badge ui-badge-outline', getTierClass(problem.problemTier)]">
                  {{ problem.problemTier }}
                </span>
              </label>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-3 sm:flex-row sm:gap-4">
          <button
            type="submit"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="isSaving || !form.title.trim() || form.selectedProblems.length === 0"
          >
            {{ isSaving ? '생성 중...' : '문제집 만들기' }}
          </button>
          <NuxtLink to="/workbooks" class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto">
            취소
          </NuxtLink>
        </div>
      </form>
    </main>
  </div>
</template>

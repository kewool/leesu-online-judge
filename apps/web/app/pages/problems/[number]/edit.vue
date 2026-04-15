<script setup lang="ts">
definePageMeta({
  title: '문제 수정',
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

const route = useRoute()
const { user, fetchMe } = useSession()
await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const problemNumber = computed(() => String(route.params.number))
const isSaving = ref(false)
const errorMessage = ref('')

const { data: problemData } = await useAsyncData(
  () => `problem-edit-${problemNumber.value}`,
  () => useApi<any>(`/problems/${problemNumber.value}`),
)

const problem = computed(() => problemData.value?.problem)

if (problem.value && !problem.value.canEdit) {
  await navigateTo(`/problems/${problemNumber.value}`)
}

async function handleSubmit(payload: Record<string, unknown>) {
  errorMessage.value = ''
  isSaving.value = true

  try {
    const response = await useApi<any>(`/problems/${problemNumber.value}`, {
      method: 'PATCH',
      body: payload,
    })

    await navigateTo(`/problems/${response.problem.number}`)
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? '문제를 수정하지 못했습니다.'
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <NuxtLink :to="`/problems/${problemNumber}`" class="text-sm text-muted-foreground hover:text-foreground">
          문제로 돌아가기
        </NuxtLink>
        <NuxtLink
          :to="`/problems/${problemNumber}/judge-data`"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
        >
          채점 데이터
        </NuxtLink>
      </div>

      <ProblemEditorForm
        v-if="problem"
        heading="문제 수정"
        submit-label="문제 저장"
        :submitting="isSaving"
        :error-message="errorMessage"
        :initial-problem="problem"
        :allow-title-edit="false"
        @submit="handleSubmit"
      />

      <div v-else class="ui-empty">문제를 불러오는 중입니다.</div>
    </main>
  </div>
</template>

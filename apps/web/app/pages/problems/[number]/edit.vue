<script setup lang="ts">
definePageMeta({
  titleText: { ko: '문제 수정', en: 'Edit Problem' },
  validate: (route) => /^\d+$/.test(String(route.params.number ?? '')),
})

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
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
    errorMessage.value = error?.data?.message ?? text('문제를 수정하지 못했습니다.', 'Failed to update the problem.')
  } finally {
    isSaving.value = false
  }
}

async function handleUploadImage(file: File) {
  const formData = new FormData()
  formData.append('file', file)

  const response = await useApi<any>(`/problems/${problemNumber.value}/assets`, {
    method: 'POST',
    body: formData,
  })

  return response.asset.markdown as string
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <NuxtLink :to="`/problems/${problemNumber}`" class="text-sm text-muted-foreground hover:text-foreground">
          {{ text('문제로 돌아가기', 'Back to problem') }}
        </NuxtLink>
        <NuxtLink
          :to="`/problems/${problemNumber}/judge-data`"
          class="ui-button ui-button-outline ui-button-size-sm w-full sm:w-auto"
        >
          {{ text('채점 데이터', 'Judge data') }}
        </NuxtLink>
      </div>

      <ProblemEditorForm
        v-if="problem"
        :heading="text('문제 수정', 'Edit problem')"
        :submit-label="text('문제 저장', 'Save problem')"
        :submitting="isSaving"
        :error-message="errorMessage"
        :initial-problem="problem"
        :upload-image="handleUploadImage"
        :allow-title-edit="false"
        @submit="handleSubmit"
      />

      <div v-else class="ui-empty">{{ text('문제를 불러오는 중입니다.', 'Loading problem...') }}</div>
    </main>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ titleText: { ko: '문제 만들기', en: 'Create Problem' } })

const { user, fetchMe } = useSession()
const { text } = useLocale()
await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const isSaving = ref(false)
const errorMessage = ref('')

async function handleSubmit(payload: Record<string, unknown>) {
  errorMessage.value = ''
  isSaving.value = true

  try {
    const response = await useApi<any>('/problems', {
      method: 'POST',
      body: payload,
    })

    await navigateTo(`/problems/${response.problem.number}/judge-data`)
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('문제를 생성하지 못했습니다.', 'Failed to create the problem.')
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-6">
        <NuxtLink to="/problems" class="text-sm text-muted-foreground hover:text-foreground">
          {{ text('문제 목록으로 돌아가기', 'Back to problems') }}
        </NuxtLink>
      </div>

      <ProblemEditorForm
        :heading="text('문제 만들기', 'Create problem')"
        :submit-label="text('초안 저장', 'Save draft')"
        :submitting="isSaving"
        :error-message="errorMessage"
        @submit="handleSubmit"
      />
    </main>
  </div>
</template>

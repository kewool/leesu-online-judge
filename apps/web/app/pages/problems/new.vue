<script setup lang="ts">
definePageMeta({ title: '문제 만들기' })

const { user, fetchMe } = useSession()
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
    errorMessage.value = error?.data?.message ?? '문제를 생성하지 못했습니다.'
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
          문제 목록으로 돌아가기
        </NuxtLink>
      </div>

      <ProblemEditorForm
        heading="문제 만들기"
        submit-label="초안 저장"
        :submitting="isSaving"
        :error-message="errorMessage"
        @submit="handleSubmit"
      />
    </main>
  </div>
</template>

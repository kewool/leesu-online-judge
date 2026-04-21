<script setup lang="ts">
definePageMeta({ titleText: { ko: '문제 만들기', en: 'Create Problem' } })

const { user, fetchMe } = useSession()
const { text } = useLocale()
const route = useRoute()
await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

const isSaving = ref(false)
const errorMessage = ref('')
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const initialTrack = computed(() =>
  String(route.query.track ?? '').toUpperCase() === 'AI_ML' ? 'AI_ML' : 'ALGORITHM',
)
const initialJudgeType = computed(() =>
  initialTrack.value === 'AI_ML' ? 'AI_NUMERIC' : 'FASTRUNNER',
)
const draftAssetKey = ref(
  globalThis.crypto?.randomUUID?.() ??
    `draft-${Math.random().toString(36).slice(2, 14)}`,
)

async function handleUploadImage(file: File) {
  const formData = new FormData()
  formData.append('file', file)

  const response = await useApi<any>(`/problem-drafts/${draftAssetKey.value}/assets`, {
    method: 'POST',
    body: formData,
  })

  return response.asset.markdown as string
}

async function handleSubmit(payload: Record<string, unknown>) {
  errorMessage.value = ''
  isSaving.value = true

  try {
    const response = await useApi<any>('/problems', {
      method: 'POST',
      body: {
        ...payload,
        draftAssetKey: draftAssetKey.value,
      },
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
        :upload-image="handleUploadImage"
        :allow-track-edit="isAdmin"
        :initial-track="initialTrack"
        :initial-judge-type="initialJudgeType"
        @submit="handleSubmit"
      />
    </main>
  </div>
</template>

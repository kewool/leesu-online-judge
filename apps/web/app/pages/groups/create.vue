<script setup lang="ts">
definePageMeta({ titleText: { ko: '그룹 만들기', en: 'Create Group' } })

const { text } = useLocale()

const isSaving = ref(false)
const form = reactive({
  name: '',
  slug: '',
  description: '',
  visibility: 'PUBLIC',
  joinPolicy: 'OPEN',
})

useAutoSlug(() => form.name, toRef(form, 'slug'), 48)

async function handleSubmit() {
  if (!form.name.trim() || !form.slug.trim()) return
  isSaving.value = true
  try {
    const response = await useApi<any>('/groups', {
      method: 'POST',
      body: {
        name: form.name,
        slug: form.slug,
        description: form.description,
        visibility: form.visibility,
        joinPolicy: form.joinPolicy,
      },
    })
    await navigateTo(`/groups/${response.group.slug}`)
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-3xl px-4 py-8">
      <NuxtLink to="/groups" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('그룹 목록으로 돌아가기', 'Back to groups') }}
      </NuxtLink>

      <h1 class="mb-6 text-2xl font-bold">{{ text('그룹 만들기', 'Create group') }}</h1>

      <form class="ui-card" @submit.prevent="handleSubmit">
        <div class="ui-card-content space-y-5 pt-6">
          <div class="space-y-2">
            <label class="text-sm font-medium">{{ text('이름', 'Name') }} <span class="text-destructive">*</span></label>
            <input v-model="form.name" class="ui-input" required />
          </div>

          <div class="space-y-2">
            <label class="text-sm font-medium">URL slug <span class="text-destructive">*</span></label>
            <input v-model="form.slug" class="ui-input font-mono" required placeholder="algorithm-study" />
            <p class="text-xs text-muted-foreground">{{ text('영문 소문자, 숫자, 하이픈만 사용할 수 있습니다.', 'Use lowercase letters, numbers, and hyphens only.') }}</p>
          </div>

          <div class="space-y-2">
            <label class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
            <textarea v-model="form.description" class="ui-textarea min-h-[120px]" />
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2">
              <label class="text-sm font-medium">{{ text('공개 범위', 'Visibility') }}</label>
              <select v-model="form.visibility" class="ui-select">
                <option value="PUBLIC">{{ text('공개', 'Public') }}</option>
                <option value="PRIVATE">{{ text('비공개', 'Private') }}</option>
              </select>
            </div>

            <div class="space-y-2">
              <label class="text-sm font-medium">{{ text('가입 방식', 'Join policy') }}</label>
              <select v-model="form.joinPolicy" class="ui-select">
                <option value="OPEN">{{ text('바로 가입', 'Open') }}</option>
                <option value="APPROVAL">{{ text('승인 필요', 'Approval') }}</option>
                <option value="INVITE_ONLY">{{ text('초대 전용', 'Invite only') }}</option>
                <option value="CLOSED">{{ text('가입 닫힘', 'Closed') }}</option>
              </select>
            </div>
          </div>
        </div>

        <div class="ui-card-footer flex gap-3">
          <button class="ui-button ui-button-default ui-button-size-default" :disabled="isSaving || !form.name.trim() || !form.slug.trim()">
            {{ isSaving ? text('생성 중...', 'Creating...') : text('생성', 'Create') }}
          </button>
          <NuxtLink to="/groups" class="ui-button ui-button-outline ui-button-size-default">
            {{ text('취소', 'Cancel') }}
          </NuxtLink>
        </div>
      </form>
    </main>
  </div>
</template>

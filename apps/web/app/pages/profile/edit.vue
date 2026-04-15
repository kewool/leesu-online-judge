<script setup lang="ts">
definePageMeta({ title: '프로필 수정' })

const { user, fetchMe } = useSession()
await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const { data } = await useAsyncData('profile-edit-me', () =>
  useApi<any>(`/users/profile/${user.value?.handle}`),
)

const form = reactive({
  handle: '',
  displayName: '',
  bio: '',
  school: '',
  countryCode: '',
})

const isSaving = ref(false)
const saved = ref(false)
const error = ref('')

watchEffect(() => {
  const current = data.value?.user
  if (!current) return
  form.handle = current.handle || ''
  form.displayName = current.displayName || ''
  form.bio = current.bio || ''
  form.school = current.school || ''
  form.countryCode = current.countryCode || ''
})

async function handleSubmit() {
  error.value = ''
  isSaving.value = true
  saved.value = false

  try {
    const response = await useApi<any>('/users/me', {
      method: 'PATCH',
      body: {
        displayName: form.displayName,
        bio: form.bio || undefined,
        school: form.school || undefined,
        countryCode: form.countryCode || undefined,
      },
    })
    data.value = {
      user: response.user,
    }
    await fetchMe()
    saved.value = true
  } catch (caught: any) {
    error.value = caught?.data?.message ?? '프로필을 저장하지 못했습니다.'
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-2xl px-4 py-8">
      <NuxtLink
        v-if="user"
        :to="`/profile/${user.handle}`"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        프로필로 돌아가기
      </NuxtLink>

      <div class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">프로필 수정</div>
          <div class="ui-card-description">프로필 정보를 업데이트합니다.</div>
        </div>
        <div class="ui-card-content">
          <form class="space-y-6" @submit.prevent="handleSubmit">
            <div v-if="saved" class="ui-alert border-green-500/20 bg-green-500/10 text-green-600">
              프로필이 저장되었습니다.
            </div>
            <div v-if="error" class="ui-alert ui-alert-destructive">
              {{ error }}
            </div>

            <div class="space-y-2">
              <label for="handle" class="text-sm font-medium">아이디</label>
              <input
                id="handle"
                v-model="form.handle"
                class="ui-input"
                readonly
                disabled
              />
            </div>

            <div class="space-y-2">
              <label for="displayName" class="text-sm font-medium">표시 이름</label>
              <input id="displayName" v-model="form.displayName" class="ui-input" required />
            </div>

            <div class="space-y-2">
              <label for="bio" class="text-sm font-medium">소개</label>
              <textarea
                id="bio"
                v-model="form.bio"
                placeholder="간단한 자기소개를 작성하세요."
                class="ui-textarea min-h-[100px]"
              />
            </div>

            <div class="space-y-2">
              <label for="school" class="text-sm font-medium">소속</label>
              <input id="school" v-model="form.school" class="ui-input" placeholder="학교 또는 회사" />
            </div>

            <div class="space-y-2">
              <label for="countryCode" class="text-sm font-medium">국가 코드</label>
              <input id="countryCode" v-model="form.countryCode" class="ui-input" placeholder="KR" maxlength="2" />
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:gap-4">
              <button type="submit" class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto" :disabled="isSaving">
                {{ isSaving ? '저장 중...' : '변경사항 저장' }}
              </button>
              <NuxtLink
                v-if="user"
                :to="`/profile/${user.handle}`"
                class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              >
                취소
              </NuxtLink>
            </div>
          </form>
        </div>
      </div>
    </main>
  </div>
</template>

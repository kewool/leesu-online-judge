<script setup lang="ts">
definePageMeta({ titleText: { ko: '프로필 수정', en: 'Edit Profile' } })

const { user, fetchMe } = useSession()
const { text } = useLocale()
await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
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
const isUploadingAvatar = ref(false)
const isRemovingAvatar = ref(false)
const saved = ref(false)
const error = ref('')
const avatarError = ref('')
const avatarInput = ref<HTMLInputElement | null>(null)
const avatarPreviewUrl = ref<string | null>(null)

const currentAvatarUrl = computed(
  () => avatarPreviewUrl.value || data.value?.user?.avatarUrl || null,
)

watchEffect(() => {
  const current = data.value?.user
  if (!current) return
  form.handle = current.handle || ''
  form.displayName = current.displayName || ''
  form.bio = current.bio || ''
  form.school = current.school || ''
  form.countryCode = current.countryCode || ''
})

onBeforeUnmount(() => {
  if (avatarPreviewUrl.value?.startsWith('blob:')) {
    URL.revokeObjectURL(avatarPreviewUrl.value)
  }
})

async function handleAvatarChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0] ?? null
  avatarError.value = ''

  if (avatarPreviewUrl.value?.startsWith('blob:')) {
    URL.revokeObjectURL(avatarPreviewUrl.value)
    avatarPreviewUrl.value = null
  }

  if (!file) {
    return
  }

  const previewUrl = URL.createObjectURL(file)
  avatarPreviewUrl.value = previewUrl
  isUploadingAvatar.value = true

  try {
    const body = new FormData()
    body.append('file', file)

    const response = await useApi<any>('/users/me/avatar', {
      method: 'POST',
      body,
    })

    data.value = {
      user: {
        ...data.value?.user,
        ...response.user,
      },
    }

    if (avatarInput.value) {
      avatarInput.value.value = ''
    }

    if (previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl)
    }

    avatarPreviewUrl.value = null
    await fetchMe({ force: true })
  } catch (caught: any) {
    if (previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl)
    }

    avatarPreviewUrl.value = null
    avatarError.value =
      caught?.data?.message ??
      text(
        '프로필 이미지를 업로드하지 못했습니다.',
        'Failed to upload the profile image.',
      )
  } finally {
    isUploadingAvatar.value = false
  }
}

async function handleAvatarDelete() {
  avatarError.value = ''
  isRemovingAvatar.value = true

  try {
    const response = await useApi<any>('/users/me/avatar', {
      method: 'DELETE',
    })

    data.value = {
      user: {
        ...data.value?.user,
        ...response.user,
      },
    }

    if (avatarInput.value) {
      avatarInput.value.value = ''
    }

    if (avatarPreviewUrl.value?.startsWith('blob:')) {
      URL.revokeObjectURL(avatarPreviewUrl.value)
    }

    avatarPreviewUrl.value = null
    await fetchMe({ force: true })
  } catch (caught: any) {
    avatarError.value =
      caught?.data?.message ??
      text(
        '프로필 이미지를 삭제하지 못했습니다.',
        'Failed to delete the profile image.',
      )
  } finally {
    isRemovingAvatar.value = false
  }
}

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
      user: {
        ...data.value?.user,
        ...response.user,
      },
    }

    await fetchMe({ force: true })
    saved.value = true
  } catch (caught: any) {
    error.value =
      caught?.data?.message ??
      text('프로필을 저장하지 못했습니다.', 'Failed to save the profile.')
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-3xl px-4 py-8">
      <NuxtLink
        v-if="user"
        :to="`/profile/${user.handle}`"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        {{ text('프로필로 돌아가기', 'Back to profile') }}
      </NuxtLink>

      <div class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('프로필 수정', 'Edit profile') }}</div>
        </div>
        <div class="ui-card-content">
          <form class="space-y-6" @submit.prevent="handleSubmit">
            <div
              v-if="saved"
              class="ui-alert border-green-500/20 bg-green-500/10 text-green-600"
            >
              {{ text('저장했습니다.', 'Saved.') }}
            </div>
            <div v-if="error" class="ui-alert ui-alert-destructive">
              {{ error }}
            </div>

            <section class="space-y-4 border border-border p-4">
              <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
                <UserAvatar
                  :name="form.displayName || form.handle"
                  :avatar-url="currentAvatarUrl"
                  size-class="size-24"
                  text-class="text-2xl"
                />
                <div class="flex-1 space-y-3">
                  <div class="space-y-2">
                    <label for="avatar" class="text-sm font-medium">
                      {{ text('프로필 이미지', 'Profile image') }}
                    </label>
                    <input
                      id="avatar"
                      ref="avatarInput"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      class="ui-input py-1"
                      :disabled="isUploadingAvatar"
                      @change="handleAvatarChange"
                    />
                    <p class="text-xs text-muted-foreground">
                      {{ text('JPG, PNG, WEBP · 최대 5MB', 'JPG, PNG, WEBP · up to 5MB') }}
                    </p>
                  </div>
                  <div v-if="avatarError" class="ui-alert ui-alert-destructive">
                    {{ avatarError }}
                  </div>
                  <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div v-if="isUploadingAvatar" class="text-sm text-muted-foreground">
                      {{ text('업로드 중...', 'Uploading...') }}
                    </div>
                    <button
                      type="button"
                      class="ui-button ui-button-outline ui-button-size-default"
                      :disabled="isRemovingAvatar || !data?.user?.avatarUrl"
                      @click="handleAvatarDelete"
                    >
                      {{
                        isRemovingAvatar
                          ? text('삭제 중...', 'Deleting...')
                          : text('이미지 삭제', 'Delete image')
                      }}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <div class="space-y-2">
              <label for="handle" class="text-sm font-medium">{{ text('아이디', 'ID') }}</label>
              <input
                id="handle"
                v-model="form.handle"
                class="ui-input"
                readonly
                disabled
              />
            </div>

            <div class="space-y-2">
              <label for="displayName" class="text-sm font-medium">
                {{ text('닉네임', 'Nickname') }}
              </label>
              <input id="displayName" v-model="form.displayName" class="ui-input" required />
            </div>

            <div class="space-y-2">
              <label for="bio" class="text-sm font-medium">{{ text('자기소개', 'Bio') }}</label>
              <textarea
                id="bio"
                v-model="form.bio"
                :placeholder="
                  text(
                    '한두 문장으로 자신을 소개해 보세요.',
                    'Introduce yourself in a sentence or two.',
                  )
                "
                class="ui-textarea min-h-[140px]"
              />
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div class="space-y-2">
                <label for="school" class="text-sm font-medium">
                  {{ text('소속', 'Affiliation') }}
                </label>
                <input
                  id="school"
                  v-model="form.school"
                  class="ui-input"
                  :placeholder="text('학교 또는 회사', 'School or company')"
                />
              </div>

              <div class="space-y-2">
                <label for="countryCode" class="text-sm font-medium">
                  {{ text('국가 코드', 'Country code') }}
                </label>
                <input
                  id="countryCode"
                  v-model="form.countryCode"
                  class="ui-input"
                  placeholder="KR"
                  maxlength="2"
                />
              </div>
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:gap-4">
              <button
                type="submit"
                class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
                :disabled="isSaving"
              >
                {{ isSaving ? text('저장 중...', 'Saving...') : text('저장', 'Save') }}
              </button>
              <NuxtLink
                v-if="user"
                :to="`/profile/${user.handle}`"
                class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              >
                {{ text('취소', 'Cancel') }}
              </NuxtLink>
            </div>
          </form>
        </div>
      </div>
    </main>
  </div>
</template>

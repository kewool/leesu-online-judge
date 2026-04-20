<script setup lang="ts">
definePageMeta({ titleText: { ko: '비밀번호 재설정', en: 'Reset password' } })

const route = useRoute()
const { text } = useLocale()

const token = computed(() =>
  typeof route.query.token === 'string' ? route.query.token : '',
)

const form = reactive({
  password: '',
  confirmPassword: '',
})

const isLoading = ref(false)
const success = ref(false)
const error = ref('')

async function handleSubmit() {
  error.value = ''

  if (!token.value) {
    error.value = text(
      '비밀번호 재설정 링크가 올바르지 않습니다.',
      'The password reset link is invalid.',
    )
    return
  }

  if (form.password !== form.confirmPassword) {
    error.value = text('비밀번호가 일치하지 않습니다.', 'Passwords do not match.')
    return
  }

  if (form.password.length < 8) {
    error.value = text(
      '비밀번호는 8자 이상이어야 합니다.',
      'Password must be at least 8 characters.',
    )
    return
  }

  isLoading.value = true

  try {
    await useApi('/auth/password-reset/confirm', {
      method: 'POST',
      body: {
        token: token.value,
        password: form.password,
      },
    })
    success.value = true
  } catch (caught: any) {
    error.value =
      caught?.data?.message ??
      text(
        '비밀번호 재설정 링크가 만료되었거나 올바르지 않습니다.',
        'The password reset link is expired or invalid.',
      )
  } finally {
    isLoading.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <div class="flex items-center justify-center px-4 py-16">
      <div class="ui-card w-full max-w-md">
        <div class="ui-card-header space-y-1">
          <div class="ui-card-title text-2xl">{{ text('비밀번호 재설정', 'Reset password') }}</div>
          <div class="ui-card-description">
            {{ text('새 비밀번호를 입력하세요.', 'Enter a new password.') }}
          </div>
        </div>

        <form v-if="!success" @submit.prevent="handleSubmit">
          <div class="ui-card-content space-y-4">
            <div v-if="error" class="ui-alert ui-alert-destructive">
              {{ error }}
            </div>

            <div v-if="!token" class="ui-alert ui-alert-destructive">
              {{ text('비밀번호 재설정 토큰이 없습니다.', 'Password reset token is missing.') }}
            </div>

            <div class="space-y-2">
              <label for="password" class="text-sm font-medium">{{ text('새 비밀번호', 'New password') }}</label>
              <input
                id="password"
                v-model="form.password"
                type="password"
                class="ui-input"
                autocomplete="new-password"
                minlength="8"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="confirmPassword" class="text-sm font-medium">
                {{ text('새 비밀번호 확인', 'Confirm new password') }}
              </label>
              <input
                id="confirmPassword"
                v-model="form.confirmPassword"
                type="password"
                class="ui-input"
                autocomplete="new-password"
                minlength="8"
                required
              />
            </div>
          </div>

          <div class="ui-card-footer flex-col gap-4 pt-4">
            <button
              type="submit"
              class="ui-button ui-button-default ui-button-size-default w-full"
              :disabled="isLoading || !token"
            >
              {{ isLoading ? text('변경 중...', 'Changing...') : text('비밀번호 변경', 'Change password') }}
            </button>
            <NuxtLink to="/login" class="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
              {{ text('로그인으로 돌아가기', 'Back to login') }}
            </NuxtLink>
          </div>
        </form>

        <div v-else class="ui-card-content space-y-4">
          <div class="ui-alert">
            {{ text('비밀번호가 변경되었습니다. 새 비밀번호로 로그인하세요.', 'Password changed. Log in with your new password.') }}
          </div>
          <NuxtLink to="/login" class="ui-button ui-button-default ui-button-size-default w-full">
            {{ text('로그인하기', 'Log in') }}
          </NuxtLink>
        </div>
      </div>
    </div>
  </div>
</template>

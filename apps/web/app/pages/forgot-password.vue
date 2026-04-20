<script setup lang="ts">
definePageMeta({ titleText: { ko: '비밀번호 찾기', en: 'Find password' } })

const { text } = useLocale()

const form = reactive({
  handleOrEmail: '',
})

const isLoading = ref(false)
const submitted = ref(false)
const error = ref('')
const debugResetUrl = ref('')

async function handleSubmit() {
  error.value = ''
  debugResetUrl.value = ''
  isLoading.value = true

  try {
    const response = await useApi<{ success: true; debugResetUrl?: string }>(
      '/auth/password-reset/request',
      {
        method: 'POST',
        body: {
          handleOrEmail: form.handleOrEmail,
        },
      },
    )
    submitted.value = true
    debugResetUrl.value = response.debugResetUrl ?? ''
  } catch {
    error.value = text(
      '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      'Could not process the request. Please try again later.',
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
          <div class="ui-card-title text-2xl">{{ text('비밀번호 찾기', 'Find password') }}</div>
          <div class="ui-card-description">
            {{ text('가입한 아이디 또는 이메일을 입력하세요.', 'Enter your ID or email.') }}
          </div>
        </div>

        <form v-if="!submitted" @submit.prevent="handleSubmit">
          <div class="ui-card-content space-y-4">
            <div v-if="error" class="ui-alert ui-alert-destructive">
              {{ error }}
            </div>

            <div class="space-y-2">
              <label for="handleOrEmail" class="text-sm font-medium">
                {{ text('아이디 또는 이메일', 'ID or email') }}
              </label>
              <input
                id="handleOrEmail"
                v-model="form.handleOrEmail"
                type="text"
                class="ui-input"
                placeholder="you@example.com"
                autocomplete="username"
                required
              />
            </div>
          </div>

          <div class="ui-card-footer flex-col gap-4 pt-4">
            <button
              type="submit"
              class="ui-button ui-button-default ui-button-size-default w-full"
              :disabled="isLoading"
            >
              {{ isLoading ? text('전송 중...', 'Sending...') : text('재설정 메일 받기', 'Send reset email') }}
            </button>
            <NuxtLink to="/login" class="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
              {{ text('로그인으로 돌아가기', 'Back to login') }}
            </NuxtLink>
          </div>
        </form>

        <div v-else class="ui-card-content space-y-4">
          <div class="ui-alert">
            {{
              text(
                '입력한 정보와 일치하는 계정이 있으면 비밀번호 재설정 메일을 보냈습니다.',
                'If an account matches the information you entered, a reset email has been sent.',
              )
            }}
          </div>
          <div v-if="debugResetUrl" class="rounded-md border border-border bg-muted p-3 text-xs break-all">
            {{ debugResetUrl }}
          </div>
          <NuxtLink to="/login" class="ui-button ui-button-outline ui-button-size-default w-full">
            {{ text('로그인으로 돌아가기', 'Back to login') }}
          </NuxtLink>
        </div>
      </div>
    </div>
  </div>
</template>

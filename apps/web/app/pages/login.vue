<script setup lang="ts">
definePageMeta({ titleText: { ko: '로그인', en: 'Log in' } })

const route = useRoute()
const { user, login } = useSession()
const { text } = useLocale()
const redirectTarget = computed(() =>
  normalizeLoginRedirect(typeof route.query.redirect === 'string' ? route.query.redirect : '/'),
)

if (user.value) {
  await navigateTo(redirectTarget.value)
}

const form = reactive({
  handleOrEmail: '',
  password: '',
  rememberMe: false,
})

const isLoading = ref(false)
const error = ref('')

async function handleSubmit() {
  error.value = ''
  isLoading.value = true

  try {
    await login(form)
    await navigateTo(redirectTarget.value)
  } catch {
    error.value = text(
      '아이디 또는 이메일과 비밀번호를 확인해 주세요.',
      'Check your ID or email and password.',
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
          <div class="ui-card-title text-2xl">{{ text('로그인', 'Log in') }}</div>
          <div class="ui-card-description">
            {{ text('계정에 로그인하세요', 'Sign in to your account') }}
          </div>
        </div>
        <form @submit.prevent="handleSubmit">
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
                :placeholder="text('you@example.com 또는 your_id', 'you@example.com or your_id')"
                class="ui-input"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="password" class="text-sm font-medium">
                {{ text('비밀번호', 'Password') }}
              </label>
              <input
                id="password"
                v-model="form.password"
                type="password"
                :placeholder="text('비밀번호를 입력하세요', 'Enter your password')"
                class="ui-input"
                required
              />
            </div>

            <label class="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                v-model="form.rememberMe"
                type="checkbox"
                class="h-4 w-4"
              />
              {{ text('로그인 유지', 'Keep me signed in') }}
            </label>
            <div class="text-right">
              <NuxtLink to="/forgot-password" class="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
                {{ text('비밀번호를 잊으셨나요?', 'Forgot your password?') }}
              </NuxtLink>
            </div>
          </div>

          <div class="ui-card-footer flex-col gap-4 pt-4">
            <button
              type="submit"
              class="ui-button ui-button-default ui-button-size-default w-full"
              :disabled="isLoading"
            >
              {{ isLoading ? text('로그인 중...', 'Signing in...') : text('로그인', 'Log in') }}
            </button>
            <p class="text-center text-sm text-muted-foreground">
              {{ text('계정이 없으신가요?', "Don't have an account?") }}
              <NuxtLink to="/register" class="text-foreground underline underline-offset-4 hover:text-primary">
                {{ text('회원가입', 'Sign up') }}
              </NuxtLink>
            </p>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

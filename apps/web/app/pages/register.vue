<script setup lang="ts">
definePageMeta({ titleText: { ko: '회원가입', en: 'Sign up' } })

const { user, fetchMe, register } = useSession()
const { locale, text } = useLocale()

await fetchMe()

if (user.value) {
  await navigateTo('/')
}

const form = reactive({
  handle: '',
  displayName: '',
  email: '',
  password: '',
  confirmPassword: '',
})

const isLoading = ref(false)
const error = ref('')

async function handleSubmit() {
  error.value = ''

  if (form.password !== form.confirmPassword) {
    error.value = text('비밀번호가 일치하지 않습니다', 'Passwords do not match.')
    return
  }

  if (form.password.length < 8) {
    error.value = text('비밀번호는 8자 이상이어야 합니다', 'Password must be at least 8 characters.')
    return
  }

  if (!form.displayName.trim()) {
    error.value = text('닉네임을 입력해 주세요', 'Enter a nickname.')
    return
  }

  isLoading.value = true

  try {
    await register({
      handle: form.handle,
      email: form.email,
      password: form.password,
      displayName: form.displayName.trim(),
      locale: locale.value,
    })
    await navigateTo('/')
  } catch (caught: any) {
    error.value = caught?.data?.message ?? text('이미 존재하는 아이디 또는 이메일입니다', 'That ID or email is already in use.')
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
          <div class="ui-card-title text-2xl">{{ text('회원가입', 'Sign up') }}</div>
          <div class="ui-card-description">{{ text('새 계정을 만드세요', 'Create a new account') }}</div>
        </div>
        <form @submit.prevent="handleSubmit">
          <div class="ui-card-content space-y-4">
            <div v-if="error" class="ui-alert ui-alert-destructive">
              {{ error }}
            </div>

            <div class="space-y-2">
              <label for="handle" class="text-sm font-medium">{{ text('아이디', 'ID') }}</label>
              <input
                id="handle"
                v-model="form.handle"
                type="text"
                placeholder="your_id"
                class="ui-input"
                minlength="3"
                maxlength="20"
                pattern="[a-z0-9_]+"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="displayName" class="text-sm font-medium">{{ text('닉네임', 'Nickname') }}</label>
              <input
                id="displayName"
                v-model="form.displayName"
                type="text"
                :placeholder="text('닉네임', 'Nickname')"
                class="ui-input"
                maxlength="50"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="email" class="text-sm font-medium">{{ text('이메일', 'Email') }}</label>
              <input
                id="email"
                v-model="form.email"
                type="email"
                placeholder="you@example.com"
                class="ui-input"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="password" class="text-sm font-medium">{{ text('비밀번호', 'Password') }}</label>
              <input
                id="password"
                v-model="form.password"
                type="password"
                :placeholder="text('8자 이상', 'At least 8 characters')"
                class="ui-input"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="confirmPassword" class="text-sm font-medium">{{ text('비밀번호 확인', 'Confirm password') }}</label>
              <input
                id="confirmPassword"
                v-model="form.confirmPassword"
                type="password"
                :placeholder="text('비밀번호를 다시 입력하세요', 'Enter your password again')"
                class="ui-input"
                required
              />
            </div>
          </div>

          <div class="ui-card-footer flex-col gap-4 pt-4">
            <button type="submit" class="ui-button ui-button-default ui-button-size-default w-full" :disabled="isLoading">
              {{ isLoading ? text('계정 생성 중...', 'Creating account...') : text('계정 만들기', 'Create account') }}
            </button>
            <p class="text-center text-xs leading-5 text-muted-foreground">
              {{ text('가입하면', 'By signing up, you agree to the') }}
              <NuxtLink to="/terms" class="text-foreground underline underline-offset-4 hover:text-primary">
                {{ text('이용약관', 'Terms') }}
              </NuxtLink>
              {{ text('및', 'and') }}
              <NuxtLink to="/privacy" class="text-foreground underline underline-offset-4 hover:text-primary">
                {{ text('개인정보처리방침', 'Privacy Policy') }}
              </NuxtLink>
              {{ text('에 동의한 것으로 봅니다.', '.') }}
            </p>
            <p class="text-center text-sm text-muted-foreground">
              {{ text('이미 계정이 있으신가요?', 'Already have an account?') }}
              <NuxtLink to="/login" class="text-foreground underline underline-offset-4 hover:text-primary">
                {{ text('로그인', 'Log in') }}
              </NuxtLink>
            </p>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ title: '회원가입' })

const { user, fetchMe, register } = useSession()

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
    error.value = '비밀번호가 일치하지 않습니다'
    return
  }

  if (form.password.length < 8) {
    error.value = '비밀번호는 8자 이상이어야 합니다'
    return
  }

  if (!form.displayName.trim()) {
    error.value = '닉네임을 입력해 주세요'
    return
  }

  isLoading.value = true

  try {
    await register({
      handle: form.handle,
      email: form.email,
      password: form.password,
      displayName: form.displayName.trim(),
    })
    await navigateTo('/')
  } catch (caught: any) {
    error.value = caught?.data?.message ?? '이미 존재하는 아이디 또는 이메일입니다'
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
          <div class="ui-card-title text-2xl">회원가입</div>
          <div class="ui-card-description">새 계정을 만드세요</div>
        </div>
        <form @submit.prevent="handleSubmit">
          <div class="ui-card-content space-y-4">
            <div v-if="error" class="ui-alert ui-alert-destructive">
              {{ error }}
            </div>

            <div class="space-y-2">
              <label for="handle" class="text-sm font-medium">아이디</label>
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
              <label for="displayName" class="text-sm font-medium">닉네임</label>
              <input
                id="displayName"
                v-model="form.displayName"
                type="text"
                placeholder="닉네임"
                class="ui-input"
                maxlength="50"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="email" class="text-sm font-medium">이메일</label>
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
              <label for="password" class="text-sm font-medium">비밀번호</label>
              <input
                id="password"
                v-model="form.password"
                type="password"
                placeholder="8자 이상"
                class="ui-input"
                required
              />
            </div>

            <div class="space-y-2">
              <label for="confirmPassword" class="text-sm font-medium">비밀번호 확인</label>
              <input
                id="confirmPassword"
                v-model="form.confirmPassword"
                type="password"
                placeholder="비밀번호를 다시 입력하세요"
                class="ui-input"
                required
              />
            </div>
          </div>

          <div class="ui-card-footer flex-col gap-4 pt-4">
            <button type="submit" class="ui-button ui-button-default ui-button-size-default w-full" :disabled="isLoading">
              {{ isLoading ? '계정 생성 중...' : '계정 만들기' }}
            </button>
            <p class="text-center text-xs leading-5 text-muted-foreground">
              가입하면
              <NuxtLink to="/terms" class="text-foreground underline underline-offset-4 hover:text-primary">
                이용약관
              </NuxtLink>
              및
              <NuxtLink to="/privacy" class="text-foreground underline underline-offset-4 hover:text-primary">
                개인정보처리방침
              </NuxtLink>
              에 동의한 것으로 봅니다.
            </p>
            <p class="text-center text-sm text-muted-foreground">
              이미 계정이 있으신가요?
              <NuxtLink to="/login" class="text-foreground underline underline-offset-4 hover:text-primary">
                로그인
              </NuxtLink>
            </p>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

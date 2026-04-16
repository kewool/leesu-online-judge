<script setup lang="ts">
definePageMeta({ title: '로그인' })

const { user, fetchMe, login } = useSession()

await fetchMe()

if (user.value) {
  await navigateTo('/')
}

const form = reactive({
  handleOrEmail: '',
  password: '',
})

const isLoading = ref(false)
const error = ref('')

async function handleSubmit() {
  error.value = ''
  isLoading.value = true

  try {
    await login(form)
    await navigateTo('/')
  } catch {
    error.value = '아이디 또는 이메일, 비밀번호를 확인해 주세요.'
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
          <div class="ui-card-title text-2xl">로그인</div>
          <div class="ui-card-description">계정에 로그인하세요</div>
        </div>
        <form @submit.prevent="handleSubmit">
          <div class="ui-card-content space-y-4">
            <div v-if="error" class="ui-alert ui-alert-destructive">
              {{ error }}
            </div>

            <div class="space-y-2">
              <label for="handleOrEmail" class="text-sm font-medium">아이디 또는 이메일</label>
              <input
                id="handleOrEmail"
                v-model="form.handleOrEmail"
                type="text"
                placeholder="you@example.com 또는 your_id"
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
                placeholder="비밀번호를 입력하세요"
                class="ui-input"
                required
              />
            </div>
          </div>

          <div class="ui-card-footer flex-col gap-4 pt-4">
            <button type="submit" class="ui-button ui-button-default ui-button-size-default w-full" :disabled="isLoading">
              {{ isLoading ? '로그인 중...' : '로그인' }}
            </button>
            <p class="text-center text-sm text-muted-foreground">
              계정이 없으신가요?
              <NuxtLink to="/register" class="text-foreground underline underline-offset-4 hover:text-primary">
                회원가입
              </NuxtLink>
            </p>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

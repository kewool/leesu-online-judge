<script setup lang="ts">
import { Bell, Code, Globe, Trash2 } from 'lucide-vue-next'

definePageMeta({ title: '설정' })

const { user, fetchMe } = useSession()
await fetchMe()

if (!user.value) {
  await navigateTo('/login')
}

const { data, refresh } = await useAsyncData('settings-page', () =>
  useApi<{
    settings: {
      email: string
      locale: string
      preferredLanguage: string
      emailNotificationsEnabled: boolean
      submissionAlertsEnabled: boolean
    }
  }>('/users/me/settings'),
)

const form = reactive({
  locale: 'ko',
  preferredLanguage: 'python3',
  emailNotificationsEnabled: true,
  submissionAlertsEnabled: true,
})

const isSaving = ref(false)
const isDeleting = ref(false)
const saved = ref(false)
const error = ref('')

watchEffect(() => {
  const settings = data.value?.settings
  if (!settings) return
  form.locale = settings.locale || 'ko'
  form.preferredLanguage = settings.preferredLanguage || 'python3'
  form.emailNotificationsEnabled = settings.emailNotificationsEnabled
  form.submissionAlertsEnabled = settings.submissionAlertsEnabled
})

async function handleSave() {
  isSaving.value = true
  saved.value = false
  error.value = ''

  try {
    await useApi('/users/me/settings', {
      method: 'PATCH',
      body: {
        locale: form.locale,
        preferredLanguage: form.preferredLanguage,
        emailNotificationsEnabled: form.emailNotificationsEnabled,
        submissionAlertsEnabled: form.submissionAlertsEnabled,
      },
    })
    await refresh()
    saved.value = true
  } catch {
    error.value = '설정을 저장하지 못했습니다.'
  } finally {
    isSaving.value = false
  }
}

async function handleDeleteAccount() {
  if (!import.meta.client) return
  if (!window.confirm('계정을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.')) {
    return
  }

  isDeleting.value = true
  error.value = ''

  try {
    await useApi('/users/me', { method: 'DELETE' })
    await useApi('/auth/logout', { method: 'POST' }).catch(() => undefined)
    user.value = null
    await navigateTo('/')
  } catch (caught) {
    error.value =
      caught instanceof Error
        ? caught.message
        : '계정을 삭제하지 못했습니다.'
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-2xl px-4 py-8">
      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">설정</h1>
        <p class="text-muted-foreground">계정과 개발 환경 설정을 관리합니다.</p>
      </div>

      <form class="space-y-6" @submit.prevent="handleSave">
        <div v-if="saved" class="ui-alert border-green-500/20 bg-green-500/10 text-green-600">
          설정이 저장되었습니다.
        </div>
        <div v-if="error" class="ui-alert ui-alert-destructive">
          {{ error }}
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Globe class="h-5 w-5" />
              계정
            </div>
            <div class="ui-card-description">기본 언어와 계정 정보를 관리합니다.</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="space-y-2">
              <label for="email" class="text-sm font-medium">이메일</label>
              <input
                id="email"
                :value="data?.settings?.email"
                disabled
                class="ui-input bg-muted"
              />
            </div>

            <div class="space-y-2">
              <label for="locale" class="text-sm font-medium">표시 언어</label>
              <select id="locale" v-model="form.locale" class="ui-select">
                <option value="ko">한국어</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Code class="h-5 w-5" />
              코딩 환경
            </div>
            <div class="ui-card-description">기본 제출 언어를 설정합니다.</div>
          </div>
          <div class="ui-card-content">
            <div class="space-y-2">
              <label for="preferredLanguage" class="text-sm font-medium">기본 언어</label>
              <select id="preferredLanguage" v-model="form.preferredLanguage" class="ui-select">
                <option value="python3">Python 3</option>
                <option value="cpp17">C++17</option>
                <option value="java17">Java 17</option>
              </select>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Bell class="h-5 w-5" />
              알림
            </div>
            <div class="ui-card-description">알림 수신 여부를 설정합니다.</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div class="text-sm font-medium">이메일 알림</div>
                <p class="text-sm text-muted-foreground">운영 공지와 주요 업데이트를 받습니다.</p>
              </div>
              <button
                type="button"
                :class="['ui-switch', form.emailNotificationsEnabled ? 'ui-switch-on' : 'ui-switch-off']"
                role="switch"
                :aria-checked="form.emailNotificationsEnabled"
                @click="form.emailNotificationsEnabled = !form.emailNotificationsEnabled"
              >
                <span
                  :class="['ui-switch-thumb', form.emailNotificationsEnabled ? 'translate-x-5' : 'translate-x-0']"
                />
              </button>
            </div>

            <div class="ui-separator my-2" />

            <div class="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div class="text-sm font-medium">채점 결과 알림</div>
                <p class="text-sm text-muted-foreground">제출 결과를 실시간 알림으로 받습니다.</p>
              </div>
              <button
                type="button"
                :class="['ui-switch', form.submissionAlertsEnabled ? 'ui-switch-on' : 'ui-switch-off']"
                role="switch"
                :aria-checked="form.submissionAlertsEnabled"
                @click="form.submissionAlertsEnabled = !form.submissionAlertsEnabled"
              >
                <span
                  :class="['ui-switch-thumb', form.submissionAlertsEnabled ? 'translate-x-5' : 'translate-x-0']"
                />
              </button>
            </div>
          </div>
        </div>

        <div class="flex justify-end">
          <button
            type="submit"
            class="ui-button ui-button-default ui-button-size-default"
            :disabled="isSaving"
          >
            {{ isSaving ? '저장 중...' : '설정 저장' }}
          </button>
        </div>

        <div class="ui-card border-destructive/50">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2 text-destructive">
              <Trash2 class="h-5 w-5" />
              위험 구역
            </div>
            <div class="ui-card-description">
              계정을 삭제하면 제출 기록과 개인 메모도 함께 삭제됩니다.
            </div>
          </div>
          <div class="ui-card-content">
            <button
              type="button"
              class="ui-button ui-button-destructive ui-button-size-default"
              :disabled="isDeleting"
              @click="handleDeleteAccount"
            >
              {{ isDeleting ? '삭제 중...' : '계정 삭제' }}
            </button>
          </div>
        </div>
      </form>
    </main>
  </div>
</template>

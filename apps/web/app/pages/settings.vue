<script setup lang="ts">
import { Bell, Code, Globe, Palette, Trash2 } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '설정', en: 'Settings' } })

const { user, fetchMe } = useSession()
const { localeOptions, setLocale, text } = useLocale()
const { setThemePreference, themePreference } = useTheme()
await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

type SettingsPayload = {
  settings: {
    email: string
    locale: string
    preferredLanguage: string
    emailNotificationsEnabled: boolean
    submissionAlertsEnabled: boolean
  }
}

const [{ data, refresh }, { data: languagesData }] = await Promise.all([
  useAsyncData('settings-page', () => useApi<SettingsPayload>('/users/me/settings')),
  useAsyncData('settings-languages', () =>
    useApi<{ items: Array<{ key: string; label: string }> }>('/languages'),
  ),
])

const languages = computed(() => languagesData.value?.items ?? [])
const themeOptions = computed(() => [
  { value: 'system', label: text('시스템 설정', 'System setting') },
  { value: 'light', label: text('라이트 모드', 'Light mode') },
  { value: 'dark', label: text('다크 모드', 'Dark mode') },
] as const)

const form = reactive({
  email: '',
  locale: 'ko',
  preferredLanguage: 'python3',
  emailNotificationsEnabled: true,
  submissionAlertsEnabled: true,
})

const isSaving = ref(false)
const isDeleting = ref(false)
const saved = ref(false)
const error = ref('')

function syncFormFromSettings(settings: SettingsPayload['settings'] | null | undefined) {
  if (!settings) {
    return
  }

  const nextLocale = settings.locale || 'ko'
  const preferredLanguage = settings.preferredLanguage || 'python3'
  const nextPreferredLanguage =
    languages.value.length > 0 &&
    !languages.value.some((item) => item.key === preferredLanguage)
      ? languages.value[0]!.key
      : preferredLanguage

  form.email = settings.email || ''
  form.locale = nextLocale
  form.preferredLanguage = nextPreferredLanguage
  form.emailNotificationsEnabled = settings.emailNotificationsEnabled
  form.submissionAlertsEnabled = settings.submissionAlertsEnabled
  setLocale(nextLocale)
}

function handleThemeChange(event: Event) {
  const value = (event.target as HTMLSelectElement | null)?.value
  if (value === 'light' || value === 'dark' || value === 'system') {
    setThemePreference(value)
  }
}

watch(
  [() => data.value?.settings, languages],
  ([settings]) => {
    syncFormFromSettings(settings)
  },
  { immediate: true },
)

async function handleSave() {
  isSaving.value = true
  saved.value = false
  error.value = ''

  try {
    const response = await useApi<SettingsPayload>('/users/me/settings', {
      method: 'PATCH',
      body: {
        email: form.email,
        locale: form.locale,
        preferredLanguage: form.preferredLanguage,
        emailNotificationsEnabled: form.emailNotificationsEnabled,
        submissionAlertsEnabled: form.submissionAlertsEnabled,
      },
    })

    data.value = response
    syncFormFromSettings(response.settings)

    if (user.value) {
      user.value = {
        ...user.value,
        email: response.settings.email,
        locale: response.settings.locale,
        preferredLanguage: response.settings.preferredLanguage,
      }
    }

    await refresh()
    await fetchMe({ force: true })
    saved.value = true
  } catch (caught: any) {
    if (caught?.data?.message) {
      error.value = caught.data.message
      return
    }

    error.value = text('설정을 저장하지 못했습니다.', 'Failed to save settings.')
  } finally {
    isSaving.value = false
  }
}

async function handleDeleteAccount() {
  if (!import.meta.client) return

  if (
    !window.confirm(
      text(
        '계정을 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.',
        'Delete this account? This action cannot be undone.',
      ),
    )
  ) {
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
        : text('계정을 삭제하지 못했습니다.', 'Failed to delete the account.')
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
        <h1 class="mb-2 text-3xl font-bold">{{ text('설정', 'Settings') }}</h1>
        <p class="text-muted-foreground">{{ text('계정과 개발 환경 설정을 관리합니다.', 'Manage your account and development preferences.') }}</p>
      </div>

      <form class="space-y-6" @submit.prevent="handleSave">
        <div v-if="saved" class="ui-alert border-green-500/20 bg-green-500/10 text-green-600">
          {{ text('설정이 저장되었습니다.', 'Settings saved.') }}
        </div>
        <div v-if="error" class="ui-alert ui-alert-destructive">
          {{ error }}
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Palette class="h-5 w-5" />
              {{ text('화면', 'Appearance') }}
            </div>
            <div class="ui-card-description">{{ text('사이트 색상 모드를 설정합니다.', 'Choose the site color mode.') }}</div>
          </div>
          <div class="ui-card-content">
            <div class="space-y-2">
              <label for="theme" class="text-sm font-medium">{{ text('테마', 'Theme') }}</label>
              <select
                id="theme"
                :value="themePreference"
                class="ui-select"
                @change="handleThemeChange"
              >
                <option v-for="item in themeOptions" :key="item.value" :value="item.value">
                  {{ item.label }}
                </option>
              </select>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Globe class="h-5 w-5" />
              {{ text('계정', 'Account') }}
            </div>
            <div class="ui-card-description">{{ text('기본 언어와 계정 정보를 관리합니다.', 'Manage your language and account information.') }}</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="space-y-2">
              <label for="email" class="text-sm font-medium">{{ text('이메일', 'Email') }}</label>
              <input
                id="email"
                v-model="form.email"
                type="email"
                autocomplete="email"
                class="ui-input"
              />
            </div>

            <div class="space-y-2">
              <label for="locale" class="text-sm font-medium">{{ text('표시 언어', 'Display language') }}</label>
              <select id="locale" v-model="form.locale" class="ui-select">
                <option v-for="item in localeOptions" :key="item.value" :value="item.value">{{ item.label }}</option>
              </select>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Code class="h-5 w-5" />
              {{ text('코딩 환경', 'Coding environment') }}
            </div>
            <div class="ui-card-description">{{ text('기본 제출 언어를 설정합니다.', 'Choose your default submission language.') }}</div>
          </div>
          <div class="ui-card-content">
            <div class="space-y-2">
              <label for="preferredLanguage" class="text-sm font-medium">{{ text('기본 언어', 'Default language') }}</label>
              <select id="preferredLanguage" v-model="form.preferredLanguage" class="ui-select">
                <option v-for="language in languages" :key="language.key" :value="language.key">
                  {{ language.label }}
                </option>
              </select>
            </div>
          </div>
        </div>

        <div class="ui-card">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2">
              <Bell class="h-5 w-5" />
              {{ text('알림', 'Notifications') }}
            </div>
            <div class="ui-card-description">{{ text('알림 수신 여부를 설정합니다.', 'Control which notifications you receive.') }}</div>
          </div>
          <div class="ui-card-content space-y-4">
            <div class="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div class="text-sm font-medium">{{ text('이메일 알림', 'Email notifications') }}</div>
                <p class="text-sm text-muted-foreground">{{ text('운영 공지와 주요 업데이트를 받습니다.', 'Receive service notices and major updates.') }}</p>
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
                <div class="text-sm font-medium">{{ text('채점 결과 알림', 'Submission result alerts') }}</div>
                <p class="text-sm text-muted-foreground">{{ text('제출 결과를 실시간 알림으로 받습니다.', 'Receive submission results as alerts.') }}</p>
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
            {{ isSaving ? text('저장 중...', 'Saving...') : text('설정 저장', 'Save settings') }}
          </button>
        </div>

        <div class="ui-card border-destructive/50">
          <div class="ui-card-header">
            <div class="ui-card-title flex items-center gap-2 text-destructive">
              <Trash2 class="h-5 w-5" />
              {{ text('위험 구역', 'Danger zone') }}
            </div>
            <div class="ui-card-description">
              {{ text('계정을 삭제하면 제출 기록과 개인 메모가 함께 삭제됩니다.', 'Deleting your account also removes your submissions and personal notes.') }}
            </div>
          </div>
          <div class="ui-card-content">
            <button
              type="button"
              class="ui-button ui-button-destructive ui-button-size-default"
              :disabled="isDeleting"
              @click="handleDeleteAccount"
            >
              {{ isDeleting ? text('삭제 중...', 'Deleting...') : text('계정 삭제', 'Delete account') }}
            </button>
          </div>
        </div>
      </form>
    </main>
  </div>
</template>

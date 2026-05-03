<script setup lang="ts">
definePageMeta({ titleText: { ko: '계정 연결', en: 'Account Connection' } })

type OAuthAuthorizeInfo = {
  client: {
    id: string
    name: string
    description: string | null
    trusted: boolean
  }
  scopes: string[]
  redirectUri: string
  state: string | null
}

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()

await fetchMe()

const currentFullPath = computed(() => route.fullPath)

if (!user.value) {
  await navigateTo(`/login?redirect=${encodeURIComponent(currentFullPath.value)}`)
}

const errorMessage = ref('')
const approving = ref(false)

const authorizationPayload = computed(() => ({
  responseType: String(route.query.response_type ?? route.query.responseType ?? ''),
  clientId: String(route.query.client_id ?? route.query.clientId ?? ''),
  redirectUri: String(route.query.redirect_uri ?? route.query.redirectUri ?? ''),
  scope: typeof route.query.scope === 'string' ? route.query.scope : undefined,
  state: typeof route.query.state === 'string' ? route.query.state : undefined,
  codeChallenge:
    typeof route.query.code_challenge === 'string'
      ? route.query.code_challenge
      : typeof route.query.codeChallenge === 'string'
        ? route.query.codeChallenge
        : undefined,
  codeChallengeMethod:
    typeof route.query.code_challenge_method === 'string'
      ? route.query.code_challenge_method
      : typeof route.query.codeChallengeMethod === 'string'
        ? route.query.codeChallengeMethod
        : undefined,
}))

const { data: authorizeInfo, error } = await useAsyncData(
  () => `oauth-authorize:${route.fullPath}`,
  () => {
    const params = new URLSearchParams()
    const payload = authorizationPayload.value
    params.set('responseType', payload.responseType)
    params.set('clientId', payload.clientId)
    params.set('redirectUri', payload.redirectUri)
    if (payload.scope) params.set('scope', payload.scope)
    if (payload.state) params.set('state', payload.state)
    if (payload.codeChallenge) params.set('codeChallenge', payload.codeChallenge)
    if (payload.codeChallengeMethod) {
      params.set('codeChallengeMethod', payload.codeChallengeMethod)
    }
    return useApi<OAuthAuthorizeInfo>(`/oauth/authorize/info?${params.toString()}`)
  },
)

watchEffect(() => {
  if (error.value) {
    errorMessage.value = text('잘못된 계정 연결 요청입니다.', 'Invalid account connection request.')
  }
})

const scopeLabels: Record<string, string> = {
  profile: text('기본 프로필 확인', 'Read your basic profile'),
  'solves:read': text('해결한 공개 문제 확인', 'Read solved public problems'),
  'submissions:read': text('공개 제출 기록 확인', 'Read public submission history'),
}

async function approve() {
  approving.value = true
  errorMessage.value = ''
  try {
    const response = await useApi<{ redirectUri: string }>('/oauth/authorize', {
      method: 'POST',
      body: authorizationPayload.value,
    })
    await navigateTo(response.redirectUri, { external: true })
  } catch {
    errorMessage.value = text('계정 연결을 승인하지 못했습니다.', 'Failed to approve account connection.')
  } finally {
    approving.value = false
  }
}

async function deny() {
  const redirectUri = authorizeInfo.value?.redirectUri
  if (!redirectUri) {
    await navigateTo('/')
    return
  }

  const url = new URL(redirectUri)
  url.searchParams.set('error', 'access_denied')
  if (authorizeInfo.value?.state) {
    url.searchParams.set('state', authorizeInfo.value.state)
  }
  await navigateTo(url.toString(), { external: true })
}
</script>

<template>
  <main class="mx-auto max-w-2xl px-4 py-10">
    <section class="ui-card p-6">
      <div class="mb-6">
        <p class="ui-section-eyebrow">OAuth 2.0</p>
        <h1 class="ui-page-title">
          {{ text('Leesu Online Judge 계정 연결', 'Connect Leesu Online Judge account') }}
        </h1>
        <p class="ui-muted mt-2">
          {{ text('외부 서비스가 계정 소유 여부를 확인하도록 승인합니다.', 'Allow an external service to verify your account ownership.') }}
        </p>
      </div>

      <div v-if="errorMessage" class="ui-alert ui-alert-destructive mb-4">
        {{ errorMessage }}
      </div>

      <div v-if="authorizeInfo" class="space-y-5">
        <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/70">
          <div class="text-sm text-slate-500 dark:text-slate-400">
            {{ text('요청 서비스', 'Requesting service') }}
          </div>
          <div class="mt-1 text-lg font-semibold text-slate-950 dark:text-slate-50">
            {{ authorizeInfo.client.name }}
          </div>
          <p v-if="authorizeInfo.client.description" class="ui-muted mt-2">
            {{ authorizeInfo.client.description }}
          </p>
        </div>

        <div>
          <div class="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
            {{ text('허용 범위', 'Permissions') }}
          </div>
          <ul class="space-y-2">
            <li
              v-for="scope in authorizeInfo.scopes"
              :key="scope"
              class="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-200"
            >
              {{ scopeLabels[scope] ?? scope }}
            </li>
          </ul>
        </div>

        <div class="rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
          {{ text('연결 계정', 'Connected account') }}:
          <strong>{{ user?.displayName }} (@{{ user?.handle }})</strong>
        </div>

        <div class="flex flex-col gap-2 sm:flex-row">
          <button class="ui-button ui-button-default ui-button-size-default flex-1" :disabled="approving" @click="approve">
            {{ approving ? text('승인 중', 'Approving') : text('승인', 'Approve') }}
          </button>
          <button class="ui-button ui-button-outline ui-button-size-default flex-1" :disabled="approving" @click="deny">
            {{ text('거부', 'Deny') }}
          </button>
        </div>
      </div>
    </section>
  </main>
</template>

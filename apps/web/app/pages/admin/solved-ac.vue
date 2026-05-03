<script setup lang="ts">
definePageMeta({ titleText: { ko: 'solved.ac 연동', en: 'solved.ac Integration' } })

type OAuthClient = {
  id: string
  name: string
  description: string | null
  redirectUris: string[]
  allowedScopes: string[]
  confidential: boolean
  trusted: boolean
  enabled: boolean
  createdAt: string
  updatedAt: string
}

type IntegrationEvent = {
  id: string
  eventType: string
  aggregateType: string
  aggregateId: string
  status: string
  attempts: number
  nextAttemptAt: string
  sentAt: string | null
  lastError: string | null
  createdAt: string
}

const { user, fetchMe } = useSession()
const { text } = useLocale()
const { formatDateTime } = useUi()

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

if (user.value?.role !== 'ADMIN') {
  await navigateTo('/')
}

const clientForm = reactive({
  id: 'solved-ac',
  name: 'solved.ac',
  description: 'solved.ac DSU account linking client',
  redirectUrisText: '',
  allowedScopes: ['profile', 'solves:read', 'submissions:read'],
  confidential: true,
  trusted: true,
  enabled: true,
})
const clientSecret = ref('')
const clientSaving = ref(false)
const clientError = ref('')
const eventStatus = ref('')
const eventPage = ref(1)
const pageSize = 20

const { data: clientsData, refresh: refreshClients } = await useAsyncData(
  'admin-solved-ac-clients',
  () => useApi<{ clients: OAuthClient[] }>('/admin/integrations/solved-ac/oauth/clients'),
)

const { data: eventsData, refresh: refreshEvents } = await useAsyncData(
  () => `admin-solved-ac-events:${eventStatus.value}:${eventPage.value}`,
  () => {
    const params = new URLSearchParams()
    params.set('page', String(eventPage.value))
    params.set('pageSize', String(pageSize))
    if (eventStatus.value) params.set('status', eventStatus.value)
    return useApi<{ events: IntegrationEvent[]; total: number }>(
      `/admin/integrations/solved-ac/events?${params.toString()}`,
    )
  },
  { watch: [eventStatus, eventPage] },
)

const clients = computed(() => clientsData.value?.clients ?? [])
const events = computed(() => eventsData.value?.events ?? [])
const eventTotal = computed(() => eventsData.value?.total ?? 0)

async function createClient() {
  clientSaving.value = true
  clientError.value = ''
  clientSecret.value = ''
  try {
    const response = await useApi<{ client: OAuthClient; clientSecret: string | null }>(
      '/admin/integrations/solved-ac/oauth/clients',
      {
        method: 'POST',
        body: {
          id: clientForm.id,
          name: clientForm.name,
          description: clientForm.description,
          redirectUris: clientForm.redirectUrisText
            .split('\n')
            .map((item) => item.trim())
            .filter(Boolean),
          allowedScopes: clientForm.allowedScopes,
          confidential: clientForm.confidential,
          trusted: clientForm.trusted,
          enabled: clientForm.enabled,
        },
      },
    )
    clientSecret.value = response.clientSecret ?? ''
    await refreshClients()
  } catch (error: any) {
    clientError.value =
      error?.data?.message ?? text('OAuth 클라이언트를 생성하지 못했습니다.', 'Failed to create OAuth client.')
  } finally {
    clientSaving.value = false
  }
}

async function toggleClient(client: OAuthClient) {
  await useApi(`/admin/integrations/solved-ac/oauth/clients/${encodeURIComponent(client.id)}`, {
    method: 'PATCH',
    body: { enabled: !client.enabled },
  })
  await refreshClients()
}

async function rotateSecret(client: OAuthClient) {
  clientSecret.value = ''
  const response = await useApi<{ clientSecret: string | null }>(
    `/admin/integrations/solved-ac/oauth/clients/${encodeURIComponent(client.id)}`,
    {
      method: 'PATCH',
      body: { rotateSecret: true },
    },
  )
  clientSecret.value = response.clientSecret ?? ''
  await refreshClients()
}

async function retryEvent(id: string) {
  await useApi(`/admin/integrations/solved-ac/events/${id}/retry`, { method: 'POST' })
  await refreshEvents()
}

async function dispatchEvents() {
  await useApi('/admin/integrations/solved-ac/events/dispatch', { method: 'POST' })
  await refreshEvents()
}
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-8">
    <AdminNav current="solved-ac" />

    <div class="mb-8">
      <p class="ui-section-eyebrow">Integration</p>
      <h1 class="ui-page-title">solved.ac</h1>
      <p class="ui-muted mt-2">
        {{ text('OAuth 클라이언트와 연동 이벤트를 관리합니다.', 'Manage OAuth clients and integration events.') }}
      </p>
    </div>

    <div class="grid gap-6 lg:grid-cols-[420px_1fr]">
      <section class="ui-card p-5">
        <h2 class="ui-card-title mb-4">{{ text('OAuth 클라이언트 생성', 'Create OAuth client') }}</h2>

        <div v-if="clientError" class="ui-alert ui-alert-destructive mb-4">
          {{ clientError }}
        </div>
        <div v-if="clientSecret" class="ui-alert mb-4 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300">
          <div class="font-semibold">{{ text('클라이언트 시크릿', 'Client secret') }}</div>
          <code class="break-all text-xs">{{ clientSecret }}</code>
        </div>

        <form class="space-y-4" @submit.prevent="createClient">
          <label class="block">
            <span class="mb-1 block text-sm font-medium">Client ID</span>
            <input v-model="clientForm.id" class="ui-input" />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium">{{ text('이름', 'Name') }}</span>
            <input v-model="clientForm.name" class="ui-input" />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium">{{ text('설명', 'Description') }}</span>
            <textarea v-model="clientForm.description" class="ui-textarea" rows="3" />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium">Redirect URIs</span>
            <textarea v-model="clientForm.redirectUrisText" class="ui-textarea" rows="4" />
          </label>
          <div class="grid gap-2 sm:grid-cols-3">
            <label class="flex items-center gap-2 text-sm">
              <input v-model="clientForm.confidential" type="checkbox" />
              Confidential
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="clientForm.trusted" type="checkbox" />
              Trusted
            </label>
            <label class="flex items-center gap-2 text-sm">
              <input v-model="clientForm.enabled" type="checkbox" />
              Enabled
            </label>
          </div>
          <button class="ui-button ui-button-default ui-button-size-default w-full" :disabled="clientSaving">
            {{ clientSaving ? text('저장 중', 'Saving') : text('생성', 'Create') }}
          </button>
        </form>
      </section>

      <section class="ui-card overflow-hidden">
        <div class="border-b border-slate-200 p-5 dark:border-slate-800">
          <h2 class="ui-card-title">{{ text('등록된 클라이언트', 'Registered clients') }}</h2>
        </div>
        <div class="divide-y divide-slate-200 dark:divide-slate-800">
          <div v-for="client in clients" :key="client.id" class="p-5">
            <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div class="font-semibold text-slate-950 dark:text-slate-50">
                  {{ client.name }} <span class="text-sm text-slate-500">({{ client.id }})</span>
                </div>
                <div class="ui-muted mt-1 text-sm">
                  {{ client.redirectUris.join(', ') }}
                </div>
                <div class="mt-2 flex flex-wrap gap-2 text-xs">
                  <span class="ui-badge">{{ client.enabled ? 'enabled' : 'disabled' }}</span>
                  <span class="ui-badge">{{ client.confidential ? 'confidential' : 'public' }}</span>
                  <span class="ui-badge">{{ client.allowedScopes.join(' ') }}</span>
                </div>
              </div>
              <div class="flex gap-2">
                <button class="ui-button ui-button-outline ui-button-size-sm" @click="toggleClient(client)">
                  {{ client.enabled ? text('비활성화', 'Disable') : text('활성화', 'Enable') }}
                </button>
                <button class="ui-button ui-button-outline ui-button-size-sm" @click="rotateSecret(client)">
                  {{ text('시크릿 재발급', 'Rotate secret') }}
                </button>
              </div>
            </div>
          </div>
          <div v-if="clients.length === 0" class="p-5 ui-muted">
            {{ text('등록된 클라이언트가 없습니다.', 'No clients registered.') }}
          </div>
        </div>
      </section>
    </div>

    <section class="ui-card mt-6 overflow-hidden">
      <div class="flex flex-col gap-3 border-b border-slate-200 p-5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <h2 class="ui-card-title">{{ text('이벤트 Outbox', 'Event outbox') }}</h2>
        <div class="flex gap-2">
          <select v-model="eventStatus" class="ui-select">
            <option value="">{{ text('전체', 'All') }}</option>
            <option value="PENDING">PENDING</option>
            <option value="FAILED">FAILED</option>
            <option value="SENT">SENT</option>
          </select>
          <button class="ui-button ui-button-outline ui-button-size-default" @click="dispatchEvents">
            {{ text('전송 실행', 'Dispatch') }}
          </button>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="min-w-full text-sm">
          <thead class="bg-slate-50 text-left text-slate-500 dark:bg-slate-900 dark:text-slate-400">
            <tr>
              <th class="px-4 py-3">Type</th>
              <th class="px-4 py-3">Target</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3">Attempts</th>
              <th class="px-4 py-3">Created</th>
              <th class="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200 dark:divide-slate-800">
            <tr v-for="event in events" :key="event.id">
              <td class="px-4 py-3 font-medium">{{ event.eventType }}</td>
              <td class="px-4 py-3">{{ event.aggregateType }}:{{ event.aggregateId }}</td>
              <td class="px-4 py-3">{{ event.status }}</td>
              <td class="px-4 py-3">{{ event.attempts }}</td>
              <td class="px-4 py-3">{{ formatDateTime(event.createdAt) }}</td>
              <td class="px-4 py-3 text-right">
                <button v-if="event.status === 'FAILED'" class="ui-button ui-button-outline ui-button-size-sm" @click="retryEvent(event.id)">
                  {{ text('재시도', 'Retry') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="border-t border-slate-200 p-4 text-sm text-slate-500 dark:border-slate-800">
        {{ text('총', 'Total') }} {{ eventTotal }}
      </div>
    </section>
  </main>
</template>

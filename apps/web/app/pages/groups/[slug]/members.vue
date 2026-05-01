<script setup lang="ts">
definePageMeta({ titleText: { ko: '그룹 멤버', en: 'Group Members' } })

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { text } = useLocale()
const { user } = useSession()

const { data: groupData } = await useAsyncData(
  () => `group-member-header-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data, refresh } = await useAsyncData(
  () => `group-members-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}/members`),
  { watch: [slug] },
)
const { data: requestData, refresh: refreshRequests } = await useAsyncData(
  () => `group-join-requests-${slug.value}`,
  async () => {
    if (!groupData.value?.group?.canManage) return { requests: [] }
    return useApi<any>(`/groups/${slug.value}/join-requests`)
  },
  { watch: [slug, () => groupData.value?.group?.canManage] },
)

const group = computed(() => groupData.value?.group)
const members = computed(() => data.value?.members ?? [])
const requests = computed(() => requestData.value?.requests ?? [])
const canManageMember = (member: any) => group.value?.canManage && member.user.id !== user.value?.id
const inviting = ref(false)
const inviteResult = ref<any>(null)
const inviteForm = reactive({
  userHandle: '',
  email: '',
  role: 'MEMBER',
  expiresAt: '',
})

const inviteAcceptUrl = computed(() => {
  const token = inviteResult.value?.token
  if (!token) return ''
  const origin = import.meta.client ? window.location.origin : ''
  return `${origin}/groups/invites/${token}`
})

async function setRole(userId: string, role: string) {
  await useApi(`/groups/${slug.value}/members/${userId}`, {
    method: 'PATCH',
    body: { role },
  })
  await refresh()
}

async function removeMember(userId: string) {
  await useApi(`/groups/${slug.value}/members/${userId}`, { method: 'DELETE' })
  await refresh()
}

async function reviewRequest(id: string, action: 'approve' | 'reject') {
  await useApi(`/groups/${slug.value}/join-requests/${id}/${action}`, { method: 'POST' })
  await refresh()
  await refreshRequests()
}

async function createInvite() {
  if (!inviteForm.userHandle.trim() && !inviteForm.email.trim()) return
  inviting.value = true
  inviteResult.value = null
  try {
    const response = await useApi<any>(`/groups/${slug.value}/invites`, {
      method: 'POST',
      body: {
        userHandle: inviteForm.userHandle.trim() || undefined,
        email: inviteForm.email.trim() || undefined,
        role: inviteForm.role,
        expiresAt: inviteForm.expiresAt || undefined,
      },
    })
    inviteResult.value = response.invite
    inviteForm.userHandle = ''
    inviteForm.email = ''
    inviteForm.role = 'MEMBER'
    inviteForm.expiresAt = ''
  } finally {
    inviting.value = false
  }
}

async function copyInviteLink() {
  if (!inviteAcceptUrl.value || !navigator?.clipboard) return
  await navigator.clipboard.writeText(inviteAcceptUrl.value)
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="group" class="page-container">
      <NuxtLink :to="`/groups/${slug}`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('그룹으로 돌아가기', 'Back to group') }}
      </NuxtLink>

      <h1 class="mb-6 text-2xl font-bold">{{ text('멤버', 'Members') }}</h1>

      <section v-if="group.canManage" class="ui-card mb-6">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('멤버 초대', 'Invite member') }}</div>
        </div>
        <form class="ui-card-content space-y-4" @submit.prevent="createInvite">
          <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_140px_190px_auto]">
            <input v-model="inviteForm.userHandle" class="ui-input" :placeholder="text('사용자 핸들', 'User handle')" />
            <input v-model="inviteForm.email" class="ui-input" type="email" placeholder="email@example.com" />
            <select v-model="inviteForm.role" class="ui-select">
              <option value="MEMBER">MEMBER</option>
              <option value="MANAGER">MANAGER</option>
              <option v-if="group.viewerRole === 'OWNER'" value="OWNER">OWNER</option>
            </select>
            <input v-model="inviteForm.expiresAt" class="ui-input" type="datetime-local" />
            <button
              class="ui-button ui-button-default ui-button-size-default"
              :disabled="inviting || (!inviteForm.userHandle.trim() && !inviteForm.email.trim())"
            >
              {{ inviting ? text('초대 중...', 'Inviting...') : text('초대', 'Invite') }}
            </button>
          </div>
          <div v-if="inviteResult" class="flex flex-col gap-2 border border-border p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div class="min-w-0">
              <div class="font-medium">{{ text('초대가 생성되었습니다.', 'Invite created.') }}</div>
              <div class="truncate text-muted-foreground">{{ inviteAcceptUrl }}</div>
            </div>
            <button type="button" class="ui-button ui-button-outline ui-button-size-sm shrink-0" @click="copyInviteLink">
              {{ text('링크 복사', 'Copy link') }}
            </button>
          </div>
        </form>
      </section>

      <section v-if="group.canManage && requests.length > 0" class="ui-card mb-6">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('가입 요청', 'Join requests') }}</div>
        </div>
        <div class="ui-card-content space-y-3">
          <div
            v-for="request in requests"
            :key="request.id"
            class="flex flex-col gap-3 border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <div class="font-medium">{{ request.user.displayName }} (@{{ request.user.handle }})</div>
              <div class="text-sm text-muted-foreground">{{ request.message || '-' }}</div>
            </div>
            <div class="flex gap-2">
              <button class="ui-button ui-button-default ui-button-size-sm" @click="reviewRequest(request.id, 'approve')">
                {{ text('승인', 'Approve') }}
              </button>
              <button class="ui-button ui-button-outline ui-button-size-sm" @click="reviewRequest(request.id, 'reject')">
                {{ text('거절', 'Reject') }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="ui-card">
        <div class="ui-card-content p-0">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="border-b">
                  <th class="p-3 text-left">{{ text('사용자', 'User') }}</th>
                  <th class="p-3 text-left">{{ text('역할', 'Role') }}</th>
                  <th v-if="group.canManage" class="p-3 text-right">{{ text('관리', 'Actions') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="member in members" :key="member.user.id" class="border-b">
                  <td class="p-3">
                    <NuxtLink :to="`/profile/${member.user.handle}`" class="font-medium hover:underline">
                      {{ member.user.displayName }} (@{{ member.user.handle }})
                    </NuxtLink>
                  </td>
                  <td class="p-3">
                    <select
                      v-if="canManageMember(member)"
                      :value="member.role"
                      class="ui-select max-w-36"
                      @change="setRole(member.user.id, ($event.target as HTMLSelectElement).value)"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="MANAGER">MANAGER</option>
                      <option value="MEMBER">MEMBER</option>
                    </select>
                    <span v-else>{{ member.role }}</span>
                  </td>
                  <td v-if="group.canManage" class="p-3 text-right">
                    <button
                      v-if="canManageMember(member)"
                      class="ui-button ui-button-outline ui-button-size-sm"
                      @click="removeMember(member.user.id)"
                    >
                      {{ text('제거', 'Remove') }}
                    </button>
                    <span v-else class="text-xs text-muted-foreground">{{ text('본인', 'Self') }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

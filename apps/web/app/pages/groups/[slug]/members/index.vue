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
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="group" class="page-container">
      <NuxtLink :to="`/groups/${slug}`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('그룹으로 돌아가기', 'Back to group') }}
      </NuxtLink>

      <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 class="text-2xl font-bold">{{ text('멤버', 'Members') }}</h1>
        <NuxtLink v-if="group.canManage" :to="`/groups/${slug}/members/invite`" class="ui-button ui-button-default ui-button-size-default">
          {{ text('멤버 초대', 'Invite members') }}
        </NuxtLink>
      </div>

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

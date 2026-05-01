<script setup lang="ts">
definePageMeta({ titleText: { ko: '그룹 초대함', en: 'Group Invites' } })

const { user, fetchMe } = useSession()
const { text } = useLocale()

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

const { data, pending, refresh } = await useAsyncData(
  'my-group-invites',
  () => useApi<any>('/groups/me/invites'),
)

const invites = computed(() => data.value?.invites ?? [])
const savingInviteId = ref('')

function formatDate(value?: string | null) {
  if (!value) return text('만료 없음', 'No expiry')
  return new Date(value).toLocaleString()
}

async function acceptInvite(invite: any) {
  savingInviteId.value = invite.id
  try {
    const response = await useApi<any>(`/groups/me/invites/${invite.id}/accept`, { method: 'POST' })
    await navigateTo(`/groups/${response.group.slug}`)
  } finally {
    savingInviteId.value = ''
  }
}

async function rejectInvite(invite: any) {
  savingInviteId.value = invite.id
  try {
    await useApi(`/groups/me/invites/${invite.id}/reject`, { method: 'POST' })
    await refresh()
  } finally {
    savingInviteId.value = ''
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <NuxtLink to="/groups" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('그룹 목록으로 돌아가기', 'Back to groups') }}
      </NuxtLink>

      <div class="page-header-responsive">
        <div>
          <h1 class="mb-2 text-3xl font-bold">{{ text('그룹 초대함', 'Group invites') }}</h1>
          <p class="text-muted-foreground">
            {{ text('내 계정 또는 이메일로 온 그룹 초대를 확인하고 수락할 수 있습니다.', 'Review group invites sent to your account or email.') }}
          </p>
        </div>
        <button class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto" type="button" @click="refresh()">
          {{ text('새로고침', 'Refresh') }}
        </button>
      </div>

      <div v-if="pending && !data" class="ui-empty">{{ text('초대를 불러오는 중입니다.', 'Loading invites...') }}</div>
      <div v-else-if="invites.length === 0" class="ui-empty">{{ text('대기 중인 초대가 없습니다.', 'No pending invites.') }}</div>
      <div v-else class="grid gap-4 md:grid-cols-2">
        <article v-for="invite in invites" :key="invite.id" class="ui-card">
          <div class="ui-card-header">
            <div class="flex flex-wrap items-center gap-2">
              <div class="ui-card-title">{{ invite.group.name }}</div>
              <span class="ui-badge ui-badge-outline">{{ invite.role }}</span>
            </div>
            <div class="ui-card-description">/groups/{{ invite.group.slug }}</div>
          </div>
          <div class="ui-card-content space-y-3">
            <p class="line-clamp-3 text-sm text-muted-foreground">
              {{ invite.group.description || text('설명이 없습니다.', 'No description.') }}
            </p>
            <dl class="grid gap-2 text-sm">
              <div class="flex justify-between gap-3">
                <dt class="text-muted-foreground">{{ text('초대한 사람', 'Invited by') }}</dt>
                <dd>{{ invite.createdBy.displayName }} (@{{ invite.createdBy.handle }})</dd>
              </div>
              <div class="flex justify-between gap-3">
                <dt class="text-muted-foreground">{{ text('만료', 'Expires') }}</dt>
                <dd>{{ formatDate(invite.expiresAt) }}</dd>
              </div>
            </dl>
          </div>
          <div class="ui-card-footer flex flex-col gap-2 sm:flex-row">
            <button
              class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              :disabled="savingInviteId === invite.id"
              @click="acceptInvite(invite)"
            >
              {{ savingInviteId === invite.id ? text('처리 중...', 'Saving...') : text('수락', 'Accept') }}
            </button>
            <button
              class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
              :disabled="savingInviteId === invite.id"
              @click="rejectInvite(invite)"
            >
              {{ text('거절', 'Reject') }}
            </button>
          </div>
        </article>
      </div>
    </main>
  </div>
</template>

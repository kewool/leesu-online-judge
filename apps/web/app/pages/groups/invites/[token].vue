<script setup lang="ts">
definePageMeta({ titleText: { ko: '그룹 초대 수락', en: 'Accept Group Invite' } })

const route = useRoute()
const token = computed(() => String(route.params.token))
const { user, fetchMe } = useSession()
const { text } = useLocale()

const accepting = ref(false)
const errorMessage = ref('')

await fetchMe()

if (!user.value) {
  await navigateToLoginRedirect()
}

async function acceptInvite() {
  if (!token.value || accepting.value) return
  accepting.value = true
  errorMessage.value = ''
  try {
    const response = await useApi<any>(`/groups/invites/${token.value}/accept`, { method: 'POST' })
    await navigateTo(`/groups/${response.group.slug}`)
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? error?.message ?? text('초대를 수락하지 못했습니다.', 'Failed to accept invite.')
  } finally {
    accepting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="mx-auto max-w-xl px-4 py-10">
      <NuxtLink to="/groups/invites" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('초대함으로 돌아가기', 'Back to invites') }}
      </NuxtLink>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('그룹 초대 수락', 'Accept group invite') }}</div>
        </div>
        <div class="ui-card-content space-y-4">
          <p class="text-sm text-muted-foreground">
            {{ text('초대를 수락하면 해당 그룹의 멤버가 됩니다.', 'Accepting this invite adds you to the group.') }}
          </p>
          <p v-if="errorMessage" class="text-sm text-destructive">{{ errorMessage }}</p>
        </div>
        <div class="ui-card-footer flex gap-2">
          <button class="ui-button ui-button-default ui-button-size-default" :disabled="accepting" @click="acceptInvite">
            {{ accepting ? text('수락 중...', 'Accepting...') : text('초대 수락', 'Accept invite') }}
          </button>
          <NuxtLink to="/groups" class="ui-button ui-button-outline ui-button-size-default">
            {{ text('취소', 'Cancel') }}
          </NuxtLink>
        </div>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ titleText: { ko: '멤버 초대', en: 'Invite Members' } })

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { text } = useLocale()

const { data: groupData } = await useAsyncData(
  () => `group-invite-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)

const group = computed(() => groupData.value?.group)
const targetInput = ref('')
const targets = ref<string[]>([])
const inviting = ref(false)
const errorMessage = ref('')
const results = ref<any[]>([])

const createdResults = computed(() => results.value.filter((result) => result.ok))
const failedResults = computed(() => results.value.filter((result) => !result.ok))
const canSubmit = computed(() => targets.value.length > 0 || targetInput.value.trim().length > 0)

function targetKey(value: string) {
  return value.trim().toLowerCase()
}

function addTarget() {
  const value = targetInput.value.trim()
  if (!value) return
  const key = targetKey(value)
  if (!targets.value.some((target) => targetKey(target) === key)) {
    targets.value.push(value)
  }
  targetInput.value = ''
  errorMessage.value = ''
}

function removeTarget(index: number) {
  targets.value.splice(index, 1)
}

function inviteUrl(invite: any) {
  if (invite?.inviteUrl) return invite.inviteUrl
  if (!invite?.token || !import.meta.client) return ''
  return `${window.location.origin}/groups/invites/${invite.token}`
}

async function createInvites() {
  if (targetInput.value.trim()) addTarget()
  if (targets.value.length === 0 || inviting.value) return
  inviting.value = true
  errorMessage.value = ''
  results.value = []
  try {
    const response = await useApi<any>(`/groups/${slug.value}/invites/batch`, {
      method: 'POST',
      body: { targets: targets.value },
    })
    results.value = response.results ?? []
    if (failedResults.value.length === 0) {
      targets.value = []
    }
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? error?.message ?? text('초대를 생성하지 못했습니다.', 'Failed to create invites.')
  } finally {
    inviting.value = false
  }
}

async function copyInviteLink(invite: any) {
  const url = inviteUrl(invite)
  if (!url || !navigator?.clipboard) return
  await navigator.clipboard.writeText(url)
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="group" class="page-container">
      <NuxtLink :to="`/groups/${slug}/members`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('멤버로 돌아가기', 'Back to members') }}
      </NuxtLink>

      <div class="mb-6 flex flex-col gap-2">
        <h1 class="text-2xl font-bold">{{ text('멤버 초대', 'Invite members') }}</h1>
        <p class="text-sm text-muted-foreground">{{ group.name }}</p>
      </div>

      <section class="ui-card">
        <form class="ui-card-content space-y-4" @submit.prevent="createInvites">
          <div class="space-y-2">
            <label for="invite-target" class="block text-sm font-medium">{{ text('핸들 또는 이메일', 'Handle or email') }}</label>
            <div class="flex flex-col gap-2 sm:flex-row">
              <input
                id="invite-target"
                v-model="targetInput"
                class="ui-input flex-1"
                @keydown.enter.prevent="addTarget"
              />
              <button type="button" class="ui-button ui-button-outline ui-button-size-default" @click="addTarget">
                {{ text('추가', 'Add') }}
              </button>
            </div>
          </div>

          <div v-if="targets.length > 0" class="overflow-hidden rounded-xl border border-border">
            <div
              v-for="(target, index) in targets"
              :key="target"
              class="flex items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-b-0"
            >
              <span class="min-w-0 truncate text-sm font-medium">{{ target }}</span>
              <button type="button" class="text-sm text-muted-foreground hover:text-destructive" @click="removeTarget(index)">
                {{ text('삭제', 'Remove') }}
              </button>
            </div>
          </div>
          <div v-else class="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            {{ text('추가된 초대 대상이 없습니다.', 'No invite targets added.') }}
          </div>

          <div class="flex justify-end">
            <button class="ui-button ui-button-default ui-button-size-default" :disabled="inviting || !canSubmit">
              {{ inviting ? text('초대 중...', 'Inviting...') : text('초대 보내기', 'Send invites') }}
            </button>
          </div>

          <p v-if="errorMessage" class="text-sm text-destructive">{{ errorMessage }}</p>
        </form>
      </section>

      <section v-if="results.length > 0" class="ui-card mt-6">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('초대 결과', 'Invite results') }}</div>
          <div class="ui-card-description">
            {{ text('성공', 'Created') }} {{ createdResults.length }} · {{ text('실패', 'Failed') }} {{ failedResults.length }}
          </div>
        </div>
        <div class="ui-card-content p-0">
          <div class="divide-y divide-border">
            <div v-for="result in results" :key="result.target" class="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div class="min-w-0">
                <div class="font-medium">{{ result.target }}</div>
                <div v-if="result.ok" class="truncate text-sm text-muted-foreground">
                  {{ result.invite?.mailDelivered ? text('메일 발송됨', 'Email sent') : text('초대 링크 생성됨', 'Invite link created') }}
                  <span v-if="inviteUrl(result.invite)"> · {{ inviteUrl(result.invite) }}</span>
                </div>
                <div v-else class="text-sm text-destructive">{{ result.error }}</div>
              </div>
              <button
                v-if="result.ok"
                type="button"
                class="ui-button ui-button-outline ui-button-size-sm shrink-0"
                @click="copyInviteLink(result.invite)"
              >
                {{ text('링크 복사', 'Copy link') }}
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

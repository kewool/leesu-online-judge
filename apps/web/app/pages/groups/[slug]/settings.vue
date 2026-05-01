<script setup lang="ts">
definePageMeta({ titleText: { ko: '그룹 설정', en: 'Group Settings' } })

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { text } = useLocale()

const { data, refresh } = await useAsyncData(
  () => `group-settings-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)

const group = computed(() => data.value?.group)
const form = reactive({
  name: '',
  description: '',
  visibility: 'PUBLIC',
  joinPolicy: 'OPEN',
})
const saving = ref(false)
const deleting = ref(false)

watch(
  group,
  (value) => {
    if (!value) return
    form.name = value.name
    form.description = value.description ?? ''
    form.visibility = value.visibility
    form.joinPolicy = value.joinPolicy
  },
  { immediate: true },
)

async function save() {
  saving.value = true
  try {
    await useApi(`/groups/${slug.value}`, {
      method: 'PATCH',
      body: { ...form },
    })
    await refresh()
  } finally {
    saving.value = false
  }
}

async function deleteGroup() {
  if (!group.value || deleting.value) return
  const typed = prompt(text(`삭제하려면 그룹 이름 "${group.value.name}"을 입력하세요.`, `Type "${group.value.name}" to delete this group.`))
  if (typed !== group.value.name) return
  deleting.value = true
  try {
    await useApi(`/groups/${slug.value}`, { method: 'DELETE' })
    await navigateTo('/groups')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="group" class="mx-auto max-w-3xl px-4 py-8">
      <NuxtLink :to="`/groups/${slug}`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('그룹으로 돌아가기', 'Back to group') }}
      </NuxtLink>

      <h1 class="mb-6 text-2xl font-bold">{{ text('그룹 설정', 'Group settings') }}</h1>

      <form class="ui-card" @submit.prevent="save">
        <div class="ui-card-content space-y-5 pt-6">
          <div class="space-y-2">
            <label class="text-sm font-medium">{{ text('이름', 'Name') }}</label>
            <input v-model="form.name" class="ui-input" required />
          </div>
          <div class="space-y-2">
            <label class="text-sm font-medium">{{ text('설명', 'Description') }}</label>
            <textarea v-model="form.description" class="ui-textarea min-h-[120px]" />
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2">
              <label class="text-sm font-medium">{{ text('공개 범위', 'Visibility') }}</label>
              <select v-model="form.visibility" class="ui-select">
                <option value="PUBLIC">{{ text('공개', 'Public') }}</option>
                <option value="PRIVATE">{{ text('비공개', 'Private') }}</option>
              </select>
            </div>
            <div class="space-y-2">
              <label class="text-sm font-medium">{{ text('가입 방식', 'Join policy') }}</label>
              <select v-model="form.joinPolicy" class="ui-select">
                <option value="OPEN">{{ text('바로 가입', 'Open') }}</option>
                <option value="APPROVAL">{{ text('승인 필요', 'Approval') }}</option>
                <option value="INVITE_ONLY">{{ text('초대 전용', 'Invite only') }}</option>
                <option value="CLOSED">{{ text('가입 닫힘', 'Closed') }}</option>
              </select>
            </div>
          </div>
        </div>
        <div class="ui-card-footer">
          <button class="ui-button ui-button-default ui-button-size-default" :disabled="saving">
            {{ saving ? text('저장 중...', 'Saving...') : text('저장', 'Save') }}
          </button>
        </div>
      </form>

      <section class="ui-card mt-6 border-destructive/40">
        <div class="ui-card-header">
          <div class="ui-card-title text-destructive">{{ text('그룹 삭제', 'Delete group') }}</div>
        </div>
        <div class="ui-card-footer">
          <button class="ui-button ui-button-destructive ui-button-size-default" :disabled="deleting" @click="deleteGroup">
            {{ deleting ? text('삭제 중...', 'Deleting...') : text('그룹 삭제', 'Delete group') }}
          </button>
        </div>
      </section>
    </main>
  </div>
</template>

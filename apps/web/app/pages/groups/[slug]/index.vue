<script setup lang="ts">
import { BookOpen, CalendarCheck, ClipboardList, MessageSquare, Settings, Users } from 'lucide-vue-next'

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { user } = useSession()
const { text } = useLocale()

const { data, refresh } = await useAsyncData(
  () => `group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data: problemSetsData } = await useAsyncData(
  () => `group-${slug.value}-problem-sets-preview`,
  () => useApi<any>(`/groups/${slug.value}/problem-sets`),
  { watch: [slug] },
)
const { data: practicesData } = await useAsyncData(
  () => `group-${slug.value}-practices-preview`,
  () => useApi<any>(`/groups/${slug.value}/practices`),
  { watch: [slug] },
)
const { data: assignmentsData } = await useAsyncData(
  () => `group-${slug.value}-assignments-preview`,
  () => useApi<any>(`/groups/${slug.value}/assignments`),
  { watch: [slug] },
)

const group = computed(() => data.value?.group)
const problemSets = computed(() => problemSetsData.value?.items?.slice(0, 4) ?? [])
const practices = computed(() => practicesData.value?.items?.slice(0, 4) ?? [])
const assignments = computed(() => assignmentsData.value?.items?.slice(0, 4) ?? [])
const isMember = computed(() => !!group.value?.viewerRole)
const hasPendingJoinRequest = computed(() => !!group.value?.pendingJoinRequest)
const canManage = computed(() => !!group.value?.canManage)
const joinSaving = ref(false)

useHead(() => ({ title: group.value ? `${group.value.name} | Leesu Online Judge` : 'Group' }))

async function joinGroup() {
  if (!user.value) {
    await navigateToLoginRedirect()
    return
  }
  if (hasPendingJoinRequest.value) {
    return
  }
  joinSaving.value = true
  try {
    await useApi(`/groups/${slug.value}/join`, { method: 'POST', body: {} })
    await refresh()
  } finally {
    joinSaving.value = false
  }
}

async function leaveGroup() {
  if (!group.value || joinSaving.value) return
  if (!confirm(text('그룹에서 나가시겠습니까?', 'Leave this group?'))) return
  joinSaving.value = true
  try {
    await useApi(`/groups/${slug.value}/leave`, { method: 'POST' })
    await refresh()
  } finally {
    joinSaving.value = false
  }
}

function joinPolicyLabel(value: string) {
  if (value === 'APPROVAL') return text('승인 가입', 'Approval')
  if (value === 'INVITE_ONLY') return text('초대 전용', 'Invite only')
  if (value === 'CLOSED') return text('가입 닫힘', 'Closed')
  return text('바로 가입', 'Open')
}

function joinButtonLabel() {
  if (hasPendingJoinRequest.value) return text('승인 대기중', 'Pending approval')
  if (joinSaving.value) return text('처리 중...', 'Saving...')
  return text('가입', 'Join')
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="group" class="page-container">
      <NuxtLink to="/groups" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('그룹 목록으로 돌아가기', 'Back to groups') }}
      </NuxtLink>

      <section class="mb-8 border border-border p-6">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <h1 class="text-3xl font-bold">{{ group.name }}</h1>
              <span class="ui-badge ui-badge-secondary">{{ group.visibility }}</span>
              <span class="ui-badge ui-badge-outline">{{ joinPolicyLabel(group.joinPolicy) }}</span>
              <span v-if="hasPendingJoinRequest" class="ui-badge ui-badge-outline">{{ text('승인 대기중', 'Pending approval') }}</span>
            </div>
            <p class="mb-4 font-mono text-sm text-muted-foreground">/groups/{{ group.slug }}</p>
            <p class="max-w-3xl whitespace-pre-wrap text-muted-foreground">{{ group.description || text('설명이 없습니다.', 'No description.') }}</p>
          </div>

          <div class="flex flex-wrap gap-2">
            <button
              v-if="!isMember"
              class="ui-button ui-button-default ui-button-size-default"
              :disabled="joinSaving || hasPendingJoinRequest"
              @click="joinGroup"
            >
              {{ joinButtonLabel() }}
            </button>
            <button v-else-if="!canManage" class="ui-button ui-button-outline ui-button-size-default" :disabled="joinSaving" @click="leaveGroup">
              {{ text('나가기', 'Leave') }}
            </button>
            <NuxtLink v-if="canManage" :to="`/groups/${group.slug}/settings`" class="ui-button ui-button-outline ui-button-size-default">
              <Settings class="h-4 w-4" />
              {{ text('설정', 'Settings') }}
            </NuxtLink>
          </div>
        </div>

        <div class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div class="border border-border p-3">
            <div class="text-sm text-muted-foreground">{{ text('멤버', 'Members') }}</div>
            <div class="text-2xl font-bold">{{ group.memberCount }}</div>
          </div>
          <div class="border border-border p-3">
            <div class="text-sm text-muted-foreground">{{ text('문제집', 'Problem sets') }}</div>
            <div class="text-2xl font-bold">{{ group.problemSetCount }}</div>
          </div>
          <div class="border border-border p-3">
            <div class="text-sm text-muted-foreground">{{ text('연습', 'Practices') }}</div>
            <div class="text-2xl font-bold">{{ group.practiceCount }}</div>
          </div>
          <div class="border border-border p-3">
            <div class="text-sm text-muted-foreground">{{ text('과제', 'Assignments') }}</div>
            <div class="text-2xl font-bold">{{ group.assignmentCount ?? 0 }}</div>
          </div>
          <div class="border border-border p-3">
            <div class="text-sm text-muted-foreground">{{ text('내 역할', 'My role') }}</div>
            <div class="text-2xl font-bold">{{ group.viewerRole || (hasPendingJoinRequest ? text('대기중', 'Pending') : '-') }}</div>
          </div>
        </div>
      </section>

      <div class="mb-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <NuxtLink :to="`/groups/${group.slug}/members`" class="ui-card block p-4 hover:border-foreground/20">
          <Users class="mb-3 h-5 w-5" />
          <div class="font-semibold">{{ text('멤버', 'Members') }}</div>
        </NuxtLink>
        <NuxtLink :to="`/groups/${group.slug}/problem-sets`" class="ui-card block p-4 hover:border-foreground/20">
          <BookOpen class="mb-3 h-5 w-5" />
          <div class="font-semibold">{{ text('그룹 문제집', 'Problem sets') }}</div>
        </NuxtLink>
        <NuxtLink :to="`/groups/${group.slug}/practices`" class="ui-card block p-4 hover:border-foreground/20">
          <ClipboardList class="mb-3 h-5 w-5" />
          <div class="font-semibold">{{ text('그룹 연습', 'Practices') }}</div>
        </NuxtLink>
        <NuxtLink :to="`/groups/${group.slug}/assignments`" class="ui-card block p-4 hover:border-foreground/20">
          <CalendarCheck class="mb-3 h-5 w-5" />
          <div class="font-semibold">{{ text('그룹 과제', 'Assignments') }}</div>
        </NuxtLink>
        <NuxtLink :to="`/groups/${group.slug}/boards`" class="ui-card block p-4 hover:border-foreground/20">
          <MessageSquare class="mb-3 h-5 w-5" />
          <div class="font-semibold">{{ text('게시판', 'Boards') }}</div>
        </NuxtLink>
      </div>

      <div class="grid gap-6 lg:grid-cols-3">
        <section class="ui-card">
          <div class="ui-card-header">
            <div class="flex items-center justify-between">
              <div class="ui-card-title">{{ text('최근 문제집', 'Recent problem sets') }}</div>
              <NuxtLink :to="`/groups/${group.slug}/problem-sets`" class="text-sm text-muted-foreground hover:text-foreground">{{ text('전체 보기', 'View all') }}</NuxtLink>
            </div>
          </div>
          <div class="ui-card-content space-y-3">
            <NuxtLink v-for="set in problemSets" :key="set.id" :to="`/groups/${group.slug}/problem-sets/${set.number}`" class="block border border-border p-3 hover:border-foreground/20">
              <div class="font-medium">{{ set.title }}</div>
              <div class="text-sm text-muted-foreground">{{ set._count?.items ?? 0 }} problems</div>
            </NuxtLink>
            <div v-if="problemSets.length === 0" class="text-sm text-muted-foreground">{{ text('아직 문제집이 없습니다.', 'No problem sets yet.') }}</div>
          </div>
        </section>

        <section class="ui-card">
          <div class="ui-card-header">
            <div class="flex items-center justify-between">
              <div class="ui-card-title">{{ text('최근 연습', 'Recent practices') }}</div>
              <NuxtLink :to="`/groups/${group.slug}/practices`" class="text-sm text-muted-foreground hover:text-foreground">{{ text('전체 보기', 'View all') }}</NuxtLink>
            </div>
          </div>
          <div class="ui-card-content space-y-3">
            <NuxtLink v-for="practice in practices" :key="practice.id" :to="`/groups/${group.slug}/practices/${practice.number}`" class="block border border-border p-3 hover:border-foreground/20">
              <div class="font-medium">{{ practice.title }}</div>
              <div class="text-sm text-muted-foreground">{{ practice._count?.items ?? 0 }} problems</div>
            </NuxtLink>
            <div v-if="practices.length === 0" class="text-sm text-muted-foreground">{{ text('아직 연습이 없습니다.', 'No practices yet.') }}</div>
          </div>
        </section>

        <section class="ui-card">
          <div class="ui-card-header">
            <div class="flex items-center justify-between">
              <div class="ui-card-title">{{ text('최근 과제', 'Recent assignments') }}</div>
              <NuxtLink :to="`/groups/${group.slug}/assignments`" class="text-sm text-muted-foreground hover:text-foreground">{{ text('전체 보기', 'View all') }}</NuxtLink>
            </div>
          </div>
          <div class="ui-card-content space-y-3">
            <NuxtLink v-for="assignment in assignments" :key="assignment.id" :to="`/groups/${group.slug}/assignments/${assignment.number}`" class="block border border-border p-3 hover:border-foreground/20">
              <div class="font-medium">{{ assignment.title }}</div>
              <div class="text-sm text-muted-foreground">{{ assignment.status }} · {{ assignment._count?.items ?? 0 }} problems</div>
            </NuxtLink>
            <div v-if="assignments.length === 0" class="text-sm text-muted-foreground">{{ text('아직 과제가 없습니다.', 'No assignments yet.') }}</div>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

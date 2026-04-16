<script setup lang="ts">
definePageMeta({ titleText: { ko: '사용자 관리', en: 'User Management' } })

type RestrictionScope = 'account' | 'board' | 'submission'

const { user: sessionUser, fetchMe } = useSession()
const { formatDateTime } = useUi()

await fetchMe()

if (!sessionUser.value) {
  await navigateTo('/login')
}

if (sessionUser.value?.role !== 'ADMIN' && sessionUser.value?.role !== 'MODERATOR') {
  await navigateTo('/')
}

const search = ref('')
const roleFilter = ref('')
const page = ref(1)
const pageSize = 20
const selectedUserId = ref('')
const roleValue = ref<'USER' | 'MODERATOR' | 'ADMIN'>('USER')
const errorMessage = ref('')
const roleSaving = ref(false)

const restrictionForms = reactive<Record<RestrictionScope, {
  reason: string
  durationMinutes: number
  indefinite: boolean
  saving: boolean
}>>({
  account: {
    reason: '',
    durationMinutes: 60,
    indefinite: true,
    saving: false,
  },
  board: {
    reason: '',
    durationMinutes: 60,
    indefinite: true,
    saving: false,
  },
  submission: {
    reason: '',
    durationMinutes: 60,
    indefinite: true,
    saving: false,
  },
})

const { data: usersData, refresh: refreshUsers } = await useAsyncData(
  'admin-users-list',
  () => {
    const params = new URLSearchParams()
    params.set('page', String(page.value))
    params.set('pageSize', String(pageSize))
    if (search.value.trim()) params.set('search', search.value.trim())
    if (roleFilter.value) params.set('role', roleFilter.value)
    return useApi<any>(`/admin/users?${params.toString()}`)
  },
  {
    watch: [search, roleFilter, page],
  },
)

const users = computed(() => usersData.value?.items ?? [])
const totalUsers = computed(() => usersData.value?.pagination?.total ?? 0)

watch([search, roleFilter], () => {
  page.value = 1
})

watch(
  users,
  (items) => {
    if (items.length === 0) {
      selectedUserId.value = ''
      return
    }

    if (!items.some((item: any) => item.id === selectedUserId.value)) {
      selectedUserId.value = items[0].id
    }
  },
  { immediate: true },
)

const { data: userDetailData, refresh: refreshUserDetail } = await useAsyncData(
  'admin-user-detail',
  () => (selectedUserId.value ? useApi<any>(`/admin/users/${selectedUserId.value}`) : null),
  {
    watch: [selectedUserId],
  },
)

const selectedUser = computed(() => userDetailData.value?.user ?? null)

watch(
  selectedUser,
  (value) => {
    if (!value) return

    roleValue.value = value.role

    for (const scope of ['account', 'board', 'submission'] as RestrictionScope[]) {
      const restriction = value.restrictions?.[scope]
      restrictionForms[scope].reason = restriction?.reason ?? ''
      restrictionForms[scope].indefinite = !restriction?.until
      restrictionForms[scope].durationMinutes = restriction?.until
        ? Math.max(1, Math.round((new Date(restriction.until).getTime() - Date.now()) / 60000))
        : 60
    }
  },
  { immediate: true },
)

function getRestrictionTone(active: boolean) {
  return active ? 'bg-red-500/10 text-red-600 border-red-500/20' : 'bg-green-500/10 text-green-600 border-green-500/20'
}

function getRestrictionLabel(scope: RestrictionScope) {
  if (scope === 'account') return '계정 정지'
  if (scope === 'board') return '게시판 정지'
  return '제출 정지'
}

async function reloadAdminData() {
  await Promise.all([refreshUsers(), refreshUserDetail()])
}

async function updateRole() {
  if (!selectedUser.value || sessionUser.value?.role !== 'ADMIN') return

  errorMessage.value = ''
  roleSaving.value = true

  try {
    await useApi(`/admin/users/${selectedUser.value.id}/role`, {
      method: 'PATCH',
      body: {
        role: roleValue.value,
      },
    })
    await reloadAdminData()
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? '권한을 변경하지 못했습니다.'
  } finally {
    roleSaving.value = false
  }
}

async function applyRestriction(scope: RestrictionScope) {
  if (!selectedUser.value) return

  errorMessage.value = ''
  restrictionForms[scope].saving = true

  try {
    await useApi(`/admin/users/${selectedUser.value.id}/restrictions/${scope}`, {
      method: 'PATCH',
      body: {
        active: true,
        reason: restrictionForms[scope].reason,
        durationSeconds: restrictionForms[scope].indefinite
          ? 0
          : Math.max(0, Number(restrictionForms[scope].durationMinutes || 0) * 60),
      },
    })
    await reloadAdminData()
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? '제재를 적용하지 못했습니다.'
  } finally {
    restrictionForms[scope].saving = false
  }
}

async function clearRestriction(scope: RestrictionScope) {
  if (!selectedUser.value) return

  errorMessage.value = ''
  restrictionForms[scope].saving = true

  try {
    await useApi(`/admin/users/${selectedUser.value.id}/restrictions/${scope}`, {
      method: 'PATCH',
      body: {
        active: false,
      },
    })
    await reloadAdminData()
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? '제재를 해제하지 못했습니다.'
  } finally {
    restrictionForms[scope].saving = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">사용자 관리</h1>
        <p class="text-muted-foreground">
          사용자 역할과 제재 상태를 관리합니다. 관리자만 역할 변경이 가능하고, 모더레이터는 일반 사용자만 제재할 수 있습니다.
        </p>
      </div>

      <AdminNav current="users" />

      <div v-if="errorMessage" class="ui-alert ui-alert-destructive mb-6">
        {{ errorMessage }}
      </div>

      <div class="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <section class="space-y-4">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">사용자 목록</div>
            </div>
            <div class="ui-card-content space-y-4">
              <input
                v-model="search"
                type="search"
                class="ui-input"
                placeholder="아이디, 이름, 이메일 검색"
              />
              <select v-model="roleFilter" class="ui-select">
                <option value="">전체 역할</option>
                <option value="USER">USER</option>
                <option value="MODERATOR">MODERATOR</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
          </div>

          <div class="divide-y divide-border border border-border">
            <button
              v-for="item in users"
              :key="item.id"
              type="button"
              class="block w-full p-4 text-left transition-colors hover:bg-muted/50"
              :class="selectedUserId === item.id ? 'bg-muted/60' : ''"
              @click="selectedUserId = item.id"
            >
              <div class="flex items-start justify-between gap-3">
                <div>
                  <div class="font-medium">{{ item.displayName }}</div>
                  <div class="text-sm text-muted-foreground">@{{ item.handle }}</div>
                  <div class="mt-1 text-xs text-muted-foreground">{{ item.email }}</div>
                </div>
                <span class="ui-badge ui-badge-secondary">{{ item.role }}</span>
              </div>
              <div class="mt-3 flex flex-wrap gap-2 text-xs">
                <span
                  :class="['ui-badge ui-badge-outline', getRestrictionTone(item.restrictions.account.active)]"
                >
                  계정
                </span>
                <span
                  :class="['ui-badge ui-badge-outline', getRestrictionTone(item.restrictions.board.active)]"
                >
                  게시판
                </span>
                <span
                  :class="['ui-badge ui-badge-outline', getRestrictionTone(item.restrictions.submission.active)]"
                >
                  제출
                </span>
              </div>
            </button>
          </div>

          <PaginationControls v-model:page="page" :page-size="pageSize" :total="totalUsers" />
        </section>

        <section v-if="selectedUser" class="space-y-6">
          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-xl">{{ selectedUser.displayName }}</div>
              <div class="ui-card-description">
                @{{ selectedUser.handle }} · {{ selectedUser.email }}
              </div>
            </div>
            <div class="ui-card-content grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <div class="text-xs text-muted-foreground">역할</div>
                <div class="mt-1 font-semibold">{{ selectedUser.role }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">최근 활동</div>
                <div class="mt-1 font-semibold">
                  {{ selectedUser.lastActiveAt ? formatDateTime(selectedUser.lastActiveAt) : '기록 없음' }}
                </div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">가입일</div>
                <div class="mt-1 font-semibold">{{ formatDateTime(selectedUser.createdAt) }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">풀이 통계</div>
                <div class="mt-1 font-semibold">
                  해결 {{ selectedUser.solvedCount }} / 제출 {{ selectedUser.submissionCount }}
                </div>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">역할 변경</div>
              <div class="ui-card-description">관리자만 사용자 역할을 바꿀 수 있습니다.</div>
            </div>
            <div class="ui-card-content flex flex-col gap-3 sm:flex-row sm:items-end">
              <div class="flex-1 space-y-2">
                <label class="text-sm font-medium">새 역할</label>
                <select v-model="roleValue" class="ui-select" :disabled="sessionUser?.role !== 'ADMIN'">
                  <option value="USER">USER</option>
                  <option value="MODERATOR">MODERATOR</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>
              <button
                type="button"
                class="ui-button ui-button-default ui-button-size-default"
                :disabled="sessionUser?.role !== 'ADMIN' || roleSaving"
                @click="updateRole"
              >
                {{ roleSaving ? '저장 중...' : '역할 저장' }}
              </button>
            </div>
          </div>

          <div class="grid gap-4 xl:grid-cols-3">
            <div v-for="scope in ['account', 'board', 'submission']" :key="scope" class="ui-card">
              <div class="ui-card-header">
                <div class="ui-card-title">{{ getRestrictionLabel(scope as RestrictionScope) }}</div>
                <div class="ui-card-description">
                  현재 상태:
                  <span :class="selectedUser.restrictions[scope].active ? 'text-red-600' : 'text-green-600'">
                    {{ selectedUser.restrictions[scope].active ? '활성' : '해제' }}
                  </span>
                </div>
              </div>
              <div class="ui-card-content space-y-4">
                <div class="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                  <div>사유: {{ selectedUser.restrictions[scope].reason || '없음' }}</div>
                  <div class="mt-1">
                    종료 시각:
                    {{ selectedUser.restrictions[scope].until ? formatDateTime(selectedUser.restrictions[scope].until) : '무기한 또는 해제' }}
                  </div>
                </div>

                <div class="space-y-2">
                  <label class="text-sm font-medium">사유</label>
                  <textarea v-model="restrictionForms[scope].reason" class="ui-textarea min-h-[96px]" />
                </div>

                <label class="flex items-center gap-2 text-sm">
                  <input v-model="restrictionForms[scope].indefinite" type="checkbox" class="h-4 w-4" />
                  무기한 적용
                </label>

                <div class="space-y-2" v-if="!restrictionForms[scope].indefinite">
                  <label class="text-sm font-medium">적용 시간(분)</label>
                  <input
                    v-model.number="restrictionForms[scope].durationMinutes"
                    type="number"
                    min="1"
                    class="ui-input"
                  />
                </div>

                <div class="flex flex-col gap-2">
                  <button
                    type="button"
                    class="ui-button ui-button-default ui-button-size-sm"
                    :disabled="restrictionForms[scope].saving"
                    @click="applyRestriction(scope as RestrictionScope)"
                  >
                    {{ restrictionForms[scope].saving ? '처리 중...' : '적용' }}
                  </button>
                  <button
                    type="button"
                    class="ui-button ui-button-outline ui-button-size-sm"
                    :disabled="restrictionForms[scope].saving"
                    @click="clearRestriction(scope as RestrictionScope)"
                  >
                    해제
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">작성 문제</div>
            </div>
            <div class="ui-card-content">
              <div v-if="!selectedUser.authoredProblems?.length" class="text-sm text-muted-foreground">
                작성한 문제가 없습니다.
              </div>
              <div v-else class="space-y-3">
                <div
                  v-for="problem in selectedUser.authoredProblems"
                  :key="problem.id"
                  class="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div class="font-medium">#{{ problem.number }} {{ problem.title }}</div>
                    <div class="text-sm text-muted-foreground">
                      {{ problem.visibility }} · {{ formatDateTime(problem.updatedAt) }}
                    </div>
                  </div>
                  <NuxtLink :to="`/problems/${problem.number}`" class="ui-button ui-button-outline ui-button-size-sm">
                    보기
                  </NuxtLink>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section v-else class="ui-empty">
          사용자를 선택하세요.
        </section>
      </div>
    </main>
  </div>
</template>

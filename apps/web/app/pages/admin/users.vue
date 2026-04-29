<script setup lang="ts">
definePageMeta({ titleText: { ko: '사용자 관리', en: 'User Management' } })

type RestrictionScope = 'account' | 'board' | 'submission'
type EditableRole = 'USER' | 'MODERATOR' | 'ADMIN'

const { user: sessionUser, fetchMe } = useSession()
const { text } = useLocale()
const { formatDateTime } = useUi()

await fetchMe()

if (!sessionUser.value) {
  await navigateToLoginRedirect()
}

if (sessionUser.value?.role !== 'ADMIN' && sessionUser.value?.role !== 'MODERATOR') {
  await navigateTo('/')
}

const search = ref('')
const roleFilter = ref('')
const page = ref(1)
const pageSize = 20
const selectedUserId = ref('')
const roleValue = ref<EditableRole>('USER')
const roleOptions = ['USER', 'MODERATOR', 'ADMIN'] as const
const errorMessage = ref('')
const roleSaving = ref(false)
const profileSaving = ref(false)

const profileForm = reactive({
  handle: '',
  email: '',
  displayName: '',
  bio: '',
  school: '',
  countryCode: '',
  excludeFromRanking: false,
  excludeFromSubmissionStatus: false,
})

const restrictionForms = reactive<
  Record<
    RestrictionScope,
    {
      reason: string
      durationMinutes: number
      indefinite: boolean
      saving: boolean
    }
  >
>({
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

const canManageRole = computed(() => sessionUser.value?.role === 'ADMIN')
const canEditSelectedUser = computed(() => {
  if (!selectedUser.value || !sessionUser.value) return false
  if (sessionUser.value.role === 'ADMIN') return true
  return selectedUser.value.role === 'USER'
})

watch(
  selectedUser,
  (value) => {
    if (!value) return

    roleValue.value = value.role
    profileForm.handle = value.handle ?? ''
    profileForm.email = value.email ?? ''
    profileForm.displayName = value.displayName ?? ''
    profileForm.bio = value.bio ?? ''
    profileForm.school = value.school ?? ''
    profileForm.countryCode = value.countryCode ?? ''
    profileForm.excludeFromRanking = !!value.excludeFromRanking
    profileForm.excludeFromSubmissionStatus = !!value.excludeFromSubmissionStatus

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
  return active
    ? 'bg-red-500/10 text-red-600 border-red-500/20'
    : 'bg-green-500/10 text-green-600 border-green-500/20'
}

function getRestrictionLabel(scope: RestrictionScope) {
  if (scope === 'account') return text('계정 제한', 'Account restriction')
  if (scope === 'board') return text('게시판 제한', 'Board restriction')
  return text('제출 제한', 'Submission restriction')
}

function getRestrictionStatusText(active: boolean) {
  return active ? text('활성', 'Active') : text('해제', 'Inactive')
}

async function reloadAdminData() {
  await Promise.all([refreshUsers(), refreshUserDetail()])
}

function selectUser(item: { id: string; role: EditableRole }) {
  selectedUserId.value = item.id
  roleValue.value = item.role
}

async function updateRole() {
  if (!selectedUser.value || !canManageRole.value) return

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
    clearProgressData()
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('권한을 변경하지 못했습니다.', 'Failed to update the user role.')
  } finally {
    roleSaving.value = false
  }
}

async function updateProfile() {
  if (!selectedUser.value || !canEditSelectedUser.value) return

  errorMessage.value = ''
  profileSaving.value = true

  try {
    await useApi(`/admin/users/${selectedUser.value.id}`, {
      method: 'PATCH',
      body: {
        handle: profileForm.handle,
        email: profileForm.email,
        displayName: profileForm.displayName,
        bio: profileForm.bio || undefined,
        school: profileForm.school || undefined,
        countryCode: profileForm.countryCode || undefined,
        excludeFromRanking: profileForm.excludeFromRanking,
        excludeFromSubmissionStatus: profileForm.excludeFromSubmissionStatus,
      },
    })
    await reloadAdminData()
  } catch (error: any) {
    errorMessage.value =
      error?.data?.message ??
      text('사용자 정보를 저장하지 못했습니다.', 'Failed to save the user profile.')
  } finally {
    profileSaving.value = false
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
    errorMessage.value =
      error?.data?.message ??
      text('제재를 적용하지 못했습니다.', 'Failed to apply the restriction.')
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
    errorMessage.value =
      error?.data?.message ??
      text('제재를 해제하지 못했습니다.', 'Failed to clear the restriction.')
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
        <h1 class="mb-2 text-3xl font-bold">{{ text('사용자 관리', 'User management') }}</h1>
        <p class="text-muted-foreground">
          {{
            text(
              '사용자 계정, 프로필, 랭킹 노출 여부와 제재 상태를 관리합니다.',
              'Manage user accounts, profile details, ranking visibility, and restriction status.',
            )
          }}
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
              <div class="ui-card-title text-lg">{{ text('사용자 목록', 'User list') }}</div>
            </div>
            <div class="ui-card-content space-y-4">
              <input
                v-model="search"
                type="search"
                class="ui-input"
                :placeholder="text('아이디, 닉네임, 이메일 검색', 'Search by handle, nickname, or email')"
              />
              <select v-model="roleFilter" class="ui-select">
                <option value="">{{ text('전체 역할', 'All roles') }}</option>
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
              @click="selectUser(item)"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="truncate font-medium">{{ item.displayName }}</div>
                  <div class="text-sm text-muted-foreground">@{{ item.handle }}</div>
                  <div class="mt-1 truncate text-xs text-muted-foreground">{{ item.email }}</div>
                </div>
                <div class="flex shrink-0 flex-col items-end gap-2">
                  <span class="ui-badge ui-badge-secondary">{{ item.role }}</span>
                  <span
                    v-if="item.excludeFromRanking"
                    class="ui-badge ui-badge-outline border-yellow-500/20 bg-yellow-500/10 text-yellow-700"
                  >
                    {{ text('랭킹 제외', 'Hidden from rankings') }}
                  </span>
                  <span
                    v-if="item.excludeFromSubmissionStatus"
                    class="ui-badge ui-badge-outline border-sky-500/20 bg-sky-500/10 text-sky-700"
                  >
                    {{ text('제출현황 제외', 'Hidden from submissions') }}
                  </span>
                </div>
              </div>
              <div class="mt-3 flex flex-wrap gap-2 text-xs">
                <span
                  :class="['ui-badge ui-badge-outline', getRestrictionTone(item.restrictions.account.active)]"
                >
                  {{ text('계정', 'Account') }}
                </span>
                <span
                  :class="['ui-badge ui-badge-outline', getRestrictionTone(item.restrictions.board.active)]"
                >
                  {{ text('게시판', 'Board') }}
                </span>
                <span
                  :class="['ui-badge ui-badge-outline', getRestrictionTone(item.restrictions.submission.active)]"
                >
                  {{ text('제출', 'Submission') }}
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
            <div class="ui-card-content grid gap-4 md:grid-cols-2 xl:grid-cols-6">
              <div>
                <div class="text-xs text-muted-foreground">{{ text('역할', 'Role') }}</div>
                <div class="mt-1 font-semibold">{{ selectedUser.role }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">
                  {{ text('랭킹 노출', 'Ranking visibility') }}
                </div>
                <div class="mt-1 font-semibold">
                  {{
                    selectedUser.excludeFromRanking
                      ? text('숨김', 'Hidden')
                      : text('노출', 'Visible')
                  }}
                </div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">
                  {{ text('제출현황 노출', 'Submission visibility') }}
                </div>
                <div class="mt-1 font-semibold">
                  {{
                    selectedUser.excludeFromSubmissionStatus
                      ? text('숨김', 'Hidden')
                      : text('노출', 'Visible')
                  }}
                </div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">
                  {{ text('최근 활동', 'Last active') }}
                </div>
                <div class="mt-1 font-semibold">
                  {{
                    selectedUser.lastActiveAt
                      ? formatDateTime(selectedUser.lastActiveAt)
                      : text('기록 없음', 'No activity')
                  }}
                </div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('가입일', 'Joined') }}</div>
                <div class="mt-1 font-semibold">{{ formatDateTime(selectedUser.createdAt) }}</div>
              </div>
              <div>
                <div class="text-xs text-muted-foreground">{{ text('전체 통계', 'Totals') }}</div>
                <div class="mt-1 font-semibold">
                  {{ text('해결 {solved} / 제출 {submitted}', 'Solved {solved} / Submitted {submitted}', { solved: selectedUser.solvedCount, submitted: selectedUser.submissionCount }) }}
                </div>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">
                {{ text('사용자 정보 수정', 'Edit user profile') }}
              </div>
              <div class="ui-card-description">
                {{
                  text(
                    '아이디, 이메일, 닉네임, 소개와 공개 노출 여부를 수정합니다.',
                    'Update profile fields and public visibility.',
                  )
                }}
              </div>
            </div>
            <div class="ui-card-content space-y-4">
              <div class="grid gap-4 md:grid-cols-2">
                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('아이디', 'Handle') }}</label>
                  <input v-model="profileForm.handle" class="ui-input" :disabled="!canEditSelectedUser || profileSaving" />
                </div>
                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('이메일', 'Email') }}</label>
                  <input v-model="profileForm.email" type="email" class="ui-input" :disabled="!canEditSelectedUser || profileSaving" />
                </div>
              </div>

              <div class="grid gap-4 md:grid-cols-2">
                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('닉네임', 'Display name') }}</label>
                  <input v-model="profileForm.displayName" class="ui-input" :disabled="!canEditSelectedUser || profileSaving" />
                </div>
                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('국가 코드', 'Country code') }}</label>
                  <input
                    v-model="profileForm.countryCode"
                    class="ui-input"
                    maxlength="2"
                    placeholder="KR"
                    :disabled="!canEditSelectedUser || profileSaving"
                  />
                </div>
              </div>

              <div class="space-y-2">
                <label class="text-sm font-medium">{{ text('소속', 'Affiliation') }}</label>
                <input v-model="profileForm.school" class="ui-input" :disabled="!canEditSelectedUser || profileSaving" />
              </div>

              <div class="space-y-2">
                <label class="text-sm font-medium">{{ text('자기소개', 'Bio') }}</label>
                <textarea
                  v-model="profileForm.bio"
                  class="ui-textarea min-h-[120px]"
                  :disabled="!canEditSelectedUser || profileSaving"
                />
              </div>

              <div class="grid gap-3 md:grid-cols-2">
                <label class="flex items-center gap-2 text-sm">
                  <input
                    v-model="profileForm.excludeFromRanking"
                    type="checkbox"
                    class="h-4 w-4"
                    :disabled="!canEditSelectedUser || profileSaving"
                  />
                  {{ text('랭킹에서 제외', 'Hide this user from rankings') }}
                </label>
                <label class="flex items-center gap-2 text-sm">
                  <input
                    v-model="profileForm.excludeFromSubmissionStatus"
                    type="checkbox"
                    class="h-4 w-4"
                    :disabled="!canEditSelectedUser || profileSaving"
                  />
                  {{ text('제출현황에서 제외', 'Hide this user from submissions') }}
                </label>
              </div>

              <div class="flex justify-end">
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-default"
                  :disabled="!canEditSelectedUser || profileSaving"
                  @click="updateProfile"
                >
                  {{
                    profileSaving
                      ? text('저장 중...', 'Saving...')
                      : text('정보 저장', 'Save profile')
                  }}
                </button>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">{{ text('역할 변경', 'Role management') }}</div>
              <div class="ui-card-description">
                {{
                  text(
                    '관리자만 사용자 역할을 변경할 수 있습니다.',
                    'Only administrators can change roles.',
                  )
                }}
              </div>
            </div>
            <div class="ui-card-content flex flex-col gap-3 sm:flex-row sm:items-end">
              <div class="flex-1 space-y-2">
                <label class="text-sm font-medium">{{ text('새 역할', 'New role') }}</label>
                <select
                  :key="selectedUser.id"
                  v-model="roleValue"
                  class="ui-select"
                  :disabled="!canManageRole || roleSaving"
                >
                  <option v-for="role in roleOptions" :key="role" :value="role">
                    {{ role }}
                  </option>
                </select>
              </div>
              <button
                type="button"
                class="ui-button ui-button-default ui-button-size-default"
                :disabled="!canManageRole || roleSaving"
                @click="updateRole"
              >
                {{ roleSaving ? text('저장 중...', 'Saving...') : text('역할 저장', 'Save role') }}
              </button>
            </div>
          </div>

          <div class="grid gap-4 xl:grid-cols-3">
            <div v-for="scope in ['account', 'board', 'submission']" :key="scope" class="ui-card">
              <div class="ui-card-header">
                <div class="ui-card-title">{{ getRestrictionLabel(scope as RestrictionScope) }}</div>
                <div class="ui-card-description">
                  {{ text('현재 상태', 'Current status') }}:
                  <span
                    :class="
                      selectedUser.restrictions[scope].active
                        ? 'text-red-600'
                        : 'text-green-600'
                    "
                  >
                    {{ getRestrictionStatusText(selectedUser.restrictions[scope].active) }}
                  </span>
                </div>
              </div>
              <div class="ui-card-content space-y-4">
                <div class="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                  <div>
                    {{ text('사유', 'Reason') }}:
                    {{ selectedUser.restrictions[scope].reason || text('없음', 'None') }}
                  </div>
                  <div class="mt-1">
                    {{ text('종료 시각', 'Ends at') }}:
                    {{
                      selectedUser.restrictions[scope].until
                        ? formatDateTime(selectedUser.restrictions[scope].until)
                        : text('무기한 또는 해제', 'Indefinite or cleared')
                    }}
                  </div>
                </div>

                <div class="space-y-2">
                  <label class="text-sm font-medium">{{ text('사유', 'Reason') }}</label>
                  <textarea
                    v-model="restrictionForms[scope].reason"
                    class="ui-textarea min-h-[96px]"
                  />
                </div>

                <label class="flex items-center gap-2 text-sm">
                  <input v-model="restrictionForms[scope].indefinite" type="checkbox" class="h-4 w-4" />
                  {{ text('무기한 적용', 'Apply indefinitely') }}
                </label>

                <div v-if="!restrictionForms[scope].indefinite" class="space-y-2">
                  <label class="text-sm font-medium">
                    {{ text('적용 시간(분)', 'Duration (minutes)') }}
                  </label>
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
                    {{
                      restrictionForms[scope].saving
                        ? text('처리 중...', 'Saving...')
                        : text('적용', 'Apply')
                    }}
                  </button>
                  <button
                    type="button"
                    class="ui-button ui-button-outline ui-button-size-sm"
                    :disabled="restrictionForms[scope].saving"
                    @click="clearRestriction(scope as RestrictionScope)"
                  >
                    {{ text('해제', 'Clear') }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="ui-card">
            <div class="ui-card-header">
              <div class="ui-card-title text-lg">
                {{ text('작성 문제', 'Authored problems') }}
              </div>
            </div>
            <div class="ui-card-content">
              <div
                v-if="!selectedUser.authoredProblems?.length"
                class="text-sm text-muted-foreground"
              >
                {{ text('작성한 문제가 없습니다.', 'No authored problems.') }}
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
                  <NuxtLink
                    :to="`/problems/${problem.number}`"
                    class="ui-button ui-button-outline ui-button-size-sm"
                  >
                    {{ text('보기', 'Open') }}
                  </NuxtLink>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section v-else class="ui-empty">
          {{ text('사용자를 선택하세요.', 'Select a user.') }}
        </section>
      </div>
    </main>
  </div>
</template>

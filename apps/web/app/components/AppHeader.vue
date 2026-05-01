<script setup lang="ts">
import { ChevronDown, LogOut, Menu, Moon, Settings, Shield, Sun, User, X } from 'lucide-vue-next'

const route = useRoute()
const mobileMenuOpen = ref(false)
const userMenuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const { user, logout, loaded } = useSession()
const { text } = useLocale()
const { isDark, toggleTheme } = useTheme()

const problemNavLinks = computed(() => [
  { href: '/problems', label: text('알고리즘', 'Algorithm') },
  { href: '/ai-ml', label: 'AI/ML' },
  { href: '/problems/random', label: text('랜덤 문제', 'Random problem') },
])

const navLinks = computed(() => [
  { href: '/categories', label: text('카테고리', 'Categories') },
  { href: '/submissions', label: text('제출 현황', 'Submissions') },
  { href: '/ranking', label: text('랭킹', 'Ranking') },
  { href: '/workbooks', label: text('문제집', 'Workbooks') },
  { href: '/groups', label: text('그룹', 'Groups') },
  { href: '/board', label: text('게시판', 'Board') },
  { href: '/duels', label: '1vs1' },
])

const currentHandle = computed(() => user.value?.handle ?? '')
const currentLabel = computed(() => user.value?.displayName || user.value?.handle || '')
const currentAvatarUrl = computed(() => user.value?.avatarUrl ?? null)
const isStaff = computed(() => user.value?.role === 'ADMIN' || user.value?.role === 'MODERATOR')
const isAdmin = computed(() => user.value?.role === 'ADMIN')
const loginRedirectPath = computed(() => buildLoginRedirectPath(route.fullPath))
const waitingForSession = computed(() => !loaded.value && !user.value)

function closeMenus() {
  mobileMenuOpen.value = false
  userMenuOpen.value = false
}

async function handleLogout() {
  await logout()
  closeMenus()
}

function handleDocumentClick(event: MouseEvent) {
  const target = event.target as Node | null
  if (menuRoot.value && target && !menuRoot.value.contains(target)) {
    userMenuOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick)
})

watch(
  () => route.fullPath,
  () => {
    closeMenus()
  },
)
</script>

<template>
  <header ref="menuRoot" class="sticky top-0 z-50 border-b border-border bg-background">
    <div class="mx-auto max-w-7xl px-4">
      <div class="flex h-14 items-center justify-between gap-3">
        <NuxtLink to="/" class="min-w-0">
          <BrandLogo size="sm" class="max-w-full" />
        </NuxtLink>

        <nav class="hidden items-center gap-1 md:flex">
          <div class="group relative">
            <NuxtLink
              to="/problems"
              class="inline-flex items-center gap-1 px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {{ text('문제', 'Problems') }}
              <ChevronDown class="h-3 w-3" />
            </NuxtLink>
            <div class="invisible absolute left-0 top-full z-50 w-48 pt-2 opacity-0 transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
              <div class="rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
                <NuxtLink
                  v-for="link in problemNavLinks"
                  :key="link.href"
                  :to="link.href"
                  class="block rounded-sm px-3 py-2 text-sm outline-none transition-colors hover:bg-accent"
                >
                  {{ link.label }}
                </NuxtLink>
              </div>
            </div>
          </div>
          <NuxtLink
            v-for="link in navLinks"
            :key="link.href"
            :to="link.href"
            class="px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            {{ link.label }}
          </NuxtLink>
          <NuxtLink
            v-if="isStaff"
            to="/admin/users"
            class="px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            {{ text('관리', 'Admin') }}
          </NuxtLink>
        </nav>

        <div class="hidden items-center gap-2 md:flex">
          <button
            type="button"
            class="ui-button ui-button-ghost ui-button-size-icon"
            :aria-label="isDark ? text('라이트 모드로 전환', 'Switch to light mode') : text('다크 모드로 전환', 'Switch to dark mode')"
            @click="toggleTheme"
          >
            <Sun v-if="isDark" class="h-4 w-4" />
            <Moon v-else class="h-4 w-4" />
          </button>

          <template v-if="user">
            <div class="relative">
              <button
                type="button"
                class="ui-button ui-button-ghost ui-button-size-sm gap-2"
                @click.stop="userMenuOpen = !userMenuOpen"
              >
                <UserAvatar
                  :name="currentLabel"
                  :avatar-url="currentAvatarUrl"
                  size-class="size-6"
                  text-class="text-xs"
                />
                <span class="text-sm">{{ currentLabel }}</span>
                <ChevronDown class="h-3 w-3" />
              </button>

              <div
                v-if="userMenuOpen"
                class="absolute right-0 top-full z-50 mt-2 w-56 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
              >
                <NuxtLink
                  :to="`/profile/${currentHandle}`"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent"
                >
                  <User class="h-4 w-4" />
                  {{ text('프로필', 'Profile') }}
                </NuxtLink>
                <NuxtLink
                  to="/settings"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent"
                >
                  <Settings class="h-4 w-4" />
                  {{ text('설정', 'Settings') }}
                </NuxtLink>
                <NuxtLink
                  v-if="isStaff"
                  to="/admin/users"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent"
                >
                  <Shield class="h-4 w-4" />
                  {{ text('유저 관리', 'User management') }}
                </NuxtLink>
                <NuxtLink
                  v-if="isAdmin"
                  to="/admin/categories"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent"
                >
                  <Shield class="h-4 w-4" />
                  {{ text('카테고리 관리', 'Category management') }}
                </NuxtLink>
                <NuxtLink
                  v-if="isStaff"
                  to="/admin/code-similarity"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent"
                >
                  <Shield class="h-4 w-4" />
                  {{ text('유사도 검토', 'Similarity review') }}
                </NuxtLink>
                <NuxtLink
                  v-if="isStaff"
                  to="/admin/automation-reviews"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors hover:bg-accent"
                >
                  <Shield class="h-4 w-4" />
                  {{ text('자동화 검토', 'Automation review') }}
                </NuxtLink>
                <div class="my-1 h-px bg-border" />
                <button
                  type="button"
                  class="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-destructive outline-none transition-colors hover:bg-accent"
                  @click="handleLogout"
                >
                  <LogOut class="h-4 w-4" />
                  {{ text('로그아웃', 'Log out') }}
                </button>
              </div>
            </div>
          </template>

          <template v-else-if="waitingForSession">
            <div class="h-9 w-20 animate-pulse rounded-md bg-muted" />
            <div class="h-9 w-24 animate-pulse rounded-md bg-muted" />
          </template>

          <template v-else>
            <NuxtLink :to="loginRedirectPath" class="ui-button ui-button-ghost ui-button-size-sm">
              {{ text('로그인', 'Log in') }}
            </NuxtLink>
            <NuxtLink to="/register" class="ui-button ui-button-default ui-button-size-sm">
              {{ text('회원가입', 'Sign up') }}
            </NuxtLink>
          </template>
        </div>

        <button
          type="button"
          class="p-2 md:hidden"
          :aria-label="mobileMenuOpen ? text('메뉴 닫기', 'Close menu') : text('메뉴 열기', 'Open menu')"
          :aria-expanded="mobileMenuOpen"
          aria-controls="mobile-navigation"
          @click="mobileMenuOpen = !mobileMenuOpen"
        >
          <X v-if="mobileMenuOpen" class="h-5 w-5" />
          <Menu v-else class="h-5 w-5" />
        </button>
      </div>

      <div v-if="mobileMenuOpen" id="mobile-navigation" class="border-t border-border py-4 md:hidden">
        <nav class="flex flex-col gap-1">
          <NuxtLink to="/problems" class="px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
            {{ text('문제', 'Problems') }}
          </NuxtLink>
          <template v-for="link in problemNavLinks" :key="link.href">
            <NuxtLink
              v-if="link.href !== '/problems'"
              :to="link.href"
              class="px-6 py-2 text-sm text-muted-foreground hover:text-foreground"
            >
              {{ link.label }}
            </NuxtLink>
          </template>
          <NuxtLink
            v-for="link in navLinks"
            :key="link.href"
            :to="link.href"
            class="px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            {{ link.label }}
          </NuxtLink>
          <NuxtLink
            v-if="isStaff"
            to="/admin/users"
            class="px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
          >
            {{ text('관리', 'Admin') }}
          </NuxtLink>
        </nav>

        <div class="mt-4 flex flex-col gap-2 border-t border-border px-3 pt-4">
          <button
            type="button"
            class="flex items-center justify-between py-2 text-left text-sm"
            :aria-label="isDark ? text('라이트 모드로 전환', 'Switch to light mode') : text('다크 모드로 전환', 'Switch to dark mode')"
            @click="toggleTheme"
          >
            <span>{{ isDark ? text('라이트 모드', 'Light mode') : text('다크 모드', 'Dark mode') }}</span>
            <Sun v-if="isDark" class="h-4 w-4" />
            <Moon v-else class="h-4 w-4" />
          </button>

          <template v-if="user">
            <NuxtLink :to="`/profile/${currentHandle}`" class="py-2 text-sm">
              {{ text('프로필', 'Profile') }}
            </NuxtLink>
            <NuxtLink to="/settings" class="py-2 text-sm">
              {{ text('설정', 'Settings') }}
            </NuxtLink>
            <NuxtLink v-if="isStaff" to="/admin/users" class="py-2 text-sm">
              {{ text('유저 관리', 'User management') }}
            </NuxtLink>
            <NuxtLink v-if="isAdmin" to="/admin/categories" class="py-2 text-sm">
              {{ text('카테고리 관리', 'Category management') }}
            </NuxtLink>
            <NuxtLink v-if="isStaff" to="/admin/code-similarity" class="py-2 text-sm">
              {{ text('유사도 검토', 'Similarity review') }}
            </NuxtLink>
            <NuxtLink v-if="isStaff" to="/admin/automation-reviews" class="py-2 text-sm">
              {{ text('자동화 검토', 'Automation review') }}
            </NuxtLink>
            <button type="button" class="py-2 text-left text-sm text-destructive" @click="handleLogout">
              {{ text('로그아웃', 'Log out') }}
            </button>
          </template>

          <template v-else-if="waitingForSession">
            <div class="h-9 w-full animate-pulse rounded-md bg-muted" />
          </template>

          <template v-else>
            <div class="flex gap-2">
              <NuxtLink :to="loginRedirectPath" class="ui-button ui-button-ghost ui-button-size-sm flex-1">
                {{ text('로그인', 'Log in') }}
              </NuxtLink>
              <NuxtLink to="/register" class="ui-button ui-button-default ui-button-size-sm flex-1">
                {{ text('회원가입', 'Sign up') }}
              </NuxtLink>
            </div>
          </template>
        </div>
      </div>
    </div>
  </header>
</template>

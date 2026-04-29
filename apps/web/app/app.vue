<script setup lang="ts">
const route = useRoute()
const { locale, pick } = useLocale()
const { fetchMe, loaded, user } = useSession()
const { initTheme, isDark } = useTheme()
const hasRefreshCookie = useState<boolean>('session-has-refresh-cookie', () => false)

if (import.meta.server) {
  const refreshCookie = useCookie<string | null>('oj_refresh')
  hasRefreshCookie.value = !!refreshCookie.value
  if (hasRefreshCookie.value) {
    try {
      await fetchMe()
    } catch {
      // Session bootstrap must not take the whole app down.
    }
  }
} else if (!loaded.value && !user.value) {
  try {
    await fetchMe({ force: true })
  } catch {
      // Ignore transient bootstrap failures and let the page render.
  }
}

onMounted(() => {
  initTheme()
})

useHead(() => {
  const titleText = route.meta.titleText as { ko?: string; en?: string } | undefined
  const titleChunk =
    titleText && titleText.ko && titleText.en
      ? pick({ ko: titleText.ko, en: titleText.en })
      : ''

  return {
    titleTemplate: (chunk) => (chunk ? `${chunk} | Leesu Online Judge` : 'Leesu Online Judge'),
    title: titleChunk || undefined,
    htmlAttrs: {
      lang: locale.value,
      class: isDark.value ? 'dark' : undefined,
      style: `color-scheme: ${isDark.value ? 'dark' : 'light'}`,
    },
    script: [
      {
        key: 'theme-init',
        innerHTML:
          "(function(){try{var t=localStorage.getItem('loj-theme');var d=t==='dark'||((!t||t==='system')&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();",
      },
    ],
    link: [
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: '/brand/leesu-mark.svg',
      },
    ],
  }
})
</script>

<template>
  <NuxtRouteAnnouncer />
  <NuxtLoadingIndicator />
  <NuxtLayout>
    <Suspense>
      <NuxtPage />
      <template #fallback>
        <div class="px-4 py-10">
          <div class="mx-auto max-w-7xl space-y-6">
            <div class="h-8 w-40 animate-pulse rounded bg-muted" />
            <div class="space-y-3">
              <div class="h-5 w-3/4 animate-pulse rounded bg-muted" />
              <div class="h-5 w-1/2 animate-pulse rounded bg-muted" />
            </div>
            <div class="grid gap-4 md:grid-cols-2">
              <div class="h-48 animate-pulse rounded-xl border border-border bg-card" />
              <div class="h-48 animate-pulse rounded-xl border border-border bg-card" />
            </div>
          </div>
        </div>
      </template>
    </Suspense>
  </NuxtLayout>
</template>

<script setup lang="ts">
const route = useRoute()
const { locale, pick } = useLocale()
const { fetchMe, loaded } = useSession()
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
} else if (hasRefreshCookie.value && !loaded.value) {
  try {
    await fetchMe()
  } catch {
    // Ignore transient bootstrap failures and let the page render.
  }
}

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
    },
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
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>

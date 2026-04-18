<script setup lang="ts">
const route = useRoute()
const { locale, pick } = useLocale()
const { fetchMe } = useSession()

if (import.meta.server) {
  const cookieHeader = useRequestHeaders(['cookie']).cookie ?? ''
  if (cookieHeader.includes('oj_refresh=')) {
    await fetchMe()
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

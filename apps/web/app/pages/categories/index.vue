<script setup lang="ts">
definePageMeta({ title: '카테고리' })

const { data } = await useAsyncData('categories-page', () => useApi<any>('/problems?pageSize=100'))

const categoryDescriptions: Record<string, string> = {
  implementation: '기초 구현과 출력 중심 문제',
  output: '출력 형식과 문자열 출력 문제',
}

const categories = computed(() => {
  const counts = new Map<string, { slug: string; name: string; count: number }>()

  for (const problem of data.value?.items ?? []) {
    for (const tag of problem.tags ?? []) {
      const existing = counts.get(tag.slug)
      if (existing) {
        existing.count += 1
      } else {
        counts.set(tag.slug, {
          slug: tag.slug,
          name: tag.name,
          count: 1,
        })
      }
    }
  }

  return Array.from(counts.values()).sort((left, right) => left.name.localeCompare(right.name))
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">카테고리</h1>
        <p class="text-muted-foreground">태그별로 문제를 모아 볼 수 있습니다.</p>
      </div>

      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink v-for="category in categories" :key="category.slug" :to="`/categories/${category.slug}`">
          <div class="ui-card h-full transition-colors hover:border-foreground/20">
            <div class="ui-card-header">
              <div class="flex items-center justify-between gap-3">
                <div class="ui-card-title text-lg">{{ category.name }}</div>
                <span class="ui-badge ui-badge-secondary">{{ category.count }}개 문제</span>
              </div>
              <div class="ui-card-description line-clamp-2">
                {{ categoryDescriptions[category.slug] || '알고리즘 태그별 문제 모음입니다.' }}
              </div>
            </div>
            <div class="ui-card-content">
              <div class="text-sm text-muted-foreground">클릭해서 문제 보기</div>
            </div>
          </div>
        </NuxtLink>
      </div>
    </main>
  </div>
</template>

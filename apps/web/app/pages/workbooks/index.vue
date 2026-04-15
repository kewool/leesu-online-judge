<script setup lang="ts">
import { BookOpen, Heart, Plus, User } from 'lucide-vue-next'

definePageMeta({ title: '문제집' })

const { user, fetchMe } = useSession()
await fetchMe()

const { data } = await useAsyncData('workbooks-page', () => useApi<any>('/workbooks'))

const search = ref('')
const page = ref(1)
const itemsPerPage = 12

const workbooks = computed(() => data.value?.items ?? [])
const filteredWorkbooks = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return workbooks.value

  return workbooks.value.filter((workbook: any) => {
    return (
      workbook.title.toLowerCase().includes(keyword) ||
      (workbook.description || '').toLowerCase().includes(keyword) ||
      workbook.owner.displayName.toLowerCase().includes(keyword)
    )
  })
})

const total = computed(() => filteredWorkbooks.value.length)
const paginatedWorkbooks = computed(() => {
  const start = (page.value - 1) * itemsPerPage
  return filteredWorkbooks.value.slice(start, start + itemsPerPage)
})

watch(search, () => {
  page.value = 1
})
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="page-header-responsive">
        <div>
          <h1 class="mb-2 text-3xl font-bold">문제집</h1>
          <p class="text-muted-foreground">커뮤니티가 만든 문제 모음을 확인하세요.</p>
        </div>
        <NuxtLink
          v-if="user"
          to="/workbooks/new"
          class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
        >
          <Plus class="h-4 w-4" />
          문제집 만들기
        </NuxtLink>
      </div>

      <div class="relative mb-6 max-w-md">
        <input v-model="search" type="search" placeholder="문제집 검색..." class="ui-input" />
      </div>

      <div v-if="paginatedWorkbooks.length === 0" class="ui-empty">문제집이 없습니다.</div>

      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <NuxtLink v-for="workbook in paginatedWorkbooks" :key="workbook.slug" :to="`/workbooks/${workbook.slug}`">
          <div class="ui-card h-full transition-colors hover:border-foreground/20">
            <div class="ui-card-header">
              <div class="ui-card-title line-clamp-1 text-lg">{{ workbook.title }}</div>
              <div class="ui-card-description line-clamp-2">
                {{ workbook.description || '설명이 아직 등록되지 않았습니다.' }}
              </div>
            </div>
            <div class="ui-card-content">
              <div class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                <div class="flex flex-wrap items-center gap-3">
                  <div class="flex items-center gap-1">
                    <BookOpen class="h-4 w-4" />
                    {{ workbook.problemCount }}개 문제
                  </div>
                  <div class="flex items-center gap-1">
                    <Heart class="h-4 w-4" />
                    {{ workbook.likeCount }}
                  </div>
                </div>
                <div class="flex items-center gap-1">
                  <User class="h-3 w-3" />
                  {{ workbook.owner.displayName }}
                </div>
              </div>
            </div>
          </div>
        </NuxtLink>
      </div>

      <PaginationControls v-model:page="page" :page-size="itemsPerPage" :total="total" />
    </main>
  </div>
</template>

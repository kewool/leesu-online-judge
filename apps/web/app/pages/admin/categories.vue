<script setup lang="ts">
definePageMeta({ titleText: { ko: '카테고리 관리', en: 'Category Management' } })

type ProblemTagItem = {
  id: string
  slug: string
  name: string
  color: string
  problemCount: number
  createdAt: string
}

const { user: sessionUser, fetchMe } = useSession()
const { text } = useLocale()
const { formatDateTime } = useUi()

await fetchMe()

if (!sessionUser.value) {
  await navigateToLoginRedirect()
}

if (sessionUser.value?.role !== 'ADMIN') {
  await navigateTo('/')
}

const search = ref('')
const sort = ref<'popular' | 'name'>('popular')
const page = ref(1)
const pageSize = 20
const createName = ref('')
const errorMessage = ref('')
const createSaving = ref(false)
const savingId = ref('')
const deletingId = ref('')
const draftNames = reactive<Record<string, string>>({})

watch([search, sort], () => {
  page.value = 1
})

const { data, refresh } = await useAsyncData(
  'admin-category-list',
  () => {
    const params = new URLSearchParams()
    params.set('page', String(page.value))
    params.set('pageSize', String(pageSize))
    params.set('sort', sort.value)
    if (search.value.trim()) {
      params.set('search', search.value.trim())
    }
    return useApi<{ items: ProblemTagItem[]; pagination: { page: number; pageSize: number; total: number } }>(
      `/problem-tags?${params.toString()}`,
    )
  },
  {
    watch: [search, sort, page],
  },
)

const categories = computed(() => data.value?.items ?? [])
const pagination = computed(() => data.value?.pagination ?? { page: 1, pageSize, total: 0 })

watch(
  categories,
  (items) => {
    for (const item of items) {
      draftNames[item.id] = item.name
    }
  },
  { immediate: true },
)

async function createCategory() {
  const name = createName.value.trim()
  if (!name || createSaving.value) {
    return
  }

  errorMessage.value = ''
  createSaving.value = true

  try {
    await useApi('/problem-tags', {
      method: 'POST',
      body: { name },
    })
    createName.value = ''
    page.value = 1
    await refresh()
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('카테고리를 추가하지 못했습니다.', 'Failed to create the category.')
  } finally {
    createSaving.value = false
  }
}

async function saveCategory(category: ProblemTagItem) {
  const name = (draftNames[category.id] ?? '').trim()
  if (!name || savingId.value) {
    return
  }

  if (name === category.name) {
    return
  }

  errorMessage.value = ''
  savingId.value = category.id

  try {
    await useApi(`/problem-tags/${category.id}`, {
      method: 'PATCH',
      body: { name },
    })
    await refresh()
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('카테고리를 수정하지 못했습니다.', 'Failed to update the category.')
  } finally {
    savingId.value = ''
  }
}

async function deleteCategory(category: ProblemTagItem) {
  if (
    !import.meta.client ||
    !window.confirm(
      text(
        '이 카테고리를 삭제하시겠습니까? 연결된 문제에서는 이 카테고리만 제거됩니다.',
        'Delete this category? It will only remove the category from linked problems.',
      ),
    )
  ) {
    return
  }

  errorMessage.value = ''
  deletingId.value = category.id

  try {
    await useApi(`/problem-tags/${category.id}`, {
      method: 'DELETE',
    })
    await refresh()
  } catch (error: any) {
    errorMessage.value = error?.data?.message ?? text('카테고리를 삭제하지 못했습니다.', 'Failed to delete the category.')
  } finally {
    deletingId.value = ''
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">{{ text('카테고리 관리', 'Category management') }}</h1>
        <p class="text-muted-foreground">
          {{
            text(
              '문제 출제에 사용되는 카테고리를 추가, 수정, 삭제합니다.',
              'Create, rename, and delete the categories used during problem authoring.',
            )
          }}
        </p>
      </div>

      <AdminNav current="categories" />

      <div v-if="errorMessage" class="ui-alert ui-alert-destructive mb-6">
        {{ errorMessage }}
      </div>

      <section class="ui-card mb-6">
        <div class="ui-card-header">
          <div class="ui-card-title text-lg">{{ text('새 카테고리 추가', 'Create a category') }}</div>
          <div class="ui-card-description">
            {{ text('새 카테고리는 즉시 문제 출제 검색 목록에 노출됩니다.', 'New categories appear immediately in the problem authoring search list.') }}
          </div>
        </div>
        <div class="ui-card-content">
          <div class="flex flex-col gap-3 md:flex-row">
            <input
              v-model="createName"
              class="ui-input"
              :placeholder="text('카테고리 이름', 'Category name')"
              @keydown.enter.prevent="createCategory"
            />
            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-default whitespace-nowrap"
              :disabled="createSaving || !createName.trim()"
              @click="createCategory"
            >
              {{ createSaving ? text('추가 중...', 'Creating...') : text('카테고리 추가', 'Create category') }}
            </button>
          </div>
        </div>
      </section>

      <section class="ui-card mb-6">
        <div class="ui-card-content pt-6">
          <div class="grid gap-3 md:grid-cols-[1fr_220px_auto]">
            <div>
              <label class="mb-2 block text-sm font-medium">{{ text('검색', 'Search') }}</label>
              <input
                v-model="search"
                type="search"
                class="ui-input"
                :placeholder="text('카테고리 이름 또는 슬러그 검색', 'Search category names or slugs')"
              />
            </div>
            <div>
              <label class="mb-2 block text-sm font-medium">{{ text('정렬', 'Sort') }}</label>
              <select v-model="sort" class="ui-select">
                <option value="popular">{{ text('문제 많은 순', 'Most problems') }}</option>
                <option value="name">{{ text('이름순', 'Name') }}</option>
              </select>
            </div>
            <div class="flex items-end">
              <button type="button" class="ui-button ui-button-outline ui-button-size-default w-full" @click="refresh()">
                {{ text('새로고침', 'Refresh') }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div class="mb-4 text-sm text-muted-foreground">
        {{ text('총 {count}개 카테고리', '{count} categories', { count: pagination.total }) }}
      </div>

      <div class="space-y-4">
        <div
          v-for="category in categories"
          :key="category.id"
          class="rounded-lg border border-border bg-card p-4"
        >
          <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div class="min-w-0 space-y-2">
              <div class="flex flex-wrap items-center gap-2">
                <div class="font-semibold">{{ category.name }}</div>
                <span class="ui-badge ui-badge-secondary">
                  {{ text('{count}문제', '{count} problems', { count: category.problemCount }) }}
                </span>
              </div>
              <div class="text-sm text-muted-foreground">/{{ category.slug }}</div>
              <div class="text-xs text-muted-foreground">
                {{ text('생성일 {date}', 'Created {date}', { date: formatDateTime(category.createdAt) }) }}
              </div>
            </div>

            <div class="grid w-full gap-3 lg:max-w-xl lg:grid-cols-[minmax(0,1fr)_auto_auto]">
              <input
                v-model="draftNames[category.id]"
                class="ui-input"
                :placeholder="text('카테고리 이름', 'Category name')"
                @keydown.enter.prevent="saveCategory(category)"
              />
              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-default whitespace-nowrap"
                :disabled="savingId === category.id || !(draftNames[category.id] ?? '').trim()"
                @click="saveCategory(category)"
              >
                {{ savingId === category.id ? text('저장 중...', 'Saving...') : text('이름 저장', 'Save name') }}
              </button>
              <button
                type="button"
                class="ui-button ui-button-ghost ui-button-size-default whitespace-nowrap text-destructive"
                :disabled="deletingId === category.id"
                @click="deleteCategory(category)"
              >
                {{ deletingId === category.id ? text('삭제 중...', 'Deleting...') : text('삭제', 'Delete') }}
              </button>
            </div>
          </div>
        </div>

        <div v-if="categories.length === 0" class="ui-empty">
          {{ text('조건에 맞는 카테고리가 없습니다.', 'No categories matched the current filters.') }}
        </div>
      </div>

      <PaginationControls
        v-model:page="page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
      />
    </main>
  </div>
</template>

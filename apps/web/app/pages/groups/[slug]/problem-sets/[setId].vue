<script setup lang="ts">
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const setId = computed(() => String(route.params.setId))
const { text } = useLocale()
const { getProblemDisplayNumber } = useProblemNavigation()

const { data: groupData } = await useAsyncData(
  () => `group-problem-set-detail-group-${slug.value}`,
  () => useApi<any>(`/groups/${slug.value}`),
  { watch: [slug] },
)
const { data } = await useAsyncData(
  () => `group-problem-set-${slug.value}-${setId.value}`,
  () => useApi<any>(`/groups/${slug.value}/problem-sets/${setId.value}`),
  { watch: [slug, setId] },
)
const group = computed(() => groupData.value?.group)
const problemSet = computed(() => data.value?.problemSet)

useHead(() => ({ title: problemSet.value ? `${problemSet.value.title} | Leesu Online Judge` : 'Problem Set' }))
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />
    <main v-if="problemSet" class="page-container">
      <NuxtLink :to="`/groups/${slug}/problem-sets`" class="mb-6 inline-block text-sm text-muted-foreground hover:text-foreground">
        {{ text('문제집 목록으로 돌아가기', 'Back to problem sets') }}
      </NuxtLink>

      <div class="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h1 class="text-2xl font-bold">{{ problemSet.title }}</h1>
            <span class="ui-badge ui-badge-secondary">{{ problemSet.visibility }}</span>
          </div>
          <p class="whitespace-pre-wrap text-muted-foreground">{{ problemSet.description || text('설명이 없습니다.', 'No description.') }}</p>
        </div>
        <div v-if="group?.canManage" class="flex gap-2">
          <NuxtLink :to="`/groups/${slug}/problem-sets/edit/${problemSet.number}`" class="ui-button ui-button-outline ui-button-size-default">
            {{ text('수정', 'Edit') }}
          </NuxtLink>
        </div>
      </div>

      <div class="overflow-x-auto border border-border">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b">
              <th class="p-3 text-left">#</th>
              <th class="p-3 text-left">{{ text('문제', 'Problem') }}</th>
              <th class="p-3 text-right">{{ text('정답률', 'AC rate') }}</th>
              <th class="p-3 text-right">{{ text('상태', 'Status') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in problemSet.items" :key="item.id" class="border-b">
              <td class="p-3 font-mono">{{ item.order }}</td>
              <td class="p-3">
                <NuxtLink :to="`/problems/${item.problem.number}`" class="font-medium hover:underline">
                  #{{ getProblemDisplayNumber(item.problem) }} {{ item.problem.title }}
                </NuxtLink>
                <ProblemTierBadge :tier="item.problem.problemTier" class="ml-2" />
              </td>
              <td class="p-3 text-right">{{ item.problem.acceptanceRateText }}</td>
              <td class="p-3 text-right">{{ item.problem.isSolvedByMe ? text('해결', 'Solved') : '-' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </main>
  </div>
</template>

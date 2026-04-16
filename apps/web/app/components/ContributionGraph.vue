<script setup lang="ts">
const { text } = useLocale()

const props = defineProps<{
  submissions?: Array<{ submittedAt: string | Date }>
  contributions?: Array<{ date: string | Date; count: number }>
}>()

const contributionData = computed(() => {
  const today = new Date()
  const oneYearAgo = new Date(today)
  oneYearAgo.setFullYear(today.getFullYear() - 1)

  const dateMap = new Map<string, number>()

  if (props.contributions?.length) {
    for (const item of props.contributions) {
      const key = new Date(item.date).toISOString().split('T')[0]
      dateMap.set(key, (dateMap.get(key) || 0) + item.count)
    }
  } else {
    for (const submission of props.submissions ?? []) {
      const key = new Date(submission.submittedAt).toISOString().split('T')[0]
      dateMap.set(key, (dateMap.get(key) || 0) + 1)
    }
  }

  const dates: Array<{ date: string; count: number; dayOfWeek: number }> = []
  const cursor = new Date(oneYearAgo)

  while (cursor <= today) {
    const date = cursor.toISOString().split('T')[0]
    dates.push({
      date,
      count: dateMap.get(date) || 0,
      dayOfWeek: cursor.getDay(),
    })
    cursor.setDate(cursor.getDate() + 1)
  }

  return dates
})

const weeks = computed(() => {
  const result: Array<Array<{ date: string; count: number; dayOfWeek: number }>> = []
  let currentWeek: Array<{ date: string; count: number; dayOfWeek: number }> = []

  contributionData.value.forEach((day, index) => {
    if (index === 0) {
      for (let dayIndex = 0; dayIndex < day.dayOfWeek; dayIndex += 1) {
        currentWeek.push({ date: '', count: -1, dayOfWeek: dayIndex })
      }
    }

    currentWeek.push(day)

    if (day.dayOfWeek === 6) {
      result.push(currentWeek)
      currentWeek = []
    }
  })

  if (currentWeek.length > 0) {
    result.push(currentWeek)
  }

  return result
})

const totalContributionDays = computed(
  () => contributionData.value.filter((item) => item.count > 0).length,
)

function getColorClass(count: number) {
  if (count === 0) return 'bg-muted'
  if (count <= 2) return 'bg-green-200 dark:bg-green-900'
  if (count <= 5) return 'bg-green-400 dark:bg-green-700'
  if (count <= 10) return 'bg-green-500 dark:bg-green-600'
  return 'bg-green-600 dark:bg-green-500'
}
</script>

<template>
  <div class="ui-card">
    <div class="ui-card-header pb-2">
      <div class="ui-card-title text-base">{{ text('제출 활동', 'Submission activity') }}</div>
      <div class="ui-card-description">
        {{ text('최근 1년간 {days}일 제출', 'Submitted on {days} days in the last year', { days: totalContributionDays }) }}
      </div>
    </div>
    <div class="ui-card-content">
      <div class="overflow-x-auto">
        <div class="flex min-w-max gap-[2px]">
          <div v-for="(week, weekIndex) in weeks" :key="weekIndex" class="flex flex-col gap-[2px]">
            <div
              v-for="(day, dayIndex) in week"
              :key="`${weekIndex}-${dayIndex}`"
              :class="[
                'h-[10px] w-[10px]',
                day.count === -1 ? 'bg-transparent' : getColorClass(day.count),
              ]"
              :title="day.date ? text('{date}: {count}회 제출', '{date}: {count} submissions', { date: day.date, count: day.count }) : ''"
            />
          </div>
        </div>
      </div>
      <div class="mt-2 flex flex-wrap items-center justify-start gap-1 text-xs text-muted-foreground sm:justify-end">
        <span>{{ text('적음', 'Less') }}</span>
        <div class="h-[10px] w-[10px] bg-muted" />
        <div class="h-[10px] w-[10px] bg-green-200 dark:bg-green-900" />
        <div class="h-[10px] w-[10px] bg-green-400 dark:bg-green-700" />
        <div class="h-[10px] w-[10px] bg-green-500 dark:bg-green-600" />
        <div class="h-[10px] w-[10px] bg-green-600 dark:bg-green-500" />
        <span>{{ text('많음', 'More') }}</span>
      </div>
    </div>
  </div>
</template>

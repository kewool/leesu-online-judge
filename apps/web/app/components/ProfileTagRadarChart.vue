<script setup lang="ts">
type ProfileTagScoreItem = {
  slug: string
  name: string
  color: string
  score: number
  solvedCount: number
}

const props = defineProps<{
  items: ProfileTagScoreItem[]
}>()

const { text } = useLocale()

const size = 320
const center = size / 2
const radius = 106
const labelRadius = 136

const chartItems = computed(() => {
  const filled = [...(props.items ?? [])].slice(0, 10)

  while (filled.length < 10) {
    filled.push({
      slug: `empty-${filled.length}`,
      name: '',
      color: '#94a3b8',
      score: 0,
      solvedCount: 0,
    })
  }

  return filled.map((item, index) => ({
    ...item,
    index,
    shortName:
      item.name.length > 10
        ? `${item.name.slice(0, 10)}…`
        : item.name,
  }))
})

const maxScore = computed(() =>
  Math.max(1, ...chartItems.value.map((item) => item.score)),
)

function getAngle(index: number) {
  return -Math.PI / 2 + (Math.PI * 2 * index) / chartItems.value.length
}

function getPoint(index: number, scale: number) {
  const angle = getAngle(index)

  return {
    x: center + Math.cos(angle) * radius * scale,
    y: center + Math.sin(angle) * radius * scale,
  }
}

function getLabelPoint(index: number) {
  const angle = getAngle(index)

  return {
    x: center + Math.cos(angle) * labelRadius,
    y: center + Math.sin(angle) * labelRadius,
  }
}

const gridLevels = [0.25, 0.5, 0.75, 1]

const gridPolygons = computed(() =>
  gridLevels.map((level) =>
    chartItems.value
      .map((item) => {
        const point = getPoint(item.index, level)
        return `${point.x},${point.y}`
      })
      .join(' '),
  ),
)

const axisLines = computed(() =>
  chartItems.value.map((item) => {
    const point = getPoint(item.index, 1)
    return {
      ...item,
      x: point.x,
      y: point.y,
    }
  }),
)

const labelPoints = computed(() =>
  chartItems.value.map((item) => {
    const point = getLabelPoint(item.index)
    return {
      ...item,
      x: point.x,
      y: point.y,
    }
  }),
)

const dataPolygon = computed(() =>
  chartItems.value
    .map((item) => {
      const point = getPoint(item.index, item.score / maxScore.value)
      return `${point.x},${point.y}`
    })
    .join(' '),
)

const dataPoints = computed(() =>
  chartItems.value.map((item) => {
    const point = getPoint(item.index, item.score / maxScore.value)
    return {
      ...item,
      x: point.x,
      y: point.y,
    }
  }),
)

const realItems = computed(() =>
  chartItems.value.filter((item) => item.name),
)
</script>

<template>
  <div class="grid gap-6 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)] xl:items-start">
    <div class="mx-auto w-full max-w-[360px]">
      <svg
        :viewBox="`0 0 ${size} ${size}`"
        class="h-auto w-full overflow-visible"
        role="img"
        :aria-label="text('상위 10개 태그 점수 레이더 차트', 'Top 10 tag score radar chart')"
      >
        <g>
          <polygon
            v-for="(polygon, index) in gridPolygons"
            :key="`grid-${index}`"
            :points="polygon"
            fill="none"
            stroke="currentColor"
            :stroke-opacity="0.12 + index * 0.04"
            stroke-width="1"
          />
          <line
            v-for="axis in axisLines"
            :key="`axis-${axis.slug}`"
            :x1="center"
            :y1="center"
            :x2="axis.x"
            :y2="axis.y"
            stroke="currentColor"
            stroke-opacity="0.14"
            stroke-width="1"
          />
          <polygon
            :points="dataPolygon"
            fill="rgb(59 130 246 / 0.16)"
            stroke="rgb(59 130 246)"
            stroke-width="2"
          />
          <circle
            v-for="point in dataPoints"
            :key="`point-${point.slug}`"
            :cx="point.x"
            :cy="point.y"
            r="4"
            :fill="point.name ? point.color : '#cbd5e1'"
            stroke="white"
            stroke-width="1.5"
          />
          <text
            x="50%"
            y="47%"
            text-anchor="middle"
            class="fill-foreground text-sm font-semibold"
          >
            {{ text('태그 상위 10', 'Top 10 tags') }}
          </text>
          <text
            x="50%"
            y="54%"
            text-anchor="middle"
            class="fill-muted-foreground text-xs"
          >
            {{
              text('최대 점수 {score}', 'Max score {score}', {
                score: maxScore,
              })
            }}
          </text>
        </g>
        <g>
          <text
            v-for="label in labelPoints"
            :key="`label-${label.slug}`"
            :x="label.x"
            :y="label.y"
            text-anchor="middle"
            dominant-baseline="middle"
            class="fill-muted-foreground text-[10px] font-medium"
          >
            {{ label.shortName || '—' }}
          </text>
        </g>
      </svg>
    </div>

    <div class="space-y-3">
      <div
        v-for="item in realItems"
        :key="item.slug"
        class="rounded-lg border border-border p-3"
      >
        <div class="mb-2 flex items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2">
            <span class="h-3 w-3 rounded-full" :style="{ backgroundColor: item.color }" />
            <span class="truncate font-medium">{{ item.name }}</span>
          </div>
          <span class="shrink-0 text-sm font-semibold">{{ item.score }}</span>
        </div>
        <div class="mb-2 h-2 overflow-hidden rounded-full bg-muted">
          <div
            class="h-full rounded-full transition-all duration-300"
            :style="{
              width: `${Math.max(4, (item.score / maxScore) * 100)}%`,
              backgroundColor: item.color,
            }"
          />
        </div>
        <div class="text-xs text-muted-foreground">
          {{
            text('해결 문제 {count}개', '{count} solved problems', {
              count: item.solvedCount,
            })
          }}
        </div>
      </div>

      <p v-if="realItems.length === 0" class="text-sm text-muted-foreground">
        {{ text('아직 태그 점수 데이터가 없습니다.', 'No tag score data yet.') }}
      </p>
    </div>
  </div>
</template>

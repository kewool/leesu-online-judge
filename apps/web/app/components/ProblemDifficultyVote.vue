<script setup lang="ts">
import { ChevronLeft, ChevronRight, GripHorizontal, Vote } from 'lucide-vue-next'

const { text } = useLocale()

const props = defineProps<{
  problemNumber: number
  currentTier: string | null
  voteCount: number
  initialVote?: number | null
  canVote: boolean
  maxVoteIndex?: number | null
}>()

const emit = defineEmits<{
  updated: [problem: any]
}>()

const { getTierClass, getProblemTierMeta, problemTierScale } = useUi()

const selectedIndex = ref(0)
const isSaving = ref(false)
const message = ref('')

const maxSelectableIndex = computed(() => {
  if (!props.canVote) {
    return problemTierScale.length - 1
  }

  const rawValue = props.maxVoteIndex ?? problemTierScale.length - 1
  return Math.min(problemTierScale.length - 1, Math.max(0, rawValue))
})

const effectiveInitialVote = computed(() => {
  const rawValue = props.initialVote ?? 0
  return Math.min(maxSelectableIndex.value, Math.max(0, rawValue))
})

watchEffect(() => {
  selectedIndex.value = effectiveInitialVote.value
})

const selectedTier = computed(() => getProblemTierMeta(selectedIndex.value))
const maxSelectableTier = computed(() => getProblemTierMeta(maxSelectableIndex.value))
const isVoteRangeLimited = computed(
  () => props.canVote && maxSelectableIndex.value < problemTierScale.length - 1,
)
const selectedTierDetail = computed(() => {
  const prefix = `${selectedTier.value.family} `
  return selectedTier.value.label.startsWith(prefix)
    ? selectedTier.value.label.slice(prefix.length)
    : ''
})
const currentTierLabel = computed(() => props.currentTier || text('집계 없음', 'Not rated yet'))
const hasChanged = computed(() => {
  if (props.initialVote === null || props.initialVote === undefined) {
    return true
  }

  return effectiveInitialVote.value !== selectedIndex.value
})

function move(delta: number) {
  selectedIndex.value = Math.min(
    maxSelectableIndex.value,
    Math.max(0, selectedIndex.value + delta),
  )
}

function handleSliderInput(event: Event) {
  const nextValue = Number((event.target as HTMLInputElement).value)
  selectedIndex.value = Math.min(
    maxSelectableIndex.value,
    Math.max(0, Math.round(nextValue)),
  )
}

async function submitVote() {
  if (!props.canVote || isSaving.value) return

  isSaving.value = true
  message.value = ''

  try {
    const response = await useApi<any>(`/problems/${props.problemNumber}/difficulty-vote`, {
      method: 'POST',
      body: {
        tierIndex: selectedIndex.value,
      },
    })

    message.value = text('난이도 투표가 반영되었습니다.', 'Your difficulty vote has been saved.')
    emit('updated', response.problem)
  } catch (error: any) {
    message.value = error?.data?.message ?? text('난이도 투표를 저장하지 못했습니다.', 'Failed to save your difficulty vote.')
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="ui-card">
    <div class="ui-card-header">
      <div class="ui-card-title flex items-center gap-2">
        <Vote class="h-5 w-5" />
        {{ text('난이도 투표', 'Difficulty vote') }}
      </div>
      <div class="ui-card-description">
        {{ currentTierLabel }}
        <template v-if="voteCount > 0">
          · {{ text('투표 {count}개', '{count} votes', { count: voteCount }) }}
        </template>
      </div>
    </div>

    <div class="ui-card-content space-y-4">
      <div class="flex items-center justify-center">
        <div
          :class="[
            'flex h-20 w-20 flex-col items-center justify-center rounded-full border text-center',
            getTierClass(selectedTier.label),
          ]"
        >
          <template v-if="selectedTierDetail">
            <span class="text-xs font-semibold">{{ selectedTier.family }}</span>
            <span class="text-sm font-bold">{{ selectedTierDetail }}</span>
          </template>
          <span v-else class="text-sm font-bold">{{ selectedTier.label }}</span>
        </div>
      </div>

      <div class="text-center">
        <div class="text-lg font-semibold">{{ selectedTier.label }}</div>
      </div>

      <div class="space-y-3">
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="ui-button ui-button-outline ui-button-size-sm"
            :disabled="!canVote || isSaving || selectedIndex === 0"
            @click="move(-1)"
          >
            <ChevronLeft class="h-4 w-4" />
          </button>

          <div class="flex-1">
            <div class="mb-2 flex items-center justify-center text-muted-foreground">
              <GripHorizontal class="h-4 w-4" />
            </div>
            <input
              type="range"
              :value="selectedIndex"
              min="0"
              :max="maxSelectableIndex"
              step="1"
              class="h-2 w-full cursor-pointer accent-foreground"
              :disabled="!canVote || isSaving"
              @input="handleSliderInput"
            />
            <div class="mt-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>Bronze 5</span>
              <span v-if="!isVoteRangeLimited">Diamond 1</span>
              <span>{{ maxSelectableTier.label }}</span>
            </div>
          </div>

          <button
            type="button"
            class="ui-button ui-button-outline ui-button-size-sm"
            :disabled="!canVote || isSaving || selectedIndex >= maxSelectableIndex"
            @click="move(1)"
          >
            <ChevronRight class="h-4 w-4" />
          </button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>{{ text('현재 집계: {tier}', 'Current rating: {tier}', { tier: currentTierLabel }) }}</span>
          <span v-if="initialVote !== null && initialVote !== undefined">
            {{ text('내 투표: {tier}', 'My vote: {tier}', { tier: getProblemTierMeta(initialVote).label }) }}
          </span>
        </div>
      </div>

      <div v-if="message" class="text-sm" :class="message.includes('saved') || message.includes('반영') ? 'text-green-600' : 'text-destructive'">
        {{ message }}
      </div>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <p v-if="!canVote" class="text-sm text-muted-foreground">
          {{ text('정답을 받은 뒤 투표할 수 있습니다.', 'You can vote after getting an accepted solution.') }}
        </p>
        <p v-else class="text-sm text-muted-foreground">
          {{ text('체감 난이도를 선택하세요.', 'Choose the difficulty you felt.') }}
        </p>
        <button
          type="button"
          class="ui-button ui-button-default ui-button-size-sm"
          :disabled="!canVote || isSaving || !hasChanged"
          @click="submitVote"
        >
          {{ isSaving ? text('저장 중...', 'Saving...') : text('투표 반영', 'Save vote') }}
        </button>
      </div>
    </div>
  </div>
</template>

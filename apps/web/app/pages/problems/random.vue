<script setup lang="ts">
import { LoaderCircle, Shuffle } from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '랜덤 문제', en: 'Random Problem' } })

type ProblemTrack = 'ALGORITHM' | 'AI_ML'

const { user, loaded } = useSession()
const { text } = useLocale()
const { getTierClass, hasProblemTier, problemTierScale } = useUi()
const { getProblemDisplayNumber, getProblemPath, rememberProblemReturn } = useProblemNavigation()

const track = ref<ProblemTrack>('ALGORITHM')
const minDifficulty = ref('')
const maxDifficulty = ref('')
const isPicking = ref(false)
const errorMessage = ref('')
const pickedProblem = ref<any | null>(null)
const candidateCount = ref<number | null>(null)

const trackOptions = computed<Array<{ value: ProblemTrack; label: string }>>(() => [
  { value: 'ALGORITHM', label: text('알고리즘', 'Algorithm') },
  { value: 'AI_ML', label: 'AI/ML' },
])

const canPick = computed(() => loaded.value && !!user.value && !isPicking.value)

function buildRandomQuery() {
  const params = new URLSearchParams({
    track: track.value,
  })

  if (minDifficulty.value) params.set('minDifficulty', minDifficulty.value)
  if (maxDifficulty.value) params.set('maxDifficulty', maxDifficulty.value)

  return params.toString()
}

function clearResult() {
  errorMessage.value = ''
  pickedProblem.value = null
  candidateCount.value = null
}

function getAcceptRate(problem: { acceptedCount?: number; submissionCount?: number }) {
  const acceptedCount = Number(problem.acceptedCount ?? 0)
  const submissionCount = Number(problem.submissionCount ?? 0)
  return submissionCount > 0 ? `${((acceptedCount / submissionCount) * 100).toFixed(1)}%` : '0.0%'
}

function getJudgeStrategyBadge(problem: { judgeStrategy?: string | null }) {
  if (problem.judgeStrategy === 'SPECIAL') {
    return {
      label: text('스페셜 저지', 'Special judge'),
      shortLabel: 'SPJ',
      className: 'border-orange-500/25 bg-orange-500/10 text-orange-600',
    }
  }

  if (problem.judgeStrategy === 'INTERACTIVE') {
    return {
      label: text('인터랙티브', 'Interactive'),
      shortLabel: 'INT',
      className: 'border-sky-500/25 bg-sky-500/10 text-sky-600',
    }
  }

  return null
}

async function pickRandomProblem() {
  if (!user.value) {
    await navigateTo(`/login?redirect=${encodeURIComponent('/problems/random')}`)
    return
  }

  clearResult()
  isPicking.value = true

  try {
    const response = await useApi<any>(`/problems/random?${buildRandomQuery()}`)
    pickedProblem.value = response.problem
    candidateCount.value = response.candidateCount ?? null
  }
  catch (error: any) {
    if (error?.response?.status === 401) {
      await navigateTo(`/login?redirect=${encodeURIComponent('/problems/random')}`)
      return
    }

    if (error?.response?.status === 404) {
      errorMessage.value = text(
        '조건에 맞는 미해결 문제가 없습니다.',
        'No unsolved problem matches these filters.',
      )
      return
    }

    errorMessage.value =
      error?.data?.message ||
      error?.message ||
      text('랜덤 문제를 가져오지 못했습니다.', 'Failed to pick a random problem.')
  }
  finally {
    isPicking.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <div class="mb-8">
        <h1 class="mb-2 text-3xl font-bold">{{ text('랜덤 문제', 'Random Problem') }}</h1>
        <p class="text-muted-foreground">
          {{ text('티어 범위를 정하면 아직 해결하지 않은 공개 문제 중 하나를 무작위로 골라 이동합니다.', 'Choose a tier range and jump to a random public problem you have not solved yet.') }}
        </p>
      </div>

      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title">{{ text('조건 설정', 'Filters') }}</div>
          <div class="ui-card-description">
            {{ text('범위를 비워두면 전체 티어에서 고릅니다.', 'Leave the range empty to use all tiers.') }}
          </div>
        </div>
        <div class="ui-card-content space-y-6">
          <div v-if="loaded && !user" class="ui-alert border-amber-500/20 bg-amber-500/10 text-amber-700">
            {{ text('미해결 문제를 고르려면 로그인이 필요합니다.', 'Log in to pick an unsolved problem.') }}
          </div>

          <div class="grid gap-4 md:grid-cols-3">
            <div>
              <label class="mb-2 block text-sm font-medium">{{ text('분류', 'Track') }}</label>
              <select v-model="track" class="ui-select">
                <option v-for="option in trackOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium">{{ text('최소 티어', 'Minimum tier') }}</label>
              <select v-model="minDifficulty" class="ui-select">
                <option value="">{{ text('전체', 'All') }}</option>
                <option v-for="tier in problemTierScale" :key="`min-${tier.index}`" :value="String(tier.index)">
                  {{ tier.label }}
                </option>
              </select>
            </div>

            <div>
              <label class="mb-2 block text-sm font-medium">{{ text('최대 티어', 'Maximum tier') }}</label>
              <select v-model="maxDifficulty" class="ui-select">
                <option value="">{{ text('전체', 'All') }}</option>
                <option v-for="tier in problemTierScale" :key="`max-${tier.index}`" :value="String(tier.index)">
                  {{ tier.label }}
                </option>
              </select>
            </div>
          </div>

          <div v-if="errorMessage" class="ui-alert border-red-500/20 bg-red-500/10 text-red-600">
            {{ errorMessage }}
          </div>

          <div v-if="pickedProblem" class="rounded-md border border-border p-4">
            <div class="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span class="font-mono">#{{ getProblemDisplayNumber(pickedProblem) }}</span>
              <ProblemVisibilityBadge :visibility="pickedProblem.visibility" />
              <span
                v-if="pickedProblem.isSolvedByMe"
                class="ui-badge ui-badge-outline border-green-500/20 bg-green-500/10 text-green-600"
              >
                {{ text('해결', 'Solved') }}
              </span>
              <span
                v-if="getJudgeStrategyBadge(pickedProblem)"
                :class="[
                  'ui-badge ui-badge-outline text-[11px] font-semibold uppercase tracking-wide',
                  getJudgeStrategyBadge(pickedProblem)?.className,
                ]"
                :title="getJudgeStrategyBadge(pickedProblem)?.label"
              >
                {{ getJudgeStrategyBadge(pickedProblem)?.shortLabel }}
              </span>
              <span v-if="candidateCount !== null">
                {{ text('후보 {count}개 중 선택', 'Picked from {count} candidates', { count: candidateCount }) }}
              </span>
            </div>

            <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div class="min-w-0">
                <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <NuxtLink :to="getProblemPath(pickedProblem)" class="break-keep text-base font-semibold leading-6 hover:underline [overflow-wrap:anywhere]" @click="rememberProblemReturn(pickedProblem)">
                    {{ pickedProblem.title }}
                  </NuxtLink>
                  <ProblemTierBadge :tier="pickedProblem.problemTier" />
                </div>
                <p v-if="pickedProblem.summary" class="mt-2 line-clamp-2 text-sm text-muted-foreground">
                  {{ pickedProblem.summary }}
                </p>
              </div>
              <NuxtLink :to="getProblemPath(pickedProblem)" class="ui-button ui-button-outline ui-button-size-sm w-full shrink-0 sm:w-auto" @click="rememberProblemReturn(pickedProblem)">
                {{ text('문제 풀러 가기', 'Open problem') }}
              </NuxtLink>
            </div>

            <div class="mt-4 grid grid-cols-3 gap-2 text-xs text-muted-foreground">
              <div>
                <div>{{ text('제출', 'Submissions') }}</div>
                <div class="mt-1 font-medium text-foreground">
                  {{ Number(pickedProblem.submissionCount ?? 0).toLocaleString() }}
                </div>
              </div>
              <div>
                <div>{{ text('정답', 'Accepted') }}</div>
                <div class="mt-1 font-medium text-foreground">
                  {{ Number(pickedProblem.acceptedCount ?? 0).toLocaleString() }}
                </div>
              </div>
              <div>
                <div>{{ text('정답률', 'Rate') }}</div>
                <div class="mt-1 font-medium text-foreground">
                  {{ getAcceptRate(pickedProblem) }}
                </div>
              </div>
            </div>
          </div>

          <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
              :disabled="!canPick"
              @click="pickRandomProblem"
            >
              <LoaderCircle v-if="isPicking" class="h-4 w-4 animate-spin" />
              <Shuffle v-else class="h-4 w-4" />
              {{ text('랜덤 문제 뽑기', 'Pick random problem') }}
            </button>
            <NuxtLink
              v-if="loaded && !user"
              :to="`/login?redirect=${encodeURIComponent('/problems/random')}`"
              class="ui-button ui-button-outline ui-button-size-default w-full sm:w-auto"
            >
              {{ text('로그인', 'Log in') }}
            </NuxtLink>
          </div>
        </div>
      </section>
    </main>
  </div>
</template>

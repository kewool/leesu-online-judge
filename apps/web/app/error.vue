<script setup lang="ts">
import type { NuxtError } from '#app'
import { AlertTriangle, Home, RotateCcw } from 'lucide-vue-next'

const props = defineProps<{
  error: NuxtError
}>()

const route = useRoute()
const { text } = useLocale()

const statusCode = computed(() => {
  const raw = props.error?.statusCode
  return typeof raw === 'number' && raw > 0 ? raw : 500
})

const titleText = computed(() =>
  statusCode.value === 404
    ? text('페이지를 찾을 수 없습니다.', 'Page not found.')
    : text('페이지를 불러오지 못했습니다.', 'Unable to load the page.'),
)

const descriptionText = computed(() => {
  const statusMessage = props.error?.statusMessage?.trim()
  const message = props.error?.message?.trim()

  if (statusMessage) {
    return statusMessage
  }

  if (message) {
    return message
  }

  return text(
    '일시적인 오류일 수 있습니다. 잠시 후 다시 시도해 주세요.',
    'This may be a temporary error. Please try again in a moment.',
  )
})

async function retryPage() {
  await clearError({
    redirect: route.fullPath,
  })
}

async function goHome() {
  await clearError({
    redirect: '/',
  })
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <div class="mx-auto flex min-h-[calc(100vh-57px)] max-w-7xl flex-col">
      <main class="flex flex-1 items-center px-4 py-12">
        <section class="mx-auto w-full max-w-2xl border border-border bg-card p-8 text-center text-card-foreground shadow-sm">
          <div class="mb-5 inline-flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle class="h-7 w-7" />
          </div>

          <div class="mb-2 text-sm font-medium text-muted-foreground">
            {{ text('오류 코드', 'Error code') }} {{ statusCode }}
          </div>
          <h1 class="mb-3 text-2xl font-bold sm:text-3xl">
            {{ titleText }}
          </h1>
          <p class="mx-auto mb-8 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
            {{ descriptionText }}
          </p>

          <div class="flex flex-col justify-center gap-3 sm:flex-row">
            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-default"
              @click="retryPage"
            >
              <RotateCcw class="h-4 w-4" />
              {{ text('다시 시도', 'Retry') }}
            </button>
            <button
              type="button"
              class="ui-button ui-button-outline ui-button-size-default"
              @click="goHome"
            >
              <Home class="h-4 w-4" />
              {{ text('홈으로 이동', 'Go home') }}
            </button>
          </div>
        </section>
      </main>

      <AppFooter />
    </div>
  </div>
</template>

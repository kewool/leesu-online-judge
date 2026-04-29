<script setup lang="ts">
const props = defineProps<{
  siteKey: string
  token?: string
}>()

const emit = defineEmits<{
  'update:token': [value: string]
}>()

const { isDark } = useTheme()
const container = ref<HTMLDivElement | null>(null)
const widgetId = ref<string | number | null>(null)

declare global {
  interface Window {
    turnstile?: {
      render: (element: Element, options: Record<string, unknown>) => string | number
      reset: (widgetId?: string | number) => void
      remove: (widgetId: string | number) => void
    }
    __ojTurnstileScriptPromise?: Promise<void>
  }
}

function loadTurnstileScript() {
  if (window.turnstile) {
    return Promise.resolve()
  }

  if (window.__ojTurnstileScriptPromise) {
    return window.__ojTurnstileScriptPromise
  }

  window.__ojTurnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-oj-turnstile="true"]',
    )

    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error('Failed to load Turnstile.')), {
        once: true,
      })
      return
    }

    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.defer = true
    script.dataset.ojTurnstile = 'true'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Failed to load Turnstile.'))
    document.head.appendChild(script)
  })

  return window.__ojTurnstileScriptPromise
}

async function renderWidget() {
  if (!props.siteKey || !container.value) {
    return
  }

  await loadTurnstileScript()

  if (!window.turnstile || !container.value) {
    return
  }

  if (widgetId.value !== null) {
    window.turnstile.remove(widgetId.value)
    widgetId.value = null
  }

  container.value.innerHTML = ''
  widgetId.value = window.turnstile.render(container.value, {
    sitekey: props.siteKey,
    theme: isDark.value ? 'dark' : 'light',
    callback: (token: string) => emit('update:token', token),
    'expired-callback': () => emit('update:token', ''),
    'error-callback': () => emit('update:token', ''),
  })
}

function reset() {
  emit('update:token', '')
  if (window.turnstile && widgetId.value !== null) {
    window.turnstile.reset(widgetId.value)
  }
}

defineExpose({ reset })

onMounted(() => {
  void renderWidget()
})

watch(
  () => props.siteKey,
  async () => {
    await nextTick()
    void renderWidget()
  },
)

watch(isDark, async () => {
  await nextTick()
  void renderWidget()
})

onBeforeUnmount(() => {
  if (window.turnstile && widgetId.value !== null) {
    window.turnstile.remove(widgetId.value)
  }
})
</script>

<template>
  <div ref="container" class="min-h-[65px]" />
</template>

const CHUNK_RECOVERY_KEY = 'oj-chunk-recovery-reloaded'

function getErrorMessage(error: unknown) {
  if (typeof error === 'string') {
    return error
  }

  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string') {
      return message
    }
  }

  return ''
}

function isChunkLoadFailure(error: unknown) {
  const message = getErrorMessage(error)
  return (
    message.includes('Failed to fetch dynamically imported module') ||
    message.includes('Importing a module script failed') ||
    message.includes('error loading dynamically imported module') ||
    message.includes('Unable to preload CSS')
  )
}

function reloadOnceForChunkFailure(targetPath?: string) {
  if (sessionStorage.getItem(CHUNK_RECOVERY_KEY) === '1') {
    return
  }

  sessionStorage.setItem(CHUNK_RECOVERY_KEY, '1')

  if (targetPath && targetPath.startsWith('/')) {
    window.location.assign(targetPath)
    return
  }

  window.location.reload()
}

export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter()

  const clearRecoveryFlag = () => {
    sessionStorage.removeItem(CHUNK_RECOVERY_KEY)
  }

  const handleErrorEvent = (event: ErrorEvent) => {
    if (isChunkLoadFailure(event.error ?? event.message)) {
      reloadOnceForChunkFailure()
    }
  }

  const handleRejectionEvent = (event: PromiseRejectionEvent) => {
    if (isChunkLoadFailure(event.reason)) {
      reloadOnceForChunkFailure()
    }
  }

  window.addEventListener('error', handleErrorEvent)
  window.addEventListener('unhandledrejection', handleRejectionEvent)

  nuxtApp.hook('app:error', (error) => {
    if (isChunkLoadFailure(error)) {
      reloadOnceForChunkFailure()
    }
  })

  router.onError((error, to) => {
    if (isChunkLoadFailure(error)) {
      reloadOnceForChunkFailure(to?.fullPath)
    }
  })

  nuxtApp.hook('page:finish', clearRecoveryFlag)
  nuxtApp.hook('app:mounted', clearRecoveryFlag)
  router.afterEach(clearRecoveryFlag)
})

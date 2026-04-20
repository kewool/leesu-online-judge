type SessionUser = {
  id: string
  handle: string
  email: string
  displayName: string
  avatarUrl: string | null
  role: string
  duelRating: number
  duelWins: number
  duelLosses: number
  duelDraws: number
  solvedCount: number
  acceptedCount: number
  submissionCount: number
  locale: string
  preferredLanguage: string
}

let clientSessionRefreshPromise: Promise<boolean> | null = null

type RequestEventWithSessionRefresh = ReturnType<typeof useRequestEvent> & {
  context: {
    ojSessionRefreshPromise?: Promise<boolean> | null
  }
}

function getRequestEventWithSessionRefresh() {
  return useRequestEvent() as RequestEventWithSessionRefresh | null
}

function getSessionRefreshPromise() {
  if (import.meta.server) {
    const event = getRequestEventWithSessionRefresh()
    return event?.context.ojSessionRefreshPromise ?? null
  }

  return clientSessionRefreshPromise
}

function setSessionRefreshPromise(promise: Promise<boolean> | null) {
  if (import.meta.server) {
    const event = getRequestEventWithSessionRefresh()
    if (event) {
      event.context.ojSessionRefreshPromise = promise
    }
    return
  }

  clientSessionRefreshPromise = promise
}

function getSessionErrorStatus(error: any) {
  const responseStatus = error?.response?.status
  if (typeof responseStatus === 'number') {
    return responseStatus
  }

  const statusCode = error?.statusCode ?? error?.status
  if (typeof statusCode === 'number') {
    return statusCode
  }

  return null
}

function isTransientSessionError(error: any) {
  const status = getSessionErrorStatus(error)
  if (typeof status === 'number') {
    return status >= 500 && status < 600
  }

  return true
}

function shouldClearSession(error: any) {
  const status = getSessionErrorStatus(error)
  return status === 401 || status === 403
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function retrySessionRequest<T>(
  action: () => Promise<T>,
  attempts = 3,
) {
  let lastError: unknown

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await action()
    } catch (error) {
      lastError = error

      if (!isTransientSessionError(error) || attempt === attempts) {
        throw error
      }

      await delay(250 * attempt)
    }
  }

  throw lastError
}

export function useSession() {
  const user = useState<SessionUser | null>('session-user', () => null)
  const loading = useState<boolean>('session-loading', () => false)
  const refreshing = useState<boolean>('session-refreshing', () => false)
  const loaded = useState<boolean>('session-loaded', () => false)
  const { setLocale } = useLocale()

  async function refreshSession() {
    const existing = getSessionRefreshPromise()
    if (existing) {
      return existing
    }

    let promise!: Promise<boolean>
    promise = (async () => {
      refreshing.value = true

      try {
        const refreshed = await retrySessionRequest(() =>
          refreshAccessToken(),
        )

        if (!refreshed.accessToken) {
          user.value = null
          loaded.value = true
          return false
        }

        const response = await retrySessionRequest(() =>
          useApi<{ user: SessionUser }>('/auth/me'),
        )
        user.value = response.user
        loaded.value = true
        setLocale(response.user.locale)
        return true
      } catch (error: any) {
        clearAccessToken()
        if (shouldClearSession(error)) {
          user.value = null
          loaded.value = true
        }
        return false
      } finally {
        refreshing.value = false
        if (getSessionRefreshPromise() === promise) {
          setSessionRefreshPromise(null)
        }
      }
    })()

    setSessionRefreshPromise(promise)
    return promise
  }

  async function fetchMe(options?: { force?: boolean }) {
    if (!options?.force && loaded.value) {
      return user.value
    }

    if (loading.value) {
      while (loading.value) {
        await delay(25)
      }
      return user.value
    }

    loading.value = true
    try {
      if (!loaded.value || options?.force) {
        const refreshed = await refreshSession()
        if (refreshed) {
          return user.value
        }
      }

      const response = await retrySessionRequest(() =>
        useApi<{ user: SessionUser }>('/auth/me'),
      )
      user.value = response.user
      loaded.value = true
      setLocale(response.user.locale)
    } catch (error: any) {
      if (getSessionErrorStatus(error) === 401) {
        const refreshed = await refreshSession()
        if (refreshed) {
          return user.value
        }
      }

      if (shouldClearSession(error)) {
        user.value = null
        loaded.value = true
      }
    } finally {
      loading.value = false
    }

    return user.value
  }

  async function login(payload: {
    handleOrEmail: string
    password: string
    rememberMe?: boolean
  }) {
    const response = await useApiWithForwardedCookies<{ user: SessionUser; accessToken: string }>('/auth/login', {
      method: 'POST',
      body: payload,
    })
    setAccessToken(response.accessToken)
    user.value = response.user
    loaded.value = true
    setLocale(response.user.locale)
    return response
  }

  async function register(payload: {
    handle: string
    email: string
    password: string
    displayName?: string
    locale?: string
  }) {
    const response = await useApiWithForwardedCookies<{ user: SessionUser; accessToken: string }>('/auth/register', {
      method: 'POST',
      body: payload,
    })
    setAccessToken(response.accessToken)
    user.value = response.user
    loaded.value = true
    setLocale(response.user.locale)
    return response
  }

  async function logout() {
    await useApiWithForwardedCookies('/auth/logout', { method: 'POST' })
    clearAccessToken()
    user.value = null
    loaded.value = true
    await navigateTo('/login')
  }

  return {
    user,
    loading,
    refreshing,
    loaded,
    fetchMe,
    refreshSession,
    login,
    logout,
    register,
  }
}

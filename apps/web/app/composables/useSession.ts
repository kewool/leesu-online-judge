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

const TRANSIENT_SESSION_STATUSES = new Set([502, 503, 504])

function isTransientSessionError(error: any) {
  const status = error?.response?.status
  if (typeof status === 'number') {
    return TRANSIENT_SESSION_STATUSES.has(status)
  }

  return true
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
  const { setLocale } = useLocale()

  async function refreshSession() {
    if (refreshing.value) {
      return false
    }

    refreshing.value = true

    try {
      const response = await retrySessionRequest(() =>
        useApiRaw<{ user: SessionUser }>('/auth/refresh', {
          method: 'POST',
        }),
      )
      user.value = response._data.user
      setLocale(response._data.user.locale)
      return true
    } catch (error: any) {
      if (!isTransientSessionError(error)) {
        user.value = null
      }
      return false
    } finally {
      refreshing.value = false
    }
  }

  async function fetchMe() {
    if (loading.value) return
    loading.value = true
    try {
      const response = await retrySessionRequest(() =>
        useApi<{ user: SessionUser }>('/auth/me'),
      )
      user.value = response.user
      setLocale(response.user.locale)
    } catch (error: any) {
      if (error?.response?.status === 401) {
        const refreshed = await refreshSession()
        if (refreshed) {
          return
        }
      }

      if (!isTransientSessionError(error)) {
        user.value = null
      }
    } finally {
      loading.value = false
    }
  }

  async function login(payload: { handleOrEmail: string; password: string }) {
    const response = await useApiWithForwardedCookies<{ user: SessionUser }>('/auth/login', {
      method: 'POST',
      body: payload,
    })
    user.value = response.user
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
    const response = await useApiWithForwardedCookies<{ user: SessionUser }>('/auth/register', {
      method: 'POST',
      body: payload,
    })
    user.value = response.user
    setLocale(response.user.locale)
    return response
  }

  async function logout() {
    await useApiWithForwardedCookies('/auth/logout', { method: 'POST' })
    user.value = null
    await navigateTo('/login')
  }

  return {
    user,
    loading,
    refreshing,
    fetchMe,
    refreshSession,
    login,
    logout,
    register,
  }
}

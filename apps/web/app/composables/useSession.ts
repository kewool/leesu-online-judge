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

export function useSession() {
  const user = useState<SessionUser | null>('session-user', () => null)
  const loading = useState<boolean>('session-loading', () => false)
  const { setLocale } = useLocale()

  async function fetchMe() {
    if (loading.value) return
    loading.value = true
    try {
      const response = await useApi<{ user: SessionUser }>('/auth/me')
      user.value = response.user
      setLocale(response.user.locale)
    } catch {
      user.value = null
    } finally {
      loading.value = false
    }
  }

  async function login(payload: { handleOrEmail: string; password: string }) {
    const response = await useApi<{ user: SessionUser }>('/auth/login', {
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
    const response = await useApi<{ user: SessionUser }>('/auth/register', {
      method: 'POST',
      body: payload,
    })
    user.value = response.user
    setLocale(response.user.locale)
    return response
  }

  async function logout() {
    await useApi('/auth/logout', { method: 'POST' })
    user.value = null
    await navigateTo('/login')
  }

  return {
    user,
    loading,
    fetchMe,
    login,
    logout,
    register,
  }
}

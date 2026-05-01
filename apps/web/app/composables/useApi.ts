import { appendResponseHeader } from 'h3'

let clientAccessToken: string | null = null
let clientRefreshRequestPromise: Promise<{ accessToken: string }> | null = null

type RawFetchResponse<T> = Awaited<ReturnType<typeof $fetch.raw<T>>>

type RequestEventWithAccessToken = ReturnType<typeof useRequestEvent> & {
  context: {
    ojAccessToken?: string
    ojAccessTokenRefreshPromise?: Promise<{ accessToken: string }> | null
  }
}

function getRequestEventWithAccessToken() {
  return useRequestEvent() as RequestEventWithAccessToken | null
}

function getStoredAccessToken() {
  if (import.meta.server) {
    const event = getRequestEventWithAccessToken()
    return event?.context.ojAccessToken ?? null
  }

  return clientAccessToken
}

function decodeBase64Url(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    '=',
  )

  if (import.meta.server) {
    return Buffer.from(padded, 'base64').toString('utf8')
  }

  const binary = window.atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function isAccessTokenExpiring(token: string, skewSeconds = 30) {
  try {
    const payload = JSON.parse(decodeBase64Url(token.split('.')[1] ?? '')) as {
      exp?: unknown
    }
    return (
      typeof payload.exp !== 'number' ||
      payload.exp * 1000 <= Date.now() + skewSeconds * 1000
    )
  } catch {
    return true
  }
}

function getRefreshRequestPromise() {
  if (import.meta.server) {
    const event = getRequestEventWithAccessToken()
    return event?.context.ojAccessTokenRefreshPromise ?? null
  }

  return clientRefreshRequestPromise
}

function setRefreshRequestPromise(promise: Promise<{ accessToken: string }> | null) {
  if (import.meta.server) {
    const event = getRequestEventWithAccessToken()
    if (event) {
      event.context.ojAccessTokenRefreshPromise = promise
    }
    return
  }

  clientRefreshRequestPromise = promise
}

export function setAccessToken(token: string | null | undefined) {
  if (import.meta.server) {
    const event = getRequestEventWithAccessToken()
    if (event) {
      if (token) {
        event.context.ojAccessToken = token
      } else {
        delete event.context.ojAccessToken
      }
    }
    return
  }

  clientAccessToken = token ?? null
}

export function clearAccessToken() {
  setAccessToken(null)
}

export function getAccessToken() {
  return getStoredAccessToken()
}

function buildApiRequestOptions<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  const config = useRuntimeConfig()
  const { locale } = useLocale()
  const baseUrl = import.meta.server
    ? config.apiInternalBaseUrl
    : resolveClientApiBaseUrl(config.public.apiBaseUrl)
  const headers = new Headers(options.headers as HeadersInit | undefined)
  const accessToken = getStoredAccessToken()

  if (import.meta.server) {
    const requestHeaders = useRequestHeaders(['cookie'])

    if (requestHeaders.cookie && !headers.has('cookie')) {
      headers.set('cookie', requestHeaders.cookie)
    }
  }

  if (accessToken && !headers.has('authorization')) {
    headers.set('authorization', `Bearer ${accessToken}`)
  }

  if (!headers.has('accept-language')) {
    headers.set('accept-language', locale.value)
  }

  return {
    url: `${baseUrl}${path}`,
    options: {
      ...options,
      credentials: 'include' as const,
      headers,
    },
  }
}

function resolveClientApiBaseUrl(configuredBaseUrl: string) {
  if (import.meta.server) {
    return configuredBaseUrl
  }

  try {
    const apiUrl = new URL(configuredBaseUrl)
    const pageHost = window.location.hostname
    const isLocalApi = apiUrl.hostname === 'localhost' || apiUrl.hostname === '127.0.0.1'
    const isLocalPage = pageHost === 'localhost' || pageHost === '127.0.0.1'

    if (isLocalApi && isLocalPage && apiUrl.hostname !== pageHost) {
      apiUrl.hostname = pageHost
      return apiUrl.toString().replace(/\/$/, '')
    }
  } catch {
    return configuredBaseUrl
  }

  return configuredBaseUrl
}

function hasRefreshCookie() {
  if (!import.meta.server) {
    return false
  }

  const cookieHeader = useRequestHeaders(['cookie']).cookie ?? ''
  return cookieHeader.includes('oj_refresh=')
}

function getClientSessionSnapshot() {
  return {
    user: useState<any | null>('session-user', () => null),
    loaded: useState<boolean>('session-loaded', () => false),
  }
}

function shouldClearClientSessionFromRefreshError(error: any) {
  const status = error?.response?.status ?? error?.statusCode ?? error?.status
  return status === 401 || status === 403
}

async function ensureClientAccessToken(path: string) {
  if (import.meta.server || path.startsWith('/auth/')) {
    return
  }

  const token = getStoredAccessToken()
  if (token && !isAccessTokenExpiring(token)) {
    return
  }

  const session = getClientSessionSnapshot()
  if (!session.user.value) {
    return
  }

  try {
    await refreshAccessToken()
  } catch (error: any) {
    if (shouldClearClientSessionFromRefreshError(error)) {
      session.user.value = null
      session.loaded.value = true
      clearAccessToken()
    }
  }
}

async function ensureServerAccessToken() {
  if (!import.meta.server) {
    return
  }

  const event = getRequestEventWithAccessToken()
  if (!event?.context || !hasRefreshCookie()) {
    return
  }

  if (
    event.context.ojAccessToken &&
    !isAccessTokenExpiring(event.context.ojAccessToken)
  ) {
    return
  }

  try {
    await refreshAccessToken()
  } catch {
    // Public SSR requests may continue as anonymous when refresh is unavailable.
  }
}

function forwardSetCookieHeaders(response: { headers: Headers }) {
  if (!import.meta.server) {
    return
  }

  const event = useRequestEvent()
  if (!event) {
    return
  }

  const getSetCookie = (response.headers as Headers & {
    getSetCookie?: () => string[]
  }).getSetCookie

  const values =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(response.headers)
      : [response.headers.get('set-cookie')].filter((value): value is string => !!value)

  for (const value of values) {
    appendResponseHeader(event, 'set-cookie', value)
  }
}

function shouldRetryWithRefresh(path: string, error: any, attemptedRefresh: boolean) {
  if (attemptedRefresh) {
    return false
  }

  if (path.startsWith('/auth/')) {
    return false
  }

  const status = error?.response?.status ?? error?.statusCode ?? error?.status
  return status === 401
}

export async function refreshAccessToken() {
  const existing = getRefreshRequestPromise()
  if (existing) {
    return existing
  }

  let promise!: Promise<{ accessToken: string }>
  promise = (async () => {
    const request = buildApiRequestOptions('/auth/refresh', {
      method: 'POST',
    })

    const response = await $fetch.raw<{ accessToken: string }>(
      request.url,
      request.options,
    )
    forwardSetCookieHeaders(response)
    setAccessToken(response._data.accessToken)
    return response._data
  })().finally(() => {
    if (getRefreshRequestPromise() === promise) {
      setRefreshRequestPromise(null)
    }
  })

  setRefreshRequestPromise(promise)
  return promise
}

async function performApiRequest<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
  attemptedRefresh = false,
): Promise<T> {
  if (import.meta.server && !path.startsWith('/auth/')) {
    await ensureServerAccessToken()
  } else {
    await ensureClientAccessToken(path)
  }

  const request = buildApiRequestOptions(path, options)

  try {
    return await $fetch<T>(request.url, request.options)
  } catch (error: any) {
    if (!shouldRetryWithRefresh(path, error, attemptedRefresh)) {
      throw error
    }

    try {
      await refreshAccessToken()
    } catch {
      clearAccessToken()
      throw error
    }

    return performApiRequest<T>(path, options, true)
  }
}

async function performApiRawRequest<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
  attemptedRefresh = false,
): Promise<RawFetchResponse<T>> {
  if (import.meta.server && !path.startsWith('/auth/')) {
    await ensureServerAccessToken()
  } else {
    await ensureClientAccessToken(path)
  }

  const request = buildApiRequestOptions(path, options)

  try {
    const response = await $fetch.raw<T>(request.url, request.options)
    forwardSetCookieHeaders(response)
    return response
  } catch (error: any) {
    if (!shouldRetryWithRefresh(path, error, attemptedRefresh)) {
      throw error
    }

    try {
      await refreshAccessToken()
    } catch {
      clearAccessToken()
      throw error
    }

    return performApiRawRequest<T>(path, options, true)
  }
}

export function useApi<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  return performApiRequest<T>(path, options)
}

export function useApiRaw<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  return performApiRawRequest<T>(path, options)
}

export async function useApiWithForwardedCookies<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  const response = await useApiRaw<T>(path, options)
  return response._data
}

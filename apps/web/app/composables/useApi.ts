import { appendResponseHeader } from 'h3'

let clientAccessToken: string | null = null
let refreshRequestPromise: Promise<{ accessToken: string }> | null = null

type RawFetchResponse<T> = Awaited<ReturnType<typeof $fetch.raw<T>>>

type RequestEventWithAccessToken = ReturnType<typeof useRequestEvent> & {
  context: {
    ojAccessToken?: string
    ojAccessTokenRefreshPromise?: Promise<{ accessToken: string } | null>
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
    : config.public.apiBaseUrl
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

function hasRefreshCookie() {
  if (!import.meta.server) {
    return false
  }

  const cookieHeader = useRequestHeaders(['cookie']).cookie ?? ''
  return cookieHeader.includes('oj_refresh=')
}

async function ensureServerAccessToken() {
  if (!import.meta.server) {
    return
  }

  const event = getRequestEventWithAccessToken()
  if (!event?.context || event.context.ojAccessToken || !hasRefreshCookie()) {
    return
  }

  if (!event.context.ojAccessTokenRefreshPromise) {
    event.context.ojAccessTokenRefreshPromise = refreshAccessToken().catch(
      () => null,
    )
  }

  try {
    await event.context.ojAccessTokenRefreshPromise
  } finally {
    delete event.context.ojAccessTokenRefreshPromise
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
  if (!refreshRequestPromise) {
    const request = buildApiRequestOptions('/auth/refresh', {
      method: 'POST',
    })

    refreshRequestPromise = $fetch
      .raw<{ accessToken: string }>(request.url, request.options)
      .then((response) => {
        forwardSetCookieHeaders(response)
        setAccessToken(response._data.accessToken)
        return response._data
      })
      .finally(() => {
        refreshRequestPromise = null
      })
  }

  return refreshRequestPromise
}

async function performApiRequest<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
  attemptedRefresh = false,
): Promise<T> {
  if (import.meta.server && !path.startsWith('/auth/')) {
    await ensureServerAccessToken()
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

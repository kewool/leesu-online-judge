import { appendResponseHeader } from 'h3'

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

  if (import.meta.server) {
    const requestHeaders = useRequestHeaders(['cookie'])

    if (requestHeaders.cookie && !headers.has('cookie')) {
      headers.set('cookie', requestHeaders.cookie)
    }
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

async function performRefresh() {
  const request = buildApiRequestOptions('/auth/refresh', {
    method: 'POST',
  })
  const response = await $fetch.raw<{ user: unknown }>(request.url, request.options)
  forwardSetCookieHeaders(response)
  return response
}

async function performApiRequest<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
  raw = false,
  attemptedRefresh = false,
) {
  const request = buildApiRequestOptions(path, options)

  try {
    if (raw) {
      const response = await $fetch.raw<T>(request.url, request.options)
      forwardSetCookieHeaders(response)
      return response
    }

    return await $fetch<T>(request.url, request.options)
  } catch (error: any) {
    if (!shouldRetryWithRefresh(path, error, attemptedRefresh)) {
      throw error
    }

    try {
      await performRefresh()
    } catch {
      throw error
    }

    return performApiRequest<T>(path, options, raw, true)
  }
}

export function useApi<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  return performApiRequest<T>(path, options, false) as Promise<T>
}

export async function useApiRaw<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  return performApiRequest<T>(path, options, true) as Promise<Awaited<ReturnType<typeof $fetch.raw<T>>>>
}

export async function useApiWithForwardedCookies<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  const response = await useApiRaw<T>(path, options)

  return response._data
}

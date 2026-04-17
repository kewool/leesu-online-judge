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

export function useApi<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  const request = buildApiRequestOptions(path, options)

  return $fetch<T>(request.url, request.options)
}

export async function useApiRaw<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  const request = buildApiRequestOptions(path, options)
  const response = await $fetch.raw<T>(request.url, request.options)

  forwardSetCookieHeaders(response)

  return response
}

export async function useApiWithForwardedCookies<T>(
  path: string,
  options: Parameters<typeof $fetch<T>>[1] = {},
) {
  const response = await useApiRaw<T>(path, options)

  return response._data
}

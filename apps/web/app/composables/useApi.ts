export function useApi<T>(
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

  return $fetch<T>(`${baseUrl}${path}`, {
    ...options,
    credentials: 'include',
    headers,
  })
}

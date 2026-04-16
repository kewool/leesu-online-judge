export const SUPPORTED_LOCALES = ['ko', 'en'] as const

export type AppLocale = (typeof SUPPORTED_LOCALES)[number]

type LocaleText<T = string> = Record<AppLocale, T>

const DEFAULT_LOCALE: AppLocale = 'ko'
const LOCALE_COOKIE_KEY = 'oj_locale'

function normalizeLocale(value?: string | null): AppLocale {
  const candidate = String(value ?? '')
    .trim()
    .toLowerCase()

  if (candidate.startsWith('en')) {
    return 'en'
  }

  return DEFAULT_LOCALE
}

function detectInitialLocale(cookieValue?: string | null): AppLocale {
  if (cookieValue) {
    return normalizeLocale(cookieValue)
  }

  if (import.meta.server) {
    const headers = useRequestHeaders(['accept-language'])
    return normalizeLocale(headers['accept-language'])
  }

  if (import.meta.client) {
    return normalizeLocale(window.navigator.language)
  }

  return DEFAULT_LOCALE
}

function formatText(template: string, params?: Record<string, string | number>) {
  if (!params) {
    return template
  }

  return Object.entries(params).reduce((message, [key, value]) => {
    return message.replaceAll(`{${key}}`, String(value))
  }, template)
}

export function useLocale() {
  const cookie = useCookie<string | null>(LOCALE_COOKIE_KEY, {
    sameSite: 'lax',
  })

  const locale = useState<AppLocale>('app-locale', () => detectInitialLocale(cookie.value))

  function setLocale(value?: string | null) {
    const next = normalizeLocale(value)
    locale.value = next
    cookie.value = next
  }

  function pick<T>(text: LocaleText<T>) {
    return text[locale.value] ?? text[DEFAULT_LOCALE]
  }

  function text(ko: string, en: string, params?: Record<string, string | number>) {
    return formatText(pick({ ko, en }), params)
  }

  return {
    locale,
    setLocale,
    pick,
    text,
    normalizeLocale,
    localeOptions: [
      { value: 'ko' as const, label: '한국어' },
      { value: 'en' as const, label: 'English' },
    ],
  }
}

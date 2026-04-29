type ThemePreference = 'light' | 'dark' | 'system'

const THEME_STORAGE_KEY = 'loj-theme'

function resolveSystemDark() {
  return (
    import.meta.client &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
  )
}

function applyThemeClass(isDark: boolean) {
  if (!import.meta.client) {
    return
  }

  document.documentElement.classList.toggle('dark', isDark)
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light'
}

function normalizeThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
    ? value
    : 'system'
}

export function useTheme() {
  const themePreference = useState<ThemePreference>(
    'theme-preference',
    () => 'system',
  )
  const systemDark = useState<boolean>('theme-system-dark', () => false)
  const initialized = useState<boolean>('theme-initialized', () => false)

  const isDark = computed(() =>
    themePreference.value === 'system'
      ? systemDark.value
      : themePreference.value === 'dark',
  )

  function setThemePreference(preference: ThemePreference) {
    themePreference.value = preference

    if (import.meta.client) {
      localStorage.setItem(THEME_STORAGE_KEY, preference)
      applyThemeClass(isDark.value)
    }
  }

  function toggleTheme() {
    setThemePreference(isDark.value ? 'light' : 'dark')
  }

  function initTheme() {
    if (!import.meta.client || initialized.value) {
      return
    }

    themePreference.value = normalizeThemePreference(
      localStorage.getItem(THEME_STORAGE_KEY),
    )
    systemDark.value = resolveSystemDark()
    applyThemeClass(isDark.value)
    initialized.value = true

    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    media?.addEventListener('change', (event) => {
      systemDark.value = event.matches
      if (themePreference.value === 'system') {
        applyThemeClass(event.matches)
      }
    })
  }

  watch(isDark, (value) => applyThemeClass(value))

  return {
    themePreference,
    isDark,
    initTheme,
    setThemePreference,
    toggleTheme,
  }
}

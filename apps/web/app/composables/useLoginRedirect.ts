export function normalizeLoginRedirect(target: unknown) {
  if (typeof target !== 'string' || target.length === 0) {
    return '/'
  }

  if (!target.startsWith('/') || target.startsWith('//')) {
    return '/'
  }

  if (target === '/login' || target.startsWith('/login?')) {
    return '/'
  }

  return target
}

export function buildLoginRedirectPath(target?: string | null) {
  const normalized = normalizeLoginRedirect(target ?? useRoute().fullPath)
  return `/login?redirect=${encodeURIComponent(normalized)}`
}

export async function navigateToLoginRedirect(target?: string | null) {
  return navigateTo(buildLoginRedirectPath(target ?? useRoute().fullPath))
}

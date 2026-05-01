const PROTECTED_ROUTE_PATTERNS = [
  /^\/settings$/,
  /^\/profile\/edit$/,
  /^\/board\/new$/,
  /^\/board\/[^/]+\/edit$/,
  /^\/problems\/mine$/,
  /^\/problems\/new$/,
  /^\/problems\/\d+\/edit$/,
  /^\/problems\/\d+\/judge-data$/,
  /^\/problems\/\d+\/submit$/,
  /^\/groups\/create$/,
  /^\/ai-ml\/problems\/\d+\/edit$/,
  /^\/ai-ml\/problems\/\d+\/judge-data$/,
  /^\/ai-ml\/problems\/\d+\/submit$/,
  /^\/submissions\/[^/]+$/,
  /^\/admin(?:\/.*)?$/,
  /^\/duels(?:\/.*)?$/,
  /^\/workbooks\/new$/,
  /^\/workbooks\/\d+\/edit$/,
]

export default defineNuxtRouteMiddleware(async (to) => {
  if (!PROTECTED_ROUTE_PATTERNS.some((pattern) => pattern.test(to.path))) {
    return
  }

  const { user, fetchMe } = useSession()
  await fetchMe()

  if (user.value) {
    return
  }

  return navigateTo(buildLoginRedirectPath(to.fullPath))
})

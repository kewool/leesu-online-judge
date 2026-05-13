const ALGORITHM_PROBLEM_DETAIL_PATTERN = /^\/problems\/(\d+)$/
const AI_ML_PROBLEM_DETAIL_PATTERN = /^\/ai-ml\/problems\/(\d+)$/
const PROBLEM_AREA_PATTERNS = [
  /^\/problems\/\d+(?:\/|$)/,
  /^\/ai-ml\/problems\/\d+(?:\/|$)/,
]

export default defineNuxtRouteMiddleware((to, from) => {
  const algorithmMatch = ALGORITHM_PROBLEM_DETAIL_PATTERN.exec(to.path)
  const aiMlMatch = AI_ML_PROBLEM_DETAIL_PATTERN.exec(to.path)
  const displayNumber = algorithmMatch?.[1] ?? aiMlMatch?.[1]

  if (!displayNumber || !from.fullPath || from.fullPath === to.fullPath) {
    return
  }

  if (PROBLEM_AREA_PATTERNS.some((pattern) => pattern.test(from.path))) {
    return
  }

  sessionStorage.setItem(
    getProblemReturnStorageKey(aiMlMatch ? 'AI_ML' : 'ALGORITHM', displayNumber),
    from.fullPath,
  )
})

type ProblemNavigationTarget = {
  number: number
  track?: string | null
  trackNumber?: number | null
}

export function getProblemReturnStorageKey(track: string | null | undefined, displayNumber: string | number) {
  return `loj:problem-return:${track === 'AI_ML' ? 'AI_ML' : 'ALGORITHM'}:${displayNumber}`
}

export function useProblemNavigation() {
  const route = useRoute()

  function getProblemDisplayNumber(problem: ProblemNavigationTarget) {
    return problem.trackNumber ?? problem.number
  }

  function getProblemPath(problem: ProblemNavigationTarget, suffix = '') {
    const displayNumber = getProblemDisplayNumber(problem)
    const basePath =
      problem.track === 'AI_ML'
        ? `/ai-ml/problems/${displayNumber}`
        : `/problems/${displayNumber}`

    return `${basePath}${suffix}`
  }

  function rememberProblemReturn(problem: ProblemNavigationTarget, returnPath = route.fullPath) {
    if (!import.meta.client) return
    if (!returnPath.startsWith('/') || returnPath.startsWith('//')) return

    sessionStorage.setItem(
      getProblemReturnStorageKey(problem.track, getProblemDisplayNumber(problem)),
      returnPath,
    )
  }

  return {
    getProblemDisplayNumber,
    getProblemPath,
    rememberProblemReturn,
  }
}

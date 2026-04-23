type ProblemNavigationTarget = {
  number: number
  track?: string | null
  trackNumber?: number | null
}

export function useProblemNavigation() {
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

  return {
    getProblemDisplayNumber,
    getProblemPath,
  }
}

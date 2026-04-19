export function shouldHideJudgeMetrics(verdict?: string | null) {
  return verdict === 'TIME_LIMIT_EXCEEDED'
}

export function formatRuntimeMs(runtimeMs?: number | null, verdict?: string | null) {
  if (shouldHideJudgeMetrics(verdict)) {
    return '-'
  }

  return runtimeMs == null ? '-' : `${runtimeMs}ms`
}

export function formatMemoryKb(memoryKb?: number | null, verdict?: string | null) {
  if (memoryKb == null || shouldHideJudgeMetrics(verdict)) {
    return '-'
  }

  if (memoryKb < 1024) {
    return `${memoryKb}KB`
  }

  return `${Math.round(memoryKb / 1024)}MB`
}

export function formatRuntimeMs(runtimeMs?: number | null) {
  return runtimeMs == null ? '-' : `${runtimeMs}ms`
}

export function formatMemoryKb(memoryKb?: number | null) {
  if (memoryKb == null) {
    return '-'
  }

  if (memoryKb < 1024) {
    return `${memoryKb}KB`
  }

  return `${Math.round(memoryKb / 1024)}MB`
}

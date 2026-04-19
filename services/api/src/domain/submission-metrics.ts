const HIDDEN_METRIC_VERDICTS = new Set(['TIME_LIMIT_EXCEEDED']);

export function shouldHideSubmissionMetrics(verdict?: string | null) {
  return verdict != null && HIDDEN_METRIC_VERDICTS.has(verdict);
}

export function serializeSubmissionRuntimeMs(
  runtimeMs: number | null,
  verdict?: string | null,
) {
  return shouldHideSubmissionMetrics(verdict) ? null : runtimeMs;
}

export function serializeSubmissionMemoryKb(
  memoryKb: number | null,
  verdict?: string | null,
) {
  return shouldHideSubmissionMetrics(verdict) ? null : memoryKb;
}

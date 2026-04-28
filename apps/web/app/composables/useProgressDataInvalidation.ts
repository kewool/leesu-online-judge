const PENDING_SUBMISSION_STATES = new Set(["PENDING", "QUEUED", "RUNNING"]);

const PROGRESS_DATA_KEY_PREFIXES = [
  "home-problems",
  "home-rankings",
  "home-workbooks",
  "problems-page-",
  "my-problems-page-",
  "ai-ml-problems-",
  "category-page-",
  "problem-algorithm-",
  "problem-ai-ml-",
  "workbooks-page-",
  "workbook-",
  "profile-page-",
  "submissions-page-",
  "submission-detail-",
];

const invalidatedSubmissionIds = new Set<string>();
const watchedSubmissionStops = new Map<string, () => void>();
const watchedSubmissionTimeouts = new Map<
  string,
  ReturnType<typeof setTimeout>
>();

function isProgressDataKey(key: string) {
  return PROGRESS_DATA_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function getKnownNuxtDataKeys() {
  const nuxtApp = useNuxtApp();
  const payloadKeys = Object.keys(nuxtApp.payload.data ?? {});
  const activeKeys = Object.keys(
    (nuxtApp as unknown as { _asyncData?: Record<string, unknown> })
      ._asyncData ?? {},
  );

  return Array.from(new Set([...payloadKeys, ...activeKeys]));
}

function getProgressDataKeys() {
  return getKnownNuxtDataKeys().filter(isProgressDataKey);
}

export function clearProgressData() {
  if (!import.meta.client) {
    return;
  }

  const keys = getProgressDataKeys();
  if (keys.length) {
    clearNuxtData(keys);
  }
}

export function isSubmissionTerminal(submission: any) {
  const state = String(submission?.status || submission?.verdict || "");
  return Boolean(
    submission?.id && state && !PENDING_SUBMISSION_STATES.has(state),
  );
}

export async function invalidateProgressData() {
  if (!import.meta.client) {
    return;
  }

  const keys = getProgressDataKeys();
  if (!keys.length) {
    return;
  }

  clearNuxtData(keys);
  await refreshNuxtData(keys);
}

export async function invalidateAfterTerminalSubmission(submission: any) {
  if (!import.meta.client || !isSubmissionTerminal(submission)) {
    return;
  }

  const submissionId = String(submission.id);
  if (invalidatedSubmissionIds.has(submissionId)) {
    return;
  }
  invalidatedSubmissionIds.add(submissionId);

  await Promise.all([
    invalidateProgressData(),
    useSession()
      .refreshSession()
      .catch(() => false),
  ]);
}

function stopSubmissionProgressInvalidationWatch(submissionId: string) {
  watchedSubmissionStops.get(submissionId)?.();
  watchedSubmissionStops.delete(submissionId);

  const timeout = watchedSubmissionTimeouts.get(submissionId);
  if (timeout) {
    clearTimeout(timeout);
    watchedSubmissionTimeouts.delete(submissionId);
  }
}

function handleWatchedSubmissionEvent(payload: any) {
  const submission = payload?.submission;
  if (!isSubmissionTerminal(submission)) {
    return;
  }

  const submissionId = String(submission.id);
  stopSubmissionProgressInvalidationWatch(submissionId);
  void invalidateAfterTerminalSubmission(submission);
}

export function watchSubmissionProgressForInvalidation(submission: any) {
  if (!import.meta.client || !submission?.id) {
    return;
  }

  if (isSubmissionTerminal(submission)) {
    void invalidateAfterTerminalSubmission(submission);
    return;
  }

  const submissionId = String(submission.id);
  if (watchedSubmissionStops.has(submissionId)) {
    return;
  }

  const { connectSse } = useSseStream();
  const stop = connectSse(`/submissions/${submissionId}/events`, {
    "submission.snapshot": handleWatchedSubmissionEvent,
    "submission.progress": handleWatchedSubmissionEvent,
    "submission.finished": handleWatchedSubmissionEvent,
  });
  watchedSubmissionStops.set(submissionId, stop);
  watchedSubmissionTimeouts.set(
    submissionId,
    setTimeout(
      () => stopSubmissionProgressInvalidationWatch(submissionId),
      15 * 60 * 1000,
    ),
  );
}

# Judge Development Plan

This document tracks the next product and code work for the FastRunner-backed judge stack.

Operational deployment, AWS sizing, ECS placement, host hardening, and cost work are intentionally out of scope here. Those belong in the deployment and infrastructure documents.

## Current Baseline

The default standard-problem path is:

1. Platform API stores the submission.
2. Orchestrator builds a FastRunner job for the problem revision and submitted source.
3. FastRunner compiles once, runs all standard testcase cases, and returns aggregate plus per-case results.
4. Orchestrator stores the final submission result and mirrors case progress/detail into judge metadata.

The sandbox and standard execution path are considered ready for normal `STANDARD` problems. The next work should improve correctness recovery, product visibility, and non-standard judging features.

## Priority 1: Rejudge

Goal: allow existing submissions to be judged again without creating a new user submission.

Required behavior:

- Rejudge one submission by id.
- Rejudge all submissions for one problem.
- Preserve the original source, language, author, problem, and submitted timestamp.
- Create a new judge execution attempt and mark it as a rejudge.
- Replace the user-visible verdict, score, runtime, memory, and case results only when the new attempt reaches a terminal state.
- Keep enough attempt history for admin debugging.
- Do not duplicate solved counts, activity, or workbook progress as if the user submitted again.

Suggested data model:

- Add a judge attempt or rejudge attempt record linked to the existing submission.
- Store `attemptNumber`, `triggeredBy`, `reason`, `status`, `startedAt`, `completedAt`, and raw backend job id.
- Keep the current submission row as the user-visible latest result.
- Store previous aggregate result snapshots or keep prior attempts queryable through judge metadata.

API surface:

- `POST /admin/submissions/:id/rejudge`
- `POST /admin/problems/:id/rejudge-submissions`
- Optional later: `POST /admin/rejudge-batches/:id/cancel`

Acceptance criteria:

- Accepted, wrong answer, compile error, TLE, MLE, OLE, and runtime error submissions can all be rejudged.
- If a rejudge attempt fails with `SYSTEM_ERROR`, the previous user-visible result is not destroyed.
- Admin can see that a result came from a rejudge attempt.
- Rejudging a problem with many submissions is queued, not handled in a request thread.

## Priority 2: Judge Failure Details

Goal: make failed judging diagnosable without SSH or container logs.

Required behavior:

- Admin can inspect compile output.
- Admin can inspect stderr preview for runtime errors.
- Admin can inspect checker messages and per-case verdicts.
- Admin can inspect backend/system error messages.
- Normal users only see safe output according to platform policy.

Data to expose:

- `compileOutput`
- `stdoutPreview`
- `stderrPreview`
- `checkerMessage`
- `runnerVersion`
- backend job id
- judge attempt id
- per-case runtime and memory
- system error classification

Acceptance criteria:

- A compile error page/API response shows the compiler output.
- A runtime error page/API response shows a bounded stderr preview for admins.
- A FastRunner internal failure is distinguishable from user code failure.
- Sensitive paths, secrets, and host internals are not exposed to normal users.

## Priority 3: Problem Revision And Testcase Change Handling

Goal: make edits to judge data explicit and safely rejudgeable.

Required behavior:

- Track a judge revision for each problem.
- Increment or replace the revision when testcase input/output, limits, checker policy, scoring, or language constraints change.
- Record the problem judge revision used by each judge attempt.
- Surface submissions judged against an old revision in admin views.
- Provide a rejudge action for all submissions judged against stale revisions.

Suggested fields:

- `problem.judgeRevision`
- `problem.judgeDataHash`
- `submission.judgedProblemRevision`
- `judgeAttempt.problemRevision`
- `judgeAttempt.problemDataHash`

Acceptance criteria:

- Editing statement-only content does not force judge revision changes.
- Editing testcase data or limits does mark existing submissions as stale.
- Rejudge uses the latest judge revision by default.
- Historical attempts remain traceable to the revision they used.

## Priority 4: Verdict And Score Model Cleanup

Goal: keep verdicts, scores, and partial scoring consistent across API, DB, orchestrator, and UI.

Verdict set:

- `ACCEPTED`
- `WRONG_ANSWER`
- `TIME_LIMIT_EXCEEDED`
- `MEMORY_LIMIT_EXCEEDED`
- `OUTPUT_LIMIT_EXCEEDED`
- `RUNTIME_ERROR`
- `COMPILE_ERROR`
- `PRESENTATION_ERROR`
- `SYSTEM_ERROR`
- `CANCELED`

Required behavior:

- Online judge mode may stop at first non-accepted case for speed.
- Contest mode must preserve partial score.
- A partially scored submission still displays the correct non-accepted verdict when needed.
- Runtime and memory display use normalized units: milliseconds and KB for small values.
- `0 ms` and `0 KB` are valid displayed values when measured values round down.

Acceptance criteria:

- The same submission has consistent verdict labels in API, admin UI, user UI, and metadata.
- Partial score is not lost for contest use.
- Non-contest problem pages can still treat partial score as wrong answer if that is the product policy.

## Priority 5: Special Judge

Goal: support checker-based output validation for non-interactive problems.

Design direction:

- Keep FastRunner as the standard execution backend.
- Compile checker once per problem revision, not once per submission.
- Run checker in a sandbox with contestant output, expected output, and input files.
- Store checker stdout/stderr preview and exit status for admin debugging.
- Use immutable judge revisions plus precompiled checker artifacts.
- Define a stable checker protocol before exposing it to problem authors.
- Detailed design lives in [special-checker-artifact-design.md](./special-checker-artifact-design.md).

Initial supported checker protocol:

- checker receives paths for input, expected output, and contestant output
- exit code `42` means accepted
- exit code `43` means wrong answer
- any other exit code is treated as checker/system error
- checker output is bounded and stored only as debug metadata

Acceptance criteria:

- A normal exact-output problem still uses the default checker fast path.
- A special-judge problem can accept multiple valid outputs.
- Checker timeout, memory limit, runtime error, and compile error are reported separately from contestant runtime errors.
- Checker artifacts are tied to checker source plus toolchain fingerprint.
- Problem edits do not replace the active ready revision until checker build succeeds.

## Priority 6: Interactive Judge

Goal: support interactive problems after standard and special judge are stable.

Design direction:

- Do not implement interactive judging as a minor extension of standard batch execution.
- Model interactor, contestant program, pipes, timeouts, and termination rules explicitly.
- Run contestant and interactor under separate sandbox policies.
- Enforce both CPU time and wall time.
- Capture bounded logs for admins only.

Acceptance criteria:

- Interactor and contestant can communicate through pipes without deadlock.
- Timeouts kill the whole process group/cgroup.
- Interactor failure is distinguishable from contestant failure.
- Logs are bounded and do not expose hidden data to normal users.

## Implementation Order

1. Rejudge data model and queue flow.
2. Single-submission rejudge API.
3. Problem-wide rejudge batch API.
4. Admin failure detail API and UI support.
5. Problem judge revision tracking.
6. Stale submission marking and revision-aware rejudge.
7. Verdict/score display cleanup.
8. Special judge design and checker sandbox.
9. Interactive judge design and interactor sandbox.

## Non-Goals For This Phase

- Changing AWS/ECS deployment topology.
- Replacing FastRunner with DOMjudge.
- Reopening Judge0 as the primary backend.
- Adding broad language support without language smoke tests.
- Making BOJ metric compatibility an exact promise.

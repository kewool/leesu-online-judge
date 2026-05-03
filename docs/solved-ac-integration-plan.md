# solved.ac DSU Integration Plan

Status: implementation target for Step I, Step II, and Step III readiness.

## Scope

Leesu Online Judge will support solved.ac DSU integration in three practical layers.

- Step I: expose public problem metadata so solved.ac can sync LOJ problems.
- Step II: act as an OAuth 2.0 provider so solved.ac can verify LOJ account ownership.
- Step III readiness: persist integration events in an outbox so real-time solved.ac webhooks can be enabled once the protocol is finalized.

Step IV, submitting to LOJ from solved.ac, is intentionally out of scope.

## Problem Model

Public integration APIs expose only public, non-deleted problems.

Problem identity is track-aware:

- `ALGORITHM` maps to `/problems/{trackNumber}`.
- `AI_ML` maps to `/ai-ml/problems/{trackNumber}`.
- The internal global `number` is included, but external consumers should use `track` and `trackNumber` for display.

AI/ML problems are currently deterministic CPU numeric programming problems. They are not heuristic score-optimization tasks. They may use floating-point tolerance or special judges. Future GPU/data-set based tasks should be represented as a distinct evaluation type before rollout.

## OAuth 2.0

The first supported flow is Authorization Code with PKCE.

Supported endpoints:

- `GET /oauth/authorize` on the web app for user consent.
- `POST /oauth/authorize` on the API to issue authorization codes for authenticated LOJ users.
- `POST /oauth/token` on the API to exchange authorization codes or refresh tokens.
- `GET /oauth/userinfo` on the API to return the linked LOJ account.

OAuth clients are stored in DB with allowlisted redirect URIs and scopes.

Supported scopes:

- `profile`: read stable LOJ user identity.
- `solves:read`: read accepted public problem states.
- `submissions:read`: read public-normal submission history for the linked user.

## solved.ac API Surface

Public problem sync:

- `GET /integrations/solved-ac/problems`
- `GET /integrations/solved-ac/problems/:track/:number`
- `GET /integrations/solved-ac/problems/changed?since=...`

OAuth-protected user sync:

- `GET /integrations/solved-ac/me`
- `GET /integrations/solved-ac/me/solved`
- `GET /integrations/solved-ac/me/submissions`

Admin operations:

- OAuth client CRUD.
- External problem metadata upsert.
- Integration outbox listing and retry controls.

## Event Outbox

Integration events are persisted before any external delivery attempt.

Initial event types:

- `problem.created`
- `problem.updated`
- `problem.deleted`
- `submission.finished`
- `submission.rejudged`
- `user.created`
- `user.deleted`

The dispatcher reads pending events, signs payloads with HMAC when a webhook secret is configured, retries with backoff, and records failures. If solved.ac protocol changes, only the payload adapter should need changes.

## Deployment Notes

Required services:

- `api` for OAuth, integration APIs, admin APIs, and outbox dispatcher.
- `orchestrator` for submission-finished outbox writes.
- `web` for OAuth consent and admin UI.

Required secrets when webhooks are enabled:

- `SOLVED_AC_WEBHOOK_URL`
- `SOLVED_AC_WEBHOOK_SECRET`

If these are absent, events stay queryable in the outbox but external delivery remains disabled.

# API Service

Public NestJS API for the online judge platform.

## Responsibilities

- Authentication and cookie session issuance
- User profile and notification APIs
- Problem, workbook, board, contest, and group APIs
- Submission intake and dispatch to the orchestrator
- Ranking and admin endpoints

## Structure

- `src/auth`, `src/problem`, `src/submission`, `src/contest`, `src/group`, `src/workbook`, `src/board`, `src/ranking`, `src/notification`, `src/admin`
- `src/domain` keeps the domain services used by feature modules
- `src/common` and `src/infra` hold shared platform concerns

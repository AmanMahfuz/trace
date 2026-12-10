# Phase 6C.3: Pipeline Reliability Audit

**Date:** 2026-12-10  
**Scope:** Read-only audit of Trace's ingestion, analysis, and retry pipelines (`src/app/api/ingest/route.ts`, `src/app/api/analyze/route.ts`, `src/app/api/pipeline/retry/route.ts`, `src/lib/pipeline/runJobIngestionPipeline.ts`).

---

## 1. Actual Pipeline Architecture & Execution Sequence

Trace currently has **two** separate ingestion/analysis pipelines:

1. **Canonical Ingestion Pipeline (`/api/ingest` -> `executeJobAgentPipeline`)**:
   - **Entry point:** `POST /api/ingest` ([src/app/api/ingest/route.ts](file:///Users/amanmahfuz/Documents/systems/projects/trace/src/app/api/ingest/route.ts)).
   - **Sequence:**
     1. Authenticates user (`supabase.auth.getUser()`), validates rate limit, fetches/normalizes candidate `canonical_profiles` and extracts/validates `JobSpec` (`extractJobIntelligence()`), computes deterministic match (`evaluateCandidateJobMatch()`), and inserts `applications` row.
     2. Calls `await executeJobAgentPipeline(...)` ([src/lib/pipeline/runJobIngestionPipeline.ts](file:///Users/amanmahfuz/Documents/systems/projects/trace/src/lib/pipeline/runJobIngestionPipeline.ts)) **synchronously** (awaited before HTTP response).
     3. `executeJobAgentPipeline` creates a `pipeline_runs` row (`status: 'running'`, `current_step: 'parse_jd'`), records `parse_jd` and `match_and_eligibility` as `completed`, conditionally runs `generateTruthfulDiffs()` (`generate_diffs`), best-effort seeds `prep_plan_json` (`seed_prep_context`), and updates `pipeline_runs.status = 'completed'` (or `'failed'` in `catch`).
2. **Legacy Async Analysis Pipeline (`/api/analyze` -> `executeAnalysisPipelineAsync`)**:
   - **Entry point:** `POST /api/analyze` ([src/app/api/analyze/route.ts](file:///Users/amanmahfuz/Documents/systems/projects/trace/src/app/api/analyze/route.ts)).
   - **Sequence:**
     1. Authenticates user, enforces `checkRateLimit(user.id, 'analyze', 10)`, uploads/reads resume, scrapes/hashes JD, inserts `jobs`, `applications`, `pipeline_runs` (`status: 'running'`), and 5 `pipeline_steps` (`pending`).
     2. **Fire-and-forget:** Calls `executeAnalysisPipelineAsync(...).catch(...)` **without `await`** and returns HTTP `202`/`200` immediately.
3. **Retry Endpoint (`/api/pipeline/retry`)**:
   - **Entry point:** `POST /api/pipeline/retry` ([src/app/api/pipeline/retry/route.ts](file:///Users/amanmahfuz/Documents/systems/projects/trace/src/app/api/pipeline/retry/route.ts)).
   - Only retries `generate_diffs` (`generateTruthfulDiffs()`) on the latest `pipeline_runs` row for an `applicationId`; it does **not** retry `parse_jd`, `match_and_eligibility`, `seed_prep_context`, or `/api/analyze` runs.

---

## 2. Relevant Routes, Functions, Tables & Columns

- **Routes:** `/api/ingest`, `/api/analyze`, `/api/pipeline/retry`.
- **Orchestration:** `executeJobAgentPipeline` ([runJobIngestionPipeline.ts](file:///Users/amanmahfuz/Documents/systems/projects/trace/src/lib/pipeline/runJobIngestionPipeline.ts)), `executeAnalysisPipelineAsync` ([analyze/route.ts](file:///Users/amanmahfuz/Documents/systems/projects/trace/src/app/api/analyze/route.ts)).
- **Tables & Key Columns:**
  - `pipeline_runs`: `id`, `user_id`, `status` (`running` | `completed` | `failed`), `current_step`, `context` (`application_id`), `updated_at`, `created_at`.
  - `pipeline_steps`: `id`, `run_id`, `step_name`, `step_order`, `status` (`pending` | `running` | `completed` | `failed`), `output`, `error`, `completed_at`.
  - `applications`: `id`, `user_id`, `canonical_profile_id`, `parsed_jd_json`, `gap_analysis_json`, `prep_plan_json`, `baseline_ats_score`, `tailored_ats_score`.
  - `tailoring_diffs` / `jobs` / `resumes`.

---

## 3. Status Transition Diagram

```text
  [create] --> running
                 |
                 +--> completed   (all mandatory steps succeed; seed_prep_context is best-effort)
                 |
                 +--> failed      (exception in generate_diffs or DB write)
                 |
                 +--> [STUCK IN running] (serverless termination, unhandled error in /api/analyze, or DB update failure)
```

---

## 4. Failure-Mode Matrix

| Stage / Area | Cause | Current Behavior | Impact | Recommended Fix |
|---|---|---|---|---|
| `/api/analyze` | Unawaited `executeAnalysisPipelineAsync()` | HTTP response returns before work finishes; serverless runtime can terminate mid-flight | Applications stuck in `running` forever; lost work | Await pipeline or use durable background execution; deprecate/align `/api/analyze` |
| `executeJobAgentPipeline` | `catch` block hardcodes `recordStep(..., 'generate_diffs', 'failed', ...)` | Any failure (e.g., `pipeline_steps` insert or DB error) is misattributed to `generate_diffs` | Misleading step diagnostics | Track `activeStep` variable and record failure on the actual failing step |
| `executeJobAgentPipeline` | DB failure when updating `pipeline_runs.status = 'failed'` | `pipeline_runs` stays `running` if the `catch` update fails | Stuck `running` state | Wrap status update in defensive `try/catch` + stale `running` recovery |
| `/api/pipeline/retry` | No check for active `running` run or `status` guard | Concurrent retry can run alongside an active `running` attempt | Race conditions, duplicate `tailoring_diffs`, overwritten `pipeline_runs.status` | Conditional/atomic status claim (`neq('status', 'running')` or stale-timeout check) |
| `/api/pipeline/retry` | Only retries `generate_diffs` | Cannot recover from failed `parse_jd`, `match_and_eligibility`, or `seed_prep_context` | Partial failures unrecoverable via retry | Support step-aware retry or idempotent full-pipeline re-run |
| `/api/ingest` & `/api/analyze` | No DB-level idempotency key on `applications` / `pipeline_runs` | Double-submit creates duplicate `applications` and `pipeline_runs` rows | Duplicate applications & duplicate AI billing | Add idempotency key / deduplication check |

---

## 5. Duplicate & Concurrency Risks

- **Duplicate Ingestion:** Neither `/api/ingest` nor `/api/analyze` enforces an idempotency key; concurrent `POST` requests create duplicate `applications` and `pipeline_runs` rows.
- **Concurrent Retry:** `/api/pipeline/retry` does not check whether `latestRun.status === 'running'` or use an atomic conditional update, allowing two concurrent retries to race and overwrite `pipeline_runs` and `tailoring_diffs`.
- **Database vs Application Guarantees:** Idempotency and concurrency control are currently **neither** enforced at the database level **nor** guarded in application code for `/api/ingest` and `/api/pipeline/retry`.

---

## 6. Retry & Recovery Analysis

- **Stale `running` States:** There is no `locked_at` / `started_at` staleness threshold in `/api/pipeline/retry` or `runJobIngestionPipeline.ts` to recover runs left `running` after a serverless crash.
- **Partial Progress:** `seed_prep_context` is best-effort and records `failed` without failing `pipeline_runs`, which is safe, but `/api/pipeline/retry` cannot re-seed a failed `seed_prep_context` step.

---

## 7. Data-Integrity Risks

- `executeJobAgentPipeline` inserts `pipeline_steps` rows sequentially; if `pipeline_runs` update fails, `pipeline_runs.status` can disagree with `pipeline_steps`.
- `/api/analyze` passes a request-scoped `supabase` cookie client into an unawaited background promise, risking auth/session/connection teardown when the request finishes.

---

## 8. Test Coverage Gaps

- No test verifies stale `running` recovery or concurrent `/api/pipeline/retry` race protection.
- No test verifies `/api/ingest` idempotency against duplicate submissions.
- No test verifies `executeJobAgentPipeline` failure attribution when a non-`generate_diffs` step fails.

---

## 9. Prioritized Implementation Plan

1. **Phase 6C.3.1 — Pipeline State & Failure Attribution Hardening:** Track `activeStep` in `executeJobAgentPipeline`, harden `failed` status persistence, and add stale `running` detection.
2. **Phase 6C.3.2 — Retry Idempotency & Concurrency Guard:** Guard `/api/pipeline/retry` against concurrent `running` runs and support retrying `seed_prep_context` when needed.
3. **Phase 6C.3.3 — `/api/analyze` Fire-and-Forget Remediation:** Remove unawaited background execution (await or use durable execution) and ensure request-scoped clients are not leaked past response lifecycle.

---

## 10. Unverified Assumptions

- Live Postgres/Supabase RPC behavior for `claim_pipeline` / `complete_pipeline` / `fail_pipeline` in `supabase/migrations/` was not executed against a live database in this read-only audit.

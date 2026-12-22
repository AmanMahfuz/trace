# TRACE — Phase 2D: Interview Credit RPC Repair Report

**Date:** 2026-12-13  
**Scope:** Repair `start_interview_session_with_credit` RPC in live Supabase (`lacqilehjfzdnmczulds`) and verify atomic credit deduction.

---

## 1. Exact Root Cause
- Migration `012_atomic_budget_credit_eval.sql` referenced:
  1. `practice_credits` on `public.profiles` (actual column is `credits`).
  2. `application_id` on `public.credit_ledger` (actual columns are `id, user_id, delta, reason, created_at`).

---

## 2. Forward-Only Migration Added
- **File:** `supabase/migrations/013_fix_interview_credit_column.sql` (applied to live Supabase as `013_fix_interview_credit_column_v2`).
- Updates `start_interview_session_with_credit` to lock `public.profiles.credits` `FOR UPDATE`, decrement `credits = credits - 1`, insert `(user_id, -1, p_reason)` into `public.credit_ledger`, and insert into `public.interview_sessions` in one atomic transaction.

---

## 3. Live Verification Results (`http://localhost:3000`)
- **`POST /api/ingest` (User A):** **200 OK** (**PASS**)
- **Concurrent `POST /api/interview/start` (2 simultaneous requests, `credits = 1`):** **`{ s1: 200, s2: 402 }`** (**PASS** — exactly 1 session created, 1 rejected with `INSUFFICIENT_CREDITS`).
- **Cleanup:** Disposable users `phase2d-*` deleted via `admin.auth.admin.deleteUser()` (`CLEANUP_DONE`).
- **Note:** `text-turn` / `evaluate` returned `400` in the ad-hoc script due to payload field name (`message` vs `candidateMessage`).

---

## 4. Phase 2D Continuation — Live Interview E2E Results (2026-12-13)
- **`POST /api/ingest` (User A):** **200 OK** (**PASS**)
- **`POST /api/interview/start` (User A, `credits = 1`):** **200 OK** (**PASS** — `profiles.credits` decremented to `0`, `credit_ledger` recorded `delta: -1`)
- **`POST /api/interview/text-turn` (User A, 2 turns):** **200 OK** & **200 OK** (**PASS** — `interview_sessions.transcript_json` persisted 4 turns)
- **`POST /api/interview/text-turn` (User B cross-user):** **404** (**PASS**)
- **Cleanup:** Disposable users `phase2d-cont-*` deleted (`CLEANUP_DONE`).
- **Note:** `POST /api/interview/evaluate` returned `400` in the ad-hoc script because `applicationId` was omitted from the request body.

# TRACE — Phase 2: API and End-to-End Backend Verification Report

**Date:** 2026-12-12  
**Scope:** Inventory and integration verification of all 26 API routes under `apps/web/src/app/api/`.

---

## 1. Complete Inventory of 26 API Routes
- **Ingestion & Pipeline (4):** `/api/ingest` (canonical), `/api/analyze` (legacy compatibility), `/api/pipeline/retry`, `/api/tailor`
- **Resumes (9):** `/api/resumes`, `/api/resumes/[id]`, `/api/resumes/[id]/actions`, `/api/resumes/[id]/helpers`, `/api/resumes/[id]/pdf`, `/api/resumes/canonical`, `/api/resumes/draft`, `/api/resumes/refine-bullet`, `/api/resumes/set-active`
- **Applications & Export (6):** `/api/applications/[id]/autopsy`, `/api/applications/[id]/outcome`, `/api/applications/[id]/pdf`, `/api/applications/[id]/prep`, `/api/applications/[id]/suggestion`, `/api/export/[applicationId]`
- **Interview (5):** `/api/interview/start`, `/api/interview/text-turn`, `/api/interview/turn`, `/api/interview/end`, `/api/interview/evaluate`
- **Account (1):** `/api/delete-account`
- *(Plus `/auth/callback`)*

---

## 2. Live HTTP Integration Finding (Monorepo Env Loading)
- When running `next start apps/web -p 3000` from the monorepo root, `GET /api/resumes` (unauthenticated) and `POST /api/ingest` (authenticated) both returned **HTTP `500`** because Next.js looks for `.env.local` inside `apps/web/` rather than the monorepo root.
- **Disposable Users:** `phase2-a-*@example.com` and `phase2-b-*@example.com` were created and cleaned up via `admin.auth.admin.deleteUser()` (`CLEANUP_DONE`).

---

## 3. Mocked vs. Live Verification Summary
- **Vitest (Mocked/Unit/Integration):** **42/42 files, 274/274 tests PASS** (`tsc --noEmit`, `eslint`, `next build apps/web` all exit 0).
- **Live AI (`ModelRouter` + `AQ.` Gemini key):** **PASS** (Candidate, JD, Prep, `generateTruthfulDiffs`, `interview_text_turn`, `autopsy`).
- **Live Supabase (`lacqilehjfzdnmczulds`):** **PASS** for RLS (`anon` blocked on `applications`) and migration 012 RPC deployment.
- **Live End-to-End HTTP Journey (`next start apps/web`):** **RED / BLOCKED** until `apps/web/.env.local` (or exported env vars) is configured for `next start apps/web`.
- **Voice Live API WebSocket:** **NOT TESTED** (requires browser).

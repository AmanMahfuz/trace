# TRACE — Phase 2B: Runtime Environment & HTTP Verification Report

**Date:** 2026-12-13  
**Scope:** Live HTTP verification against `http://localhost:3000` (`next start apps/web`) with 2 disposable users, live Supabase (`lacqilehjfzdnmczulds`), and live Gemini (`ModelRouter`).

---

## 1. Environment-Loading Fix
- **Root Cause:** `next start apps/web` did not load root `.env.local` automatically.
- **Fix (`apps/web/next.config.ts`):** Added a safe loader for `../../.env.local` that only populates `process.env[k]` when not already set by the platform. No duplicate `.env.local` files were created.

---

## 2. Live HTTP & Two-User Isolation Results

| Step / Endpoint | Method | User | Expected | Actual | Status |
|---|---|---|---|---|---|
| `/api/resumes` (unauthenticated) | `GET` | None | `401` | `401` | **PASS** |
| `/api/ingest` (empty FormData) | `POST` | User A | `400` | `400` | **PASS** |
| `/api/ingest` (`sample-fresher-resume.pdf` + `rawJd`) | `POST` | User A | `200` | `200 OK` | **PASS** |
| `/api/applications/[id]/prep` (owner) | `GET` | User A | `200` | `200` | **PASS** |
| `/api/applications/[id]/prep` (cross-user) | `GET` | User B | `404` | `404` | **PASS** |
| `/api/interview/start` (`technical_lead`) | `POST` | User A | `200` | `500` (`column "practice_credits" does not exist`) | **FAIL** |
| `/api/interview/text-turn` & `/evaluate` | `POST` | User A | `200` | Blocked by `/api/interview/start` `500` | **BLOCKED** |

*(Both disposable users `phase2b-*` were cleaned up via `admin.auth.admin.deleteUser()` — `CLEANUP_DONE`.)*

---

## 3. Final Question Answer
**No — not yet for the interview leg.**  
- **Resume upload → candidate/JD extraction → matching → preparation → cross-user isolation** works end-to-end over live HTTP (**PASS**).
- **Interview start (`POST /api/interview/start`)** fails with **HTTP `500`** (`column "practice_credits" does not exist` inside the deployed `start_interview_session_with_credit` PostgreSQL RPC), which blocks live `/api/interview/text-turn` and `/api/interview/evaluate` until that RPC/column is fixed.

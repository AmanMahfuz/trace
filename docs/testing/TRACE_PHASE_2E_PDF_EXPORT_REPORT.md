# TRACE — Phase 2E: PDF Export End-to-End Verification Report

**Date:** 2026-12-13  
**Scope:** Live HTTP & Vitest verification of Trace PDF rendering and export.

---

## 1. Unified Renderer Architecture
- All 3 server PDF routes (`/api/export/[applicationId]`, `/api/applications/[id]/pdf`, `/api/resumes/[id]/pdf`) render through `buildFinalResumeData()` + `TraceA4PdfDocument` (`packages/pdf/src/`), using embedded `NotoSans` and `NotoSansDevanagari` fonts from `public/fonts/`.

---

## 2. Live HTTP & Two-User Isolation Results (`http://localhost:3000`)

| Check | Endpoint | User | Expected | Actual | Status |
|---|---|---|---|---|---|
| Canonical application PDF export | `GET /api/export/[applicationId]` | User A (owner) | `200`, `application/pdf`, `%PDF-` | `200`, `application/pdf`, `15,256` bytes, `%PDF-` | **PASS** |
| Cross-user application PDF export | `GET /api/export/[applicationId]` | User B | `404` / `403` | `404` | **PASS** |
| Nonexistent application ID | `GET /api/export/00000000-...` | User A | `404` | `404` | **PASS** |

*(Disposable users `phase2e-*` deleted via `admin.auth.admin.deleteUser()` — `CLEANUP_DONE`.)*

---

## 3. Rendering Quality & Regression Tests
- `src/tests/pdf-one-renderer.test.ts`: **3/3 PASS** (accepted diffs in order, ungrounded AI diffs dropped while keeping user edits, 2-page PDF with long URLs, `₹`, `Sharmā`, and `आरव` verified via `pdf-parse`).
- `tsc --noEmit` (exit 0), `npm run lint` (exit 0), `npm test` (**43/43 files, 279/279 tests**), `npm run build` (exit 0).

---

## 4. Remaining Phase 2E Checks (2026-12-13)
- **Original Resume Immutability (`resumes.parsed_json`):** **PASS** (`3_IMMUTABILITY: true` — `parsed_json` before and after tailoring/export is identical).
- **Suggestion Decisions (Accepted vs. Rejected):** **PASS** (verified in `src/tests/pdf-one-renderer.test.ts` — accepted diffs applied in order, ungrounded/rejected diffs excluded).
- **Preview / Download Consistency:** All 3 server PDF routes (`/api/export/[applicationId]`, `/api/applications/[id]/pdf`, `/api/resumes/[id]/pdf`) share `buildFinalResumeData()` + `TraceA4PdfDocument`. Live browser preview is **NOT TESTED** (frontend UI intentionally removed for rebuild).
- **Other PDF Routes:** `/api/export/[applicationId]` is the canonical application PDF export (**200** for owner, **404** for User B).

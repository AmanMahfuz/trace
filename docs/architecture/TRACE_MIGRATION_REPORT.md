# Trace Source Ownership & Migration Verification Report

**Audit Date:** 2026-12-12  
**Scope:** Read-only verification of actual code ownership, runtime imports, and migration status.

---

## 1. Migration Status Table

| Target | Status | Actual Implementation Location | Evidence |
|---|---|---|---|
| `packages/engine` | **COMPLETE** | `packages/engine/src/*` | Real implementation (`ModelRouter`, `CircuitBreaker`, `RouterCache`, `BudgetGuard`, `factLock`, `injection`, `ResumeTree`, agents); imported by `src/lib/ai/provider.ts`, `src/lib/store/supabase-store.ts`, `src/app/api/*`. |
| `packages/ai-provider` | **SCAFFOLD ONLY** | `src/lib/ai/provider.ts`, `httpError.ts` | `packages/ai-provider/src/index.ts` only re-exports `../../../src/lib/ai/*`; runtime callers import `@/lib/ai/*`. |
| `packages/database` | **SCAFFOLD ONLY** | `src/lib/supabase/*`, `src/lib/store/supabase-store.ts`, `credits.ts`, `rate-limit.ts` | `packages/database/src/index.ts` only re-exports `../../../src/lib/*`; runtime callers import `@/lib/*`. |
| `packages/intelligence` | **SCAFFOLD ONLY** | `src/lib/intelligence/*`, `src/lib/tailoring/{generateDiffs,factGuard}.ts` | `packages/intelligence/src/index.ts` only re-exports `../../../src/lib/*`; runtime callers import `@/lib/*`. |
| `packages/pipeline` | **SCAFFOLD ONLY** | `src/lib/pipeline/*` | `packages/pipeline/src/index.ts` only re-exports `../../../src/lib/pipeline/*`. |
| `packages/pdf` | **SCAFFOLD ONLY** | `src/lib/tailoring/buildFinalResumeData.ts`, `src/components/resume/TraceA4PdfDocument.tsx` | `packages/pdf/src/index.ts` only re-exports `../../../src/*`; NotoSans fonts in `public/fonts/`. |
| `packages/shared` | **SCAFFOLD ONLY** | `src/lib/schemas.ts`, `src/lib/schemas/{ingest,autopsy}.ts` | `packages/shared/src/index.ts` only re-exports `../../../src/lib/schemas*`. |
| `apps/web` | **SCAFFOLD ONLY** | `src/app/{page,login,layout,error,not-found}.tsx` | Only `apps/web/package.json` exists; cannot start independently. |
| `apps/api` | **SCAFFOLD ONLY** | `src/app/api/*` (26 Next.js route handlers) | Only `apps/api/package.json` exists; all 26 routes remain in `src/app/api/*` and depend on `NextRequest`/`NextResponse`/`cookies()`. |

---

## 2. Duplicate Implementations
- **Canonical Ingestion (`/api/ingest`):** `src/lib/pipeline/runJobIngestionPipeline.ts` → `src/lib/intelligence/{candidate,job,matching,preparation}.ts` + `src/lib/tailoring/generateDiffs.ts`.
- **Legacy Compatibility (`/api/analyze`):** `src/app/api/analyze/route.ts` → `packages/engine/src/agents/{ingest,jobReader,matcher,tailor}.ts`. Both remain in the codebase and are tested.

---

## 3. Recommended Migration Order (When Ready)
1. **Move leaf schemas & types** (`src/lib/schemas*` → `packages/shared/src/`).
2. **Move database & AI provider** (`src/lib/supabase/*`, `supabase-store.ts`, `credits.ts`, `rate-limit.ts` → `packages/database/src/`; `src/lib/ai/*` → `packages/ai-provider/src/`).
3. **Move intelligence, pipeline, and PDF** (`src/lib/intelligence/*` → `packages/intelligence/src/`; `src/lib/pipeline/*` → `packages/pipeline/src/`; `TraceA4PdfDocument.tsx` + `buildFinalResumeData.ts` → `packages/pdf/src/`).
4. **Update `@/*` imports** across `src/app/api/*` to `@trace/*` workspace packages.
5. **Split `apps/web` and `apps/api`** only after workspace package imports are complete.

---

## 4. Post-Migration Runtime Integration Audit (2026-12-12)

### Physical Source Ownership
- **Migrated to `packages/*/src/`:** `shared`, `database`, `ai-provider`, `intelligence`, `pipeline`, `pdf`, and `engine`. Old copies in `src/lib/{schemas,supabase,store,ai,intelligence,pipeline,tailoring}` and `src/components/resume` were removed.
- **Intentionally retained in `src/lib/`:** `ats/`, `eligibility.ts`, `ghost.ts`, `odds.ts`, `planner.ts`, `prompts/`, `resume-builder/`, `scrape.ts`, `storage/`, `voice/`.

### Verification Results
- `npx tsc --noEmit`: **exit 0**
- `npm run lint`: **exit 0**
- `npm run build`: **exit 0** (all 26 API routes + `/`, `/login`, `/auth/callback`)
- `npm test`: **28 passed, 15 failed (43 test files)**; **158 passed, 1 failed (159 tests)** — 14 test files failed to collect/resolve `@/lib/schemas/*` or `@/lib/*` sub-path aliases in `vitest.config.ts`, and `pdf-one-renderer.test.ts` failed due to removed `src/components/resume/` font assets.

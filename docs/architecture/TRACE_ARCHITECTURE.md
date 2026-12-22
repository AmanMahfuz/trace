# Trace Architecture

Trace is organized as a workspace monorepo (`pnpm-workspace.yaml` + `tsconfig.base.json`):

- `apps/web` (`@trace/web`) — Frontend Next.js application shell.
- `apps/api` (`@trace/api`) — Backend Next.js API application manifest (API routes currently hosted in `src/app/api/*` to preserve `NextRequest`/`NextResponse`/`cookies()`/`@supabase/ssr` compatibility).
- `packages/engine` (`@trace/engine`) — `ModelRouter`, `CircuitBreaker`, `RouterCache`, `BudgetGuard`, `factLock`, `injection`, `ResumeTree`, and legacy agents.
- `packages/intelligence` (`@trace/intelligence`) — Candidate, Job, Matching, Preparation, Interview Evidence, and Tailoring (`generateDiffs`, `factGuard`).
- `packages/pipeline` (`@trace/pipeline`) — `runJobIngestionPipeline.ts`, `extractJobFromUrl.ts`.
- `packages/database` (`@trace/database`) — Supabase server/browser/middleware clients, `SupabaseStore`, `credits.ts`, `rate-limit.ts`.
- `packages/pdf` (`@trace/pdf`) — `buildFinalResumeData`, `TraceA4PdfDocument` (NotoSans fonts in `public/fonts/`).
- `packages/shared` (`@trace/shared`) — Zod schemas (`schemas.ts`, `ingest.ts`, `autopsy.ts`).
- `packages/ai-provider` (`@trace/ai-provider`) — `generateJSON`, `generateText`, `toSafeAiErrorResponse`.
- `supabase/` — Migrations (`001`–`012`) and Edge Functions.

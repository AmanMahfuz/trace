# Trace Production Deployment Guide (Vercel + Supabase)

## 1. Immediate Security Action — Rotate Previously Committed Keys

An earlier version of `.env.example` contained real keys (Supabase URL/anon key, Gemini API key, and Groq API key). They have now been scrubbed from `.env.example`, **but they remain in git history**. Before deploying publicly:

1. **Rotate `GOOGLE_GENERATIVE_AI_API_KEY`** in Google AI Studio.
2. **Rotate `GROQ_API_KEY`** in the Groq Console.
3. **Verify Supabase keys:** Confirm `SUPABASE_SERVICE_ROLE_KEY` was never committed, and consider rotating the project's anon key only if you want a completely fresh baseline (anon keys are public by design when RLS is enabled, which Trace enforces).
4. Set all new keys exclusively in **Vercel Project Settings → Environment Variables** (never commit them).

---

## 2. Supabase Production Setup

### A. Apply Database Migrations
Run the SQL migrations in `supabase/migrations/` against your production Supabase project in order:

- `001_init.sql`
- `002_pipeline_engine.sql`
- `003_resume_workspace.sql`
- `004_resume_drafts.sql`
- `005_it_fresher_p0.sql`
- `006_canonical_and_rls_hardening.sql`
- `007_onboarding_state.sql`
- `008_rejection_autopsy.sql`
- `009_prep_plan.sql`
- `010_harden_security_definer_rpcs.sql`
- `011_ai_infrastructure_tables.sql`
- `012_atomic_budget_credit_eval.sql`
- `013_fix_interview_credit_column.sql`
- `014_match_core_v1_foundations.sql`
- `20261202_stale_flags.sql`

> **Note:** Do **not** run `003_to_008_consolidated.sql` if you apply `003`–`008` individually (it is a convenience bundle of those same migrations).

### B. Configure Auth URLs
In **Supabase Dashboard → Authentication → URL Configuration**:

- **Site URL:** `https://<your-domain>` (e.g. `https://trace.vercel.app`)
- **Redirect URLs:** add both:
  - `https://<your-domain>/auth/callback`
  - `https://*.vercel.app/auth/callback` (for preview deployments)

### C. Optional Edge Functions
If you use the background Supabase Edge Functions listed in `supabase/config.toml` (`engine-advance`, `interview-turn`, `evaluate-session`, `autopsy`, `delete-account`, `cron-maintenance`, `weekly-calibration`):

1. Rebuild the shared engine bundle: `npm run build:engine`
2. Deploy with `supabase functions deploy` and set the required function secrets in Supabase.
3. All core Trace web flows (Resume Studio, Tailoring, PDF Export, Copilot, Text/Voice Arena, Truth Reports) already run directly on Next.js API routes in `apps/web`.

---

## 3. Vercel Setup

1. Import the GitHub repository into Vercel.
2. In **Build & Development Settings**:
   - **Root Directory:** `apps/web`
   - **Framework Preset:** Next.js
   - **Node.js Version:** `24.x` (matches `.nvmrc` and `package.json` `engines`)
3. `apps/web/vercel.json` is already configured for the monorepo:
   - `installCommand`: `cd ../.. && npm ci`
   - `buildCommand`: `cd ../.. && npm run build`
4. `apps/web/next.config.ts` sets `outputFileTracingRoot` to the monorepo root and sends security headers (`X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy` allowing same-origin microphone for Voice Arena and Copilot).
5. `apps/web/vercel.json` also registers a built-in `db-health-check` schedule (`0 9 */3 * *` → `GET /api/health`), which runs a lightweight read-only `HEAD` query against Supabase `profiles` every 3 days to verify DB reachability and avoid free-tier idle pauses.

### Environment Variables (Vercel → Settings → Environment Variables)

#### Required
| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Your Supabase anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only service role key (rate limiting & privileged ops) |
| `NEXT_PUBLIC_APP_URL` | Canonical production URL (`https://<your-domain>`) |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Rotated Gemini API key (primary AI provider) |
| `GROQ_API_KEY` | Rotated Groq API key (fallback AI provider) |

#### Optional
| Variable | Default / Example |
| --- | --- |
| `AI_PROVIDER_ORDER` | `gemini,groq` |
| `AI_MODEL_FAST` | `gemini-3.1-flash-lite` |
| `AI_MODEL_MID` | `gemini-3.5-flash` |
| `AI_MODEL_STRONG` | `gemini-3.5-flash` |
| `GROQ_MODEL` | `openai/gpt-oss-20b` |
| `ANTHROPIC_API_KEY` | Optional Claude fallback |
| `AI_FALLBACK_MODEL` | `claude-haiku-5-5` |
| `COPILOT_TIMEOUT_MS` | `15000` |
| `ENABLE_COPILOT` / `NEXT_PUBLIC_ENABLE_COPILOT` | Enabled unless set to `false` |
| `ENABLE_GITHUB_IMPORT` / `NEXT_PUBLIC_ENABLE_GITHUB_IMPORT` | Enabled unless set to `false` |

> Do **not** set `OLLAMA_BASE_URL` or `OLLAMA_MODEL` in Vercel production.

---

## 4. Post-Deploy 60-Second Verification Checklist

Replace `DOMAIN` with your deployed URL (e.g. `https://trace.vercel.app`).

```bash
# 1. Health endpoint & security headers (expect 200 + ok: true + 4 security headers)
curl -i "https://$DOMAIN/api/health"

# 2. Protected route redirect (expect HTTP 307 -> /login)
curl -I "https://$DOMAIN/dashboard"

# 3. Unauthenticated API guard (expect HTTP 401)
curl -s -o /dev/null -w "%{http_code}\n" -X POST "https://$DOMAIN/api/ingest"
```

4. **Authenticated malformed UUID check:** While signed in, visit `https://$DOMAIN/arena/not-a-uuid` and `https://$DOMAIN/report/not-a-uuid` — confirm real HTTP `404`.
5. **Browser smoke pass (fresh test account):**
   - Sign up / sign in → confirm redirect through `/auth/callback` to `/onboarding` or `/dashboard`.
   - Open Resume Studio → test **Ask AI** (e.g. `"make my resume better for a DevOps job"` returns fast refusal, zero hang).
   - Add a JD → verify score parity across `/prep/[id]`, `/jobs`, `/resumes`, `/dashboard` → download 1-page PDF.
   - Start a short Text or Voice Interview → verify persistence on reload → generate `/report/[id]`.

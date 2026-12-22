# Trace AI Provider Matrix (`docs/ai/TRACE_AI_PROVIDER_MATRIX.md`)

## 1. Provider Architecture
All AI providers register into `ModelRouter` (`packages/engine/src/router/index.ts`) via `createEngineProviders()` (`packages/ai-provider/src/provider.ts`).
- **Gemini (`gemini`):** `@ai-sdk/google` (`GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY`, `GEMINI_MODEL` / `AI_MODEL_*`).
- **Groq (`groq`):** OpenAI-compatible `fetch` adapter (`packages/ai-provider/src/adapters/openaiCompatible.ts`) using `GROQ_API_KEY` and `GROQ_MODEL` (default `llama-3.1-8b-instant`).
- **Ollama (`ollama`):** Local OpenAI-compatible `fetch` adapter using `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`) and `OLLAMA_MODEL`.

## 2. Capabilities & Live Verification Status

| Provider | JSON Mode | Strict Schema | PDF | Live Status | Unit Tests |
|---|---|---|---|---|---|
| **Gemini** | Yes | Yes | Yes | **PASS** (`AQ.` key verified across 6 engines) | `ai-resilience.test.ts` (11/11) |
| **Groq** | Yes (`json_object`) | No (Zod post-check) | No | **BLOCKED** (`GROQ_API_KEY` not configured in `.env.local`) | `groq-ollama-providers.test.ts` (5/5 mocked) |
| **Ollama** | Yes (`json_object`) | No (Zod post-check) | No | **BLOCKED** (`ollama` CLI / `OLLAMA_MODEL` not configured locally) | `groq-ollama-providers.test.ts` (5/5 mocked) |

## 3. Ollama Setup (8GB Mac)
1. Install: `brew install ollama`
2. Pull a 3B–8B quantized Llama model suitable for 8GB RAM: `ollama pull llama3.2:3b`
3. Start server: `ollama serve` (listens on `http://127.0.0.1:11434`)
4. Health check: `curl http://127.0.0.1:11434/api/tags`
5. Configure `.env.local`: `OLLAMA_MODEL=llama3.2:3b` and `OLLAMA_BASE_URL=http://127.0.0.1:11434`

---

## 4. Completion Audit Live Results (2026-12-13)
- **Gemini (`gemini-3.1-flash-lite-preview`):** **PASS** (2,419 ms, tokens: 10 in / 5 out). Production-ready.
- **Groq (`llama-3.1-8b-instant`):** **FAIL (Model Access)** — `groq HTTP 404: model_not_found` (key authenticated, but `llama-3.1-8b-instant` is not accessible on the account). Implemented & unit-tested, **not** live-verified.
- **Ollama:** **FAIL (Server Not Running)** — `fetch failed` on `http://127.0.0.1:11434` (`ollama serve` not running). Implemented & unit-tested, **not** live-verified.
- **Test & Build Baseline:** `tsc --noEmit` (exit 0), `npm run lint` (exit 0), `npm test` (**43/43 files, 279/279 tests passed** = 274 baseline + 5 `groq-ollama-providers.test.ts`).

---

## 5. Phase 2C Live Verification Results (2026-12-13)
- **Groq (`openai/gpt-oss-20b`):** **LIVE PASS**
  - JSON mode + Zod validation: **PASS** (`585 ms`, `{"ok":true}`, tokens: 104 in / 40 out).
  - Text mode: **PASS** (`417 ms`, `"OK"`).
  - *Action:* Set `GROQ_MODEL=openai/gpt-oss-20b` in `.env.local` (account does not have `llama-3.1-8b-instant`).
- **Ollama (`llama3.2:3b`):** **BLOCKED (Local Server Not Running)**
  - `127.0.0.1:11434` is not listening. Run `ollama pull llama3.2:3b && ollama serve` locally to enable live Ollama verification.
- **Gemini (`gemini-3.1-flash-lite-preview`):** **LIVE PASS** (primary provider preserved).

# Trace — Core Engineering Blueprints

These three core engineering blueprints for **Trace** are designed to run within the Next.js, TypeScript, Supabase, and Gemini API stack.

---

## 1. Supabase PostgreSQL Schema & RLS Policies

This schema enforces immutability on the canonical resume while tracking every diff state, Kanban transition, and locked interview snapshot.

```sql
-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Canonical Master Profiles (Source of Truth)
CREATE TABLE canonical_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Master Resume',
  raw_markdown TEXT NOT NULL,
  parsed_json JSONB NOT NULL, -- Validated CandidateProfile schema
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Job Applications & Kanban State
CREATE TABLE applications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  canonical_profile_id UUID NOT NULL REFERENCES canonical_profiles(id) ON DELETE RESTRICT,
  company_name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  job_url TEXT,
  raw_jd TEXT NOT NULL,
  parsed_jd_json JSONB NOT NULL, -- Validated JobSpec schema
  status TEXT NOT NULL DEFAULT 'saved' CHECK (status IN ('saved', 'tailored', 'applied', 'interviewing', 'offer', 'rejected')),
  baseline_ats_score INTEGER CHECK (baseline_ats_score BETWEEN 0 AND 100),
  tailored_ats_score INTEGER CHECK (tailored_ats_score BETWEEN 0 AND 100),
  gap_analysis_json JSONB, -- Stores true_gaps[] and framing_gaps[]
  locked_resume_snapshot JSONB, -- Populated when moved to 'applied' or 'interviewing'
  position_order DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Granular Resume Tailoring Diffs (Human-in-the-Loop)
CREATE TABLE resume_diffs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  section_path TEXT NOT NULL, -- e.g., 'experience[0].bullets[2]'
  original_text TEXT NOT NULL,
  proposed_text TEXT NOT NULL,
  reasoning TEXT NOT NULL,
  hallucination_flag BOOLEAN NOT NULL DEFAULT false,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Grounded Voice Mock Interview Sessions
CREATE TABLE interview_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  persona TEXT NOT NULL DEFAULT 'technical_lead', -- 'recruiter' | 'technical_lead' | 'founder'
  transcript_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  evaluation_json JSONB, -- Rubric scores, missed gap probes, claim verification notes
  duration_seconds INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast Kanban and user lookups
CREATE INDEX idx_applications_user_status ON applications(user_id, status);
CREATE INDEX idx_resume_diffs_app_id ON resume_diffs(application_id);
CREATE INDEX idx_interview_sessions_app_id ON interview_sessions(application_id);

-- Enable Row-Level Security (RLS)
ALTER TABLE canonical_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE resume_diffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE interview_sessions ENABLE ROW LEVEL SECURITY;

-- Strict Owner-Only Policies
CREATE POLICY "Users manage own profiles" ON canonical_profiles
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own applications" ON applications
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own diffs" ON resume_diffs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users manage own interviews" ON interview_sessions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
```

---

## 2. Zod Schemas & Truthful Tailoring Prompt

Using `@google/genai` with `responseSchema` (converted from Zod via `zod-to-json-schema`), every proposed edit is bound to a source path and forced to cite the exact canonical evidence it relies on.

### TypeScript Zod Schemas (`src/lib/schemas/tailoring.ts`)

```typescript
import { z } from 'zod';

export const BulletDiffSchema = z.object({
  section_path: z
    .string()
    .describe("Exact JSON path in canonical_profile, e.g., 'experience[0].bullets[1]'"),
  original_text: z
    .string()
    .describe("Verbatim bullet text from the candidate's canonical profile."),
  proposed_text: z
    .string()
    .describe("Re-angled bullet incorporating JD framing without adding unverified facts."),
  canonical_evidence: z
    .string()
    .describe("Exact substring or metric from the canonical profile proving every claim in proposed_text."),
  target_framing_gap: z
    .string()
    .describe("The specific JD keyword or phrasing gap this edit resolves."),
  reasoning: z
    .string()
    .describe("Concise explanation of why this framing improves ATS and recruiter alignment."),
});

export const TailoringResponseSchema = z.object({
  diffs: z.array(BulletDiffSchema),
  unaddressable_true_gaps: z
    .array(z.string())
    .describe("JD requirements completely absent from the canonical profile that MUST NOT be fabricated."),
  projected_ats_score: z.number().min(0).max(100),
});

export type TailoringResponse = z.infer<typeof TailoringResponseSchema>;
```

### Server-Side Gemini Call & Deterministic Audit (`src/app/api/tailor/route.ts`)

```typescript
import { GoogleGenAI } from '@google/genai';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { TailoringResponseSchema } from '@/lib/schemas/tailoring';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const SYSTEM_PROMPT = `
You are Trace's Truthful Resume Tailoring Engine. Your sole job is to bridge FRAMING GAPS between a candidate's verified Canonical Profile and a target Job Specification.

STRICT TRUTHFULNESS RULES:
1. NEVER invent employers, job titles, dates, metrics, certifications, or technologies not explicitly present in the Canonical Profile.
2. NEVER upgrade passive exposure ("familiar with") into ownership ("architected").
3. If a JD requirement has zero basis in the Canonical Profile, place it in 'unaddressable_true_gaps' and DO NOT write a bullet for it.
4. Every 'proposed_text' must retain 100% factual equivalence to 'original_text' while adopting the target JD's domain terminology.
5. Cite the exact verbatim 'canonical_evidence' supporting each rewrite.
`;

export async function generateTruthfulDiffs(
  canonicalProfile: Record<string, unknown>,
  jobSpec: Record<string, unknown>,
  framingGaps: string[]
) {
  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: JSON.stringify({
              canonical_profile: canonicalProfile,
              job_spec: jobSpec,
              identified_framing_gaps: framingGaps,
            }),
          },
        ],
      },
    ],
    config: {
      systemInstruction: SYSTEM_PROMPT,
      responseMimeType: 'application/json',
      responseSchema: zodToJsonSchema(TailoringResponseSchema),
      temperature: 0.1, // Low temperature prevents creative embellishment
    },
  });

  const parsed = TailoringResponseSchema.parse(JSON.parse(response.text!));
  const canonicalString = JSON.stringify(canonicalProfile).toLowerCase();

  // Deterministic post-LLM audit: flag any diff whose cited evidence isn't verbatim in the source
  const auditedDiffs = parsed.diffs.map((diff) => ({
    ...diff,
    hallucination_flag: !canonicalString.includes(diff.canonical_evidence.toLowerCase().trim()),
  }));

  return {
    ...parsed,
    diffs: auditedDiffs,
  };
}
```

---

## 3. Low-Latency Voice Mock Interview Pipeline

To keep latency low and prevent leaking `GEMINI_API_KEY` in the browser, use **ephemeral tokens** from the Next.js backend to connect the client directly to the **Gemini Multimodal Live API** over WebSockets.

### Architecture Flow

```text
[Next.js Client] 
   │ 1. POST /api/interview/start (application_id, persona)
   ▼
[Next.js API Route] ──► Fetches locked_resume_snapshot + parsed_jd_json + gap_analysis_json from Supabase
   │ 2. Compiles grounded systemInstruction & requests short-lived Ephemeral Token from Gemini
   ▼
[Next.js Client] ──► Opens direct WSS connection to Gemini Live API using Ephemeral Token
   │ 3. Streams 16kHz PCM audio from AudioWorklet ◄──► Receives 24kHz PCM audio stream (barge-in supported)
   ▼
[Session End] ──► Client sends full transcript to POST /api/interview/evaluate for structured rubric scoring
```

### Key Implementation Components

1. **Snapshot Locking on Kanban Transition (`src/lib/kanban.ts`)**
   - When a user drags an application card into `applied` or `interviewing`, merge only `approval_status === 'accepted'` rows from `resume_diffs` onto `canonical_profiles.parsed_json` and save the resulting object to `applications.locked_resume_snapshot`.
   - The mock interviewer reads **only** `locked_resume_snapshot`, ensuring it quizzes the user on the exact claims submitted to that employer.

2. **Grounded Interviewer System Prompt (`src/lib/prompts/interviewer.ts`)**

```typescript
export function buildInterviewerPrompt(
  lockedResume: Record<string, unknown>,
  jobSpec: Record<string, unknown>,
  trueGaps: string[],
  persona: 'recruiter' | 'technical_lead' | 'founder'
): string {
  return `
You are conducting a live, spoken ${persona.replace('_', ' ')} interview for the role of ${jobSpec.role_title} at ${jobSpec.company_name}.

LOCKED CANDIDATE RESUME:
${JSON.stringify(lockedResume)}

TARGET JOB SPECIFICATION:
${JSON.stringify(jobSpec)}

IDENTIFIED TRUE GAPS (Areas missing from candidate's resume):
${JSON.stringify(trueGaps)}

INTERVIEW DIRECTIVES:
1. Keep responses concise (2–3 sentences max per turn) so the conversation feels like a real voice call, not a monologue.
2. Ask one focused question at a time. Wait for the candidate to finish before probing deeper.
3. Claim Verification: Pick 2 specific projects or metrics from LOCKED CANDIDATE RESUME and ask architectural "why/how" follow-ups to verify genuine ownership.
4. Gap Probing: Probe at least 2 items from IDENTIFIED TRUE GAPS to see how the candidate handles unfamiliar requirements or transfers adjacent skills.
5. Do not break character or give coaching feedback until the user explicitly says "End interview".
`;
}
```

3. **Client Audio Pipeline (`AudioWorklet` + Turn Buffering)**
   - **Capture:** Use a lightweight `AudioWorkletProcessor` downsampling microphone input to **16kHz, 16-bit mono PCM** and sending base64 chunks over the WebSocket (`realtimeInput.mediaChunks`).
   - **Playback & Barge-In:** Queue incoming **24kHz PCM** audio buffers into a Web Audio API `AudioContext` scheduler. When the user speaks mid-response (`serverContent.interrupted`), immediately flush the playback queue so the AI stops talking naturally.
   - **Post-Session Evaluation:** On session close, pass the accumulated turn transcript along with `locked_resume_snapshot` and `true_gaps` to `gemini-2.5-flash` (Structured Output) to populate `interview_sessions.evaluation_json` with claim-defense scores and specific gap-handling feedback.

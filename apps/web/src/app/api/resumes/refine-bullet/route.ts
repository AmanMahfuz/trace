import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { callAI } from '@/lib/ai/provider';
import { toSafeAiErrorResponse } from '@/lib/ai/httpError';
import { validateRefinedOption } from '@/lib/tailoring/factGuard';

const RequestSchema = z.object({
  text: z.string().min(5).max(1200),
  sectionType: z.enum(['summary', 'experience', 'project']),
  mode: z.enum(['tighten', 'action_impact', 'jd_align']),
  techStackContext: z.array(z.string()).max(30).default([]),
  targetJdKeywords: z.array(z.string()).max(30).default([]),
});

const ResponseSchema = z.object({
  options: z
    .array(
      z.object({
        rewritten_text: z.string(),
        bolded_markdown: z.string(),
        change_note: z.string(),
      })
    )
    .min(1)
    .max(3),
});

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const allowed = await checkRateLimit(user.id, 'refine-bullet', 30);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (30/hour). Please wait before refining more bullets.' },
        { status: 429 }
      );
    }

    let body: z.infer<typeof RequestSchema>;
    try {
      body = RequestSchema.parse(await req.json());
    } catch {
      return NextResponse.json({ error: 'Invalid bullet refine payload' }, { status: 400 });
    }

    const modeGuidance =
      body.mode === 'tighten'
        ? 'Shorten and tighten to under 22 words while preserving all verified facts and numbers.'
        : body.mode === 'jd_align'
          ? 'Surface truthful, already-present technical keywords from techStackContext/targetJdKeywords naturally.'
          : 'Start with a strong action verb and sharpen technical impact without inventing metrics.';

    const prompt = `
You are a strict, anti-hallucination resume editor.
Rewrite the candidate's ${body.sectionType} text into 3 concise variations.

STRICT RULES:
1. NEVER invent metrics, percentages, user counts, companies, or tools not already present in the input text or techStackContext.
2. ${modeGuidance}
3. In bolded_markdown, wrap at most 3 high-signal technical keywords or metrics in **bold**.
4. Keep change_note under 10 words explaining what improved.

Tech stack context: ${JSON.stringify(body.techStackContext)}
Target JD keywords: ${JSON.stringify(body.targetJdKeywords)}

<untrusted_bullet>
${body.text}
</untrusted_bullet>
`.trim();

    const parsed = await callAI({
      tier: 'fast',
      task: 'refine_bullet',
      schema: ResponseSchema,
      prompt,
      temperature: 0.25,
      sensitivity: 'personal',
      userId: user.id,
    });

    const groundedOptions = parsed.options.filter(
      (opt) => validateRefinedOption(opt, body.text, body.techStackContext).valid
    );
    if (groundedOptions.length === 0) {
      return NextResponse.json(
        { error: 'Refinement model produced unsupported claims' },
        { status: 502 }
      );
    }

    return NextResponse.json({ options: groundedOptions });
  } catch (err: unknown) {
    return toSafeAiErrorResponse(err, 'Refinement failed. Your original bullet is unchanged.');
  }
}

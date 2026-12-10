import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { AIUnavailableError, generateJSON } from '@/lib/ai/provider';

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

    const parsed = await generateJSON({
      tier: 'fast',
      task: 'refine_bullet',
      schema: ResponseSchema,
      prompt,
      temperature: 0.25,
      sensitivity: 'personal',
      userId: user.id,
    });

    return NextResponse.json(parsed);
  } catch (err: unknown) {
    if (err instanceof AIUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Refinement model returned an invalid response' },
        { status: 502 }
      );
    }
    const message = err instanceof Error ? err.message : 'Refinement failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

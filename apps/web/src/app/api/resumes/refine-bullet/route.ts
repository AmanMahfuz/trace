import { NextResponse } from 'next/server';

export const maxDuration = 30;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { callAI } from '@/lib/ai/provider';
import { toSafeAiErrorResponse } from '@/lib/ai/httpError';
import { validateRefinedOption } from '@/lib/tailoring/factGuard';
import { checkEnrichmentFacts } from '@trace/match-core';

const RequestSchema = z.object({
  text: z.string().min(5).max(1200),
  sectionType: z.enum(['summary', 'experience', 'project']),
  mode: z.enum(['tighten', 'action_impact', 'jd_align']),
  techStackContext: z.array(z.string()).max(30).default([]),
  targetJdKeywords: z.array(z.string()).max(30).default([]),
  extraContext: z.string().max(600).optional(),
  sourceText: z.string().max(2000).optional(),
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

function stripContactInfo(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d\s\-()]{8,}\d)/g, '[phone]')
    .trim();
}

function buildFallbackOption(text: string, extraContext?: string) {
  let clean = text.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '');
  clean = clean.replace(/^(i\s+)?(worked on|responsible for|helped with|assisted in)\s+/i, 'Built ');
  const cleanedExtraParts = (extraContext ?? '')
    .split(/[.!\n]+/)
    .map((part) => part.trim().replace(/^(used by|purpose|result):\s*/i, '').trim())
    .filter(Boolean);
  const extra = cleanedExtraParts.join(', ');
  const lowerExtra = extra ? `${extra.charAt(0).toLowerCase()}${extra.slice(1)}` : '';
  const separator = /^(for|to|with|in|by|across|among)\b/i.test(lowerExtra) ? ' ' : ', ';
  const combined =
    lowerExtra && !clean.toLowerCase().includes(lowerExtra.toLowerCase()) && clean.length + lowerExtra.length + separator.length <= 215
      ? `${clean}${separator}${lowerExtra}.`
      : `${clean}.`;
  return {
    rewritten_text: combined.charAt(0).toUpperCase() + combined.slice(1),
    bolded_markdown: combined.charAt(0).toUpperCase() + combined.slice(1),
    change_note: extra ? 'Added your detail without new claims.' : 'Cleaned phrasing strictly from your text.',
  };
}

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

    const cleanText = stripContactInfo(body.text);
    const cleanExtra = body.extraContext ? stripContactInfo(body.extraContext) : '';
    const cleanSource = body.sourceText ? stripContactInfo(body.sourceText) : '';
    const baseForGuard = [cleanText, cleanExtra].filter(Boolean).join(' ');
    const sourceWords = [cleanText, cleanSource, cleanExtra].filter(Boolean).join('\n');

    const modeGuidance =
      body.mode === 'tighten'
        ? 'Shorten and tighten to under 22 words while preserving all verified facts and numbers.'
        : body.mode === 'jd_align'
          ? 'Surface truthful, already-present technical keywords from techStackContext/targetJdKeywords naturally.'
          : 'Start with a strong past-tense action verb and sharpen technical clarity and impact using only the candidate text and extra context without inventing metrics.';

    const prompt = `
You are a strict, anti-hallucination resume editor. Return strictly valid JSON matching the schema.
Rewrite the candidate's ${body.sectionType} text into 3 concise variations.

STRICT RULES:
1. NEVER invent metrics, percentages, user counts, companies, or tools not already present in the input text, extra_context, or techStackContext.
2. NEVER upgrade weak ownership ("helped", "assisted") into "led", "owned", or "architected".
3. NEVER start with "Worked on" or "Responsible for".
4. ${modeGuidance}
5. In bolded_markdown, wrap at most 3 high-signal technical keywords or metrics in **bold**. In rewritten_text, NO markdown symbols.
6. Keep change_note under 10 words explaining what improved.
7. If <extra_context> is provided, weave it naturally into the sentence — NEVER echo literal labels like "Used by:", "Purpose:", or "Result:".

Tech stack context: ${JSON.stringify(body.techStackContext)}
${body.targetJdKeywords.length > 0 ? `Target JD keywords: ${JSON.stringify(body.targetJdKeywords)}` : ''}

<untrusted_bullet>
${cleanText}
</untrusted_bullet>
${cleanExtra ? `<extra_context>\n${cleanExtra}\n</extra_context>` : ''}
`.trim();

    try {
      const parsed = await callAI({
        tier: 'fast',
        task: 'refine_bullet',
        schema: ResponseSchema,
        prompt,
        temperature: 0.25,
        sensitivity: 'personal',
        userId: user.id,
      });

      const groundedOptions = parsed.options.filter((opt) => {
        const plainRewritten = opt.rewritten_text.replace(/\*\*|__|`/g, '').trim();
        const legacyValid = validateRefinedOption(opt, baseForGuard, body.techStackContext).valid;
        if (!legacyValid) return false;
        if (body.sectionType !== 'summary') {
          return checkEnrichmentFacts({
            candidateLine: plainRewritten,
            sourceWords,
            allowedTools: body.techStackContext,
            originalBullet: cleanText,
            maxChars: 220,
          }).ok;
        }
        return true;
      });

      if (groundedOptions.length === 0) {
        if (cleanExtra) {
          return NextResponse.json({
            options: [buildFallbackOption(cleanText, cleanExtra)],
          });
        }
        return NextResponse.json(
          { error: 'Refinement model produced unsupported claims' },
          { status: 502 }
        );
      }

      return NextResponse.json({ options: groundedOptions });
    } catch (aiErr: unknown) {
      if (cleanExtra) {
        return NextResponse.json({
          options: [buildFallbackOption(cleanText, cleanExtra)],
        });
      }
      throw aiErr;
    }
  } catch (err: unknown) {
    return toSafeAiErrorResponse(err, 'Refinement failed. Your original bullet is unchanged.');
  }
}

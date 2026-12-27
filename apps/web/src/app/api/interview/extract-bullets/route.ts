import { NextResponse } from 'next/server';

export const maxDuration = 60;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { callAI } from '@/lib/ai/provider';
import { toSafeAiErrorResponse } from '@/lib/ai/httpError';
import { checkEnrichmentFacts } from '@trace/match-core';

const RequestSchema = z.object({
  sessionId: z.string().uuid(),
  applicationId: z.string().uuid(),
});

const ExtractBulletsResponseSchema = z.object({
  bullets: z
    .array(
      z.object({
        bullet: z.string().min(1).max(260),
        source_quote: z.string().min(1).max(400),
        suggested_section: z.enum(['project', 'experience']),
      })
    )
    .max(4),
});

interface TranscriptTurn {
  role?: string;
  text?: string;
}

function sanitizePlain(text: string): string {
  return text.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
}

function normalizeForQuote(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isQuoteGrounded(quote: string, corpus: string): boolean {
  const normQuote = normalizeForQuote(quote);
  if (normQuote.length < 6) return false;
  return normalizeForQuote(corpus).includes(normQuote);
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

    const rawBody = await req.json().catch(() => null);
    const parsedBody = RequestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        { error: 'Invalid request payload', details: parsedBody.error.issues },
        { status: 400 }
      );
    }

    const allowed = await checkRateLimit(user.id, 'interview_extract', 15);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (15/hour). Please try again later.' },
        { status: 429 }
      );
    }

    const { data: session, error: sessionErr } = await supabase
      .from('interview_sessions')
      .select('id, application_id, transcript_json')
      .eq('id', parsedBody.data.sessionId)
      .eq('application_id', parsedBody.data.applicationId)
      .eq('user_id', user.id)
      .single();

    if (sessionErr || !session) {
      return NextResponse.json({ error: 'Interview session not found' }, { status: 404 });
    }

    const turns = Array.isArray(session.transcript_json)
      ? (session.transcript_json as TranscriptTurn[])
      : [];
    const candidateAnswers = turns
      .filter((t) => t?.role === 'user' && typeof t.text === 'string' && t.text.trim().length > 0)
      .map((t) => t.text!.trim());

    const candidateCorpus = candidateAnswers.join('\n');
    if (candidateAnswers.length === 0 || candidateCorpus.length < 20) {
      return NextResponse.json(
        { error: 'Answer at least one interview question before extracting bullets.' },
        { status: 422 }
      );
    }

    const aiResult = await callAI({
      tier: 'fast',
      task: 'interview_extract_bullets',
      schema: ExtractBulletsResponseSchema,
      system:
        'Extract 1 to 3 concise, plain-text resume bullets derived ONLY from <candidate_answers>. Return strictly valid JSON matching the schema. Every item MUST include a verbatim source_quote copied word-for-word from <candidate_answers>. Never invent numbers, metrics, tools, technologies, or stronger ownership verbs (such as led/architected/owned) that the candidate did not explicitly state. Never use markdown.',
      prompt: `<candidate_answers>\n${candidateCorpus}\n</candidate_answers>`,
      temperature: 0.2,
      sensitivity: 'personal',
      userId: user.id,
    });

    const validatedBullets: Array<{
      bullet: string;
      source_quote: string;
      suggested_section: 'project' | 'experience';
    }> = [];
    let rejectedCount = 0;

    for (const item of aiResult.bullets ?? []) {
      const cleanBullet = sanitizePlain(item.bullet);
      const cleanQuote = item.source_quote.trim();
      if (!cleanBullet || !isQuoteGrounded(cleanQuote, candidateCorpus)) {
        rejectedCount++;
        continue;
      }
      const check = checkEnrichmentFacts({
        candidateLine: cleanBullet,
        sourceWords: candidateCorpus,
        allowedTools: [],
      });
      if (!check.ok) {
        rejectedCount++;
        continue;
      }
      validatedBullets.push({
        bullet: cleanBullet,
        source_quote: cleanQuote,
        suggested_section: item.suggested_section,
      });
    }

    return NextResponse.json({
      bullets: validatedBullets,
      rejectedCount,
    });
  } catch (err: unknown) {
    return toSafeAiErrorResponse(
      err,
      'Could not extract bullets from this interview transcript. Please retry.'
    );
  }
}

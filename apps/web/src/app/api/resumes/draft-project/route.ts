import { NextResponse } from 'next/server';

export const maxDuration = 30;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { callAI } from '@/lib/ai/provider';
import { checkEnrichmentFacts } from '@trace/match-core';

const RequestSchema = z.object({
  name: z.string().min(1).max(160),
  rawDescription: z.string().min(10).max(2000),
  tools: z.array(z.string().max(60)).max(20).default([]),
  result: z.string().max(400).optional(),
  answers: z
    .array(
      z.object({
        question: z.string().max(240),
        answer: z.string().max(400),
      })
    )
    .max(5)
    .default([]),
  kind: z.enum(['project', 'experience']).default('project'),
});

const ResponseSchema = z.object({
  description: z.string().max(220),
  bullets: z.array(z.string().max(240)).min(1).max(3),
  questions: z.array(z.string().max(200)).max(3).default([]),
});

function stripContactInfo(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d\s\-()]{8,}\d)/g, '[phone]')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanSentence(raw: string): string {
  let s = raw.trim().replace(/\s+/g, ' ');
  s = s.replace(/^[•\-*]\s*/, '');
  // Avoid weak openers deterministically
  s = s.replace(/^(i\s+)?(worked on|responsible for|helped with|assisted in)\s+/i, 'Built ');
  s = s.replace(/^i\s+(made|built|created|developed|designed|implemented|wrote|deployed|set up)\s+/i, (_, v: string) => {
    const map: Record<string, string> = {
      made: 'Built',
      built: 'Built',
      created: 'Created',
      developed: 'Developed',
      designed: 'Designed',
      implemented: 'Implemented',
      wrote: 'Wrote',
      deployed: 'Deployed',
      'set up': 'Configured',
    };
    return `${map[v.toLowerCase()] ?? 'Built'} `;
  });
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += '.';
  return s;
}

function buildDeterministicDraft({
  name,
  rawDescription,
  tools,
  result,
  answers,
}: {
  name: string;
  rawDescription: string;
  tools: string[];
  result?: string;
  answers: Array<{ question: string; answer: string }>;
}) {
  const cleanTools = tools.map((t) => t.trim()).filter(Boolean);
  const baseDesc = cleanSentence(rawDescription);

  const missingTools = cleanTools.filter((tool) => {
    const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(tool)}(?![a-z0-9])`, 'i');
    return !re.test(baseDesc);
  });

  const firstBulletBase = baseDesc.replace(/[.!?]+$/, '');
  const bullet1 =
    missingTools.length > 0 && `${firstBulletBase} using ${missingTools.join(', ')}.`.length <= 215
      ? `${firstBulletBase} using ${missingTools.join(', ')}.`
      : baseDesc;

  const bullets: string[] = [bullet1].filter(Boolean);

  if (result?.trim()) {
    const resLine = cleanSentence(result);
    if (resLine && resLine.toLowerCase() !== bullet1.toLowerCase()) {
      bullets.push(resLine);
    }
  }

  for (const qa of answers) {
    const ans = qa.answer.trim();
    if (!ans || bullets.length >= 3) continue;
    const ansLine = cleanSentence(ans);
    if (ansLine && !bullets.some((b) => b.toLowerCase() === ansLine.toLowerCase())) {
      bullets.push(ansLine);
    }
  }

  const description = baseDesc.length <= 160 ? baseDesc : `${name} built by the candidate${cleanTools.length ? ` with ${cleanTools.slice(0, 3).join(', ')}` : ''}.`;

  const questions: string[] = [];
  if (!answers.some((a) => a.answer.trim())) {
    questions.push('Who used this project or what problem did it solve? Skip if unsure.');
    if (!result?.trim()) {
      questions.push('Any measurable outcome or deployment link? Skip if unsure.');
    }
  }

  return {
    description,
    bullets: bullets.slice(0, 3),
    questions,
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

    const allowed = await checkRateLimit(user.id, 'draft-project', 30);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (30/hour). Please wait a bit before drafting more items.' },
        { status: 429 }
      );
    }

    let body: z.infer<typeof RequestSchema>;
    try {
      body = RequestSchema.parse(await req.json());
    } catch {
      return NextResponse.json(
        { error: 'Provide a project name and at least 10 characters describing what you built.' },
        { status: 400 }
      );
    }

    const cleanName = stripContactInfo(body.name);
    const cleanRawDesc = stripContactInfo(body.rawDescription);
    const cleanResult = body.result ? stripContactInfo(body.result) : '';
    const cleanTools = body.tools.map((t) => stripContactInfo(t)).filter(Boolean);
    const cleanAnswers = body.answers
      .map((a) => ({
        question: stripContactInfo(a.question),
        answer: stripContactInfo(a.answer),
      }))
      .filter((a) => a.answer.length > 0);

    const sourceWords = [
      cleanName,
      cleanRawDesc,
      cleanResult,
      ...cleanAnswers.map((a) => a.answer),
    ]
      .filter(Boolean)
      .join('\n');

    const fallback = buildDeterministicDraft({
      name: cleanName,
      rawDescription: cleanRawDesc,
      tools: cleanTools,
      result: cleanResult,
      answers: cleanAnswers,
    });

    const prompt = `
You are a strict, honest resume editor. Return strictly valid JSON matching the schema.
Turn the candidate's own messy words into:
- description: ONE concise line describing the ${body.kind} (max 140 chars).
- bullets: 2 or 3 crisp resume bullets using past-tense action verb + what + how (tools) + purpose/result (max 210 chars each).
- questions: 1 or 2 short follow-up questions for missing real details (e.g. "How many people used it? Skip if unsure."). If all details are already clear, return [].

STRICT FACT RULES:
1. NEVER invent numbers, percentages, user counts, companies, links, or tools not in the candidate's words or allowed tools list.
2. NEVER upgrade weak ownership ("helped", "assisted") into "led", "owned", or "architected".
3. NEVER start a bullet with "Worked on", "Responsible for", "Helped with", or "Assisted in".
4. NO markdown symbols (**bold**, __italic__, backticks, headings).
5. There is NO job description here. Write strictly from the candidate's own words.

${body.kind === 'experience' ? 'Role / Item' : 'Project Name'}: ${cleanName}
Allowed Tools: ${JSON.stringify(cleanTools)}
Candidate's own words:
<candidate_words>
${cleanRawDesc}
</candidate_words>
${cleanResult ? `Result stated by candidate:\n<result>\n${cleanResult}\n</result>` : ''}
${cleanAnswers.length > 0 ? `Answers to follow-up questions:\n${JSON.stringify(cleanAnswers)}` : ''}
`.trim();

    try {
      const parsed = await callAI({
        tier: 'fast',
        task: 'draft_project',
        schema: ResponseSchema,
        prompt,
        temperature: 0.2,
        sensitivity: 'personal',
        userId: user.id,
      });

      const validBullets = parsed.bullets
        .map((b) => b.replace(/\*\*|__|`/g, '').trim())
        .filter(
          (candidateLine) =>
            checkEnrichmentFacts({
              candidateLine,
              sourceWords,
              allowedTools: cleanTools,
              maxChars: 220,
            }).ok
        );

      if (validBullets.length === 0) {
        return NextResponse.json({
          ...fallback,
          usedFallback: true,
        });
      }

      const descCheck = checkEnrichmentFacts({
        candidateLine: parsed.description.replace(/\*\*|__|`/g, '').trim(),
        sourceWords,
        allowedTools: cleanTools,
        maxChars: 220,
      });

      return NextResponse.json({
        description: descCheck.ok
          ? parsed.description.replace(/\*\*|__|`/g, '').trim()
          : fallback.description,
        bullets: validBullets.slice(0, 3),
        questions: parsed.questions.slice(0, 2),
        usedFallback: false,
      });
    } catch {
      // Never block the Studio if AI is slow, rate-limited, or unavailable.
      return NextResponse.json({
        ...fallback,
        usedFallback: true,
      });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to draft project bullets.' },
      { status: 500 }
    );
  }
}

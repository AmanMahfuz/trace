import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { callAI } from '@/lib/ai/provider';
import { checkEnrichmentFacts } from '@trace/match-core';

const HistoryItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(1200),
});

const BulletRefSchema = z.object({
  id: z.string().min(1).max(120),
  text: z.string().max(320),
});

const ResumeContextSchema = z.object({
  title: z.string().max(160).default(''),
  summary: z.string().max(1000).default(''),
  skills: z.array(z.string().max(80)).max(60).default([]),
  experience: z
    .array(
      z.object({
        id: z.string().max(120).optional(),
        role: z.string().max(140).default(''),
        company: z.string().max(140).default(''),
        dates: z.string().max(80).default(''),
        technologies: z.array(z.string().max(60)).max(25).default([]),
        bullets: z.array(BulletRefSchema).max(15).default([]),
      })
    )
    .max(12)
    .default([]),
  projects: z
    .array(
      z.object({
        id: z.string().max(120).optional(),
        name: z.string().max(140).default(''),
        tech: z.array(z.string().max(60)).max(25).default([]),
        dates: z.string().max(80).default(''),
        bullets: z.array(BulletRefSchema).max(15).default([]),
      })
    )
    .max(12)
    .default([]),
  education: z
    .array(
      z.object({
        degree: z.string().max(120).default(''),
        branch: z.string().max(120).default(''),
        institution: z.string().max(160).default(''),
      })
    )
    .max(6)
    .default([]),
});

const RequestSchema = z.object({
  message: z.string().min(3).max(2000),
  history: z.array(HistoryItemSchema).max(8).default([]),
  resumeContext: ResumeContextSchema,
});

// Flat single-object patch schema so Gemini and Groq structured JSON outputs stay compatible.
const PatchSchema = z.object({
  action: z.enum(['add_project', 'add_experience', 'update_bullet', 'update_summary', 'add_skills']),
  source_quote: z.string().max(240).default(''),
  // add_project / add_experience fields
  name: z.string().max(120).optional(),
  description: z.string().max(180).optional(),
  role: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
  employmentType: z.string().max(40).optional(),
  dates: z.string().max(60).optional(),
  tech: z.array(z.string().max(50)).max(12).optional(),
  bullets: z.array(z.string().max(220)).max(3).optional(),
  // update_bullet targets by stable bulletId (never positional index)
  bulletId: z.string().max(120).optional(),
  after: z.string().max(520).optional(),
  // add_skills fields
  skills: z.array(z.string().max(50)).max(12).optional(),
});

const ResponseSchema = z.object({
  reply: z.string().max(600),
  followUpQuestion: z.string().max(240).nullable().optional(),
  patches: z.array(PatchSchema).max(3).default([]),
});

export interface ValidatedCopilotPatch {
  action: 'add_project' | 'add_experience' | 'update_bullet' | 'update_summary' | 'add_skills';
  source_quote: string;
  before?: string;
  payload: Record<string, unknown>;
}

function stripContactInfo(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d\s\-()]{8,}\d)/g, '[phone]')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

/** Ensures every displayed "Based on:" quote actually appears verbatim in user/resume text. */
function isQuoteGrounded(quote: string, corpus: string): boolean {
  const normQuote = normalizeForQuote(quote);
  if (normQuote.length < 4) return false;
  return normalizeForQuote(corpus).includes(normQuote);
}

export async function POST(req: Request) {
  const enabled =
    process.env.ENABLE_COPILOT === 'true' ||
    process.env.NEXT_PUBLIC_ENABLE_COPILOT === 'true';
  if (!enabled) {
    return NextResponse.json({ error: 'Trace Copilot is currently disabled.' }, { status: 404 });
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const allowed = await checkRateLimit(user.id, 'copilot', 15);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (15/hour). Please wait a bit before sending more messages.' },
        { status: 429 }
      );
    }

    let body: z.infer<typeof RequestSchema>;
    try {
      body = RequestSchema.parse(await req.json());
    } catch {
      return NextResponse.json(
        { error: 'Please enter a short message describing what you want to add or update.' },
        { status: 400 }
      );
    }

    const cleanMessage = stripContactInfo(body.message);
    const cleanHistory = body.history.map((h) => ({
      role: h.role,
      content: stripContactInfo(h.content),
    }));
    const ctx = body.resumeContext;

    const userWords = [
      cleanMessage,
      ...cleanHistory.filter((h) => h.role === 'user').map((h) => h.content),
    ].join('\n');

    const bulletIndexById = new Map<
      string,
      { section: 'project' | 'experience'; itemLabel: string; text: string; tools: string[] }
    >();
    for (const proj of ctx.projects) {
      for (const b of proj.bullets) {
        bulletIndexById.set(b.id, {
          section: 'project',
          itemLabel: proj.name || 'Project',
          text: b.text,
          tools: proj.tech,
        });
      }
    }
    for (const exp of ctx.experience) {
      for (const b of exp.bullets) {
        bulletIndexById.set(b.id, {
          section: 'experience',
          itemLabel: [exp.role, exp.company].filter(Boolean).join(' — ') || 'Experience',
          text: b.text,
          tools: exp.technologies,
        });
      }
    }

    const resumeFacts = [
      ctx.title,
      ctx.summary,
      ctx.skills.join(', '),
      ...ctx.education.map((e) => [e.degree, e.branch, e.institution].filter(Boolean).join(' ')),
      ...ctx.experience.flatMap((e) => [
        e.role,
        e.company,
        e.dates,
        e.technologies.join(', '),
        ...e.bullets.map((b) => b.text),
      ]),
      ...ctx.projects.flatMap((p) => [
        p.name,
        p.tech.join(', '),
        p.dates,
        ...p.bullets.map((b) => b.text),
      ]),
    ]
      .filter(Boolean)
      .join('\n');

    const sourceWords = `${userWords}\n${resumeFacts}`;

    const prompt = `
You are Trace Copilot, a strict, fact-locked resume editor. Return strictly valid JSON matching the schema.
Turn the candidate's message into a short reply plus optional structured resume patches the candidate can apply in 1 click.

SUPPORTED ACTIONS (use ONLY when the candidate explicitly asks or provides real facts):
1. "add_project": { action, source_quote, name, description, dates, tech, bullets (1-3 crisp lines) }
2. "add_experience": { action, source_quote, role, company, employmentType, dates, tech, bullets (1-3 crisp lines) }
3. "update_bullet": { action, source_quote, bulletId (exact id from Current Resume), after }
4. "update_summary": { action, source_quote, after }
5. "add_skills": { action, source_quote, skills (array of strings explicitly stated by candidate) }

STRICT FACT RULES:
1. NEVER invent numbers, percentages, user counts, companies, dates, or tools not stated in the candidate's messages or existing resume.
2. NEVER upgrade weak ownership ("helped", "assisted") into "led", "owned", or "architected".
3. NEVER start bullets with "Worked on", "Responsible for", "Helped with", or "Assisted in".
4. NO markdown symbols (**bold**, __italic__, backticks).
5. VERY THIN INPUT (e.g. "made a todo app" with no tools, users, or features): return patches: [] and set followUpQuestion to ONE crisp question (e.g. "What tools did you use, and was it for yourself, a class, or real users?"). Do NOT invent a rich bullet.
6. TARGET ROLE REQUEST WITH NO EVIDENCE (e.g. "make my resume better for a DevOps job"): return patches: [], plainly refuse to invent skills or change the headline, and ask what real work (if any) they have done in that area.
7. source_quote MUST be a short exact verbatim quote copied directly from the candidate's message or resume.
8. There is NO job description here. Never guess job keywords.
9. Keep reply concise (1-2 sentences).

Current Resume (use exact bullet "id" values for update_bullet):
${JSON.stringify(ctx)}

Recent conversation:
${JSON.stringify(cleanHistory)}

Candidate message:
<candidate_message>
${cleanMessage}
</candidate_message>
`.trim();

    try {
      const parsed = await callAI({
        tier: 'fast',
        task: 'resume_copilot',
        schema: ResponseSchema,
        prompt,
        temperature: 0.2,
        sensitivity: 'personal',
        userId: user.id,
      });

      const validPatches: ValidatedCopilotPatch[] = [];

      for (const p of parsed.patches) {
        const sourceQuote = sanitizePlain(p.source_quote || '').slice(0, 200);
        // Reject any patch whose source_quote cannot be verified verbatim in user/resume text.
        if (!isQuoteGrounded(sourceQuote, sourceWords)) continue;

        if (p.action === 'add_project') {
          const name = sanitizePlain(p.name || '');
          const tech = (p.tech ?? []).map(sanitizePlain).filter(Boolean);
          const allowedTools = [...tech, ...ctx.skills];
          const bullets = (p.bullets ?? [])
            .map(sanitizePlain)
            .filter(
              (b) =>
                checkEnrichmentFacts({
                  candidateLine: b,
                  sourceWords,
                  allowedTools,
                  maxChars: 220,
                }).ok
            );
          if (!name || bullets.length === 0) continue;
          validPatches.push({
            action: 'add_project',
            source_quote: sourceQuote,
            payload: {
              name,
              description: sanitizePlain(p.description || ''),
              dates: sanitizePlain(p.dates || ''),
              tech,
              bullets,
              sourceText: cleanMessage,
            },
          });
        } else if (p.action === 'add_experience') {
          const role = sanitizePlain(p.role || '');
          const company = sanitizePlain(p.company || '');
          const tech = (p.tech ?? []).map(sanitizePlain).filter(Boolean);
          const allowedTools = [...tech, ...ctx.skills];
          const bullets = (p.bullets ?? [])
            .map(sanitizePlain)
            .filter(
              (b) =>
                checkEnrichmentFacts({
                  candidateLine: b,
                  sourceWords,
                  allowedTools,
                  maxChars: 220,
                }).ok
            );
          if (!role || !company || bullets.length === 0) continue;
          validPatches.push({
            action: 'add_experience',
            source_quote: sourceQuote,
            payload: {
              role,
              company,
              employmentType: sanitizePlain(p.employmentType || ''),
              dates: sanitizePlain(p.dates || ''),
              technologies: tech,
              bullets,
              sourceText: cleanMessage,
            },
          });
        } else if (p.action === 'update_bullet') {
          const bulletId = (p.bulletId || '').trim();
          const target = bulletIndexById.get(bulletId);
          const after = sanitizePlain(p.after || '');
          if (!target || !after) continue;
          const check = checkEnrichmentFacts({
            candidateLine: after,
            sourceWords,
            allowedTools: [...target.tools, ...ctx.skills],
            originalBullet: target.text,
            maxChars: 220,
          });
          if (!check.ok) continue;
          validPatches.push({
            action: 'update_bullet',
            source_quote: sourceQuote,
            before: target.text,
            payload: {
              bulletId,
              section: target.section,
              itemLabel: target.itemLabel,
              after,
            },
          });
        } else if (p.action === 'update_summary') {
          const after = sanitizePlain(p.after || '');
          if (after.length < 20) continue;
          const check = checkEnrichmentFacts({
            candidateLine: after,
            sourceWords,
            allowedTools: ctx.skills,
            originalBullet: ctx.summary || undefined,
            maxChars: 520,
          });
          if (!check.ok) continue;
          validPatches.push({
            action: 'update_summary',
            source_quote: sourceQuote,
            before: ctx.summary,
            payload: { after },
          });
        } else if (p.action === 'add_skills') {
          const skills = (p.skills ?? [])
            .map(sanitizePlain)
            .filter(Boolean)
            .filter((skill) => {
              const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(skill)}(?![a-z0-9])`, 'i');
              return re.test(userWords);
            });
          if (skills.length === 0) continue;
          validPatches.push({
            action: 'add_skills',
            source_quote: sourceQuote,
            payload: { skills },
          });
        }
      }

      return NextResponse.json({
        reply: sanitizePlain(parsed.reply || 'Here is what I prepared based on your words.'),
        followUpQuestion: parsed.followUpQuestion ? sanitizePlain(parsed.followUpQuestion) : null,
        patches: validPatches,
      });
    } catch {
      return NextResponse.json({
        reply:
          'I could not reach the AI right now. You can still use Quick Add directly in Projects or Experience without losing anything.',
        followUpQuestion: null,
        patches: [],
      });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Copilot failed. Please try again.' },
      { status: 500 }
    );
  }
}

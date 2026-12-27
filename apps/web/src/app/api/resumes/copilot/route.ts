import { NextResponse } from 'next/server';

export const maxDuration = 30;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { callAI } from '@/lib/ai/provider';
import { checkEnrichmentFacts, dictionaryTermsIn } from '@trace/match-core';
import {
  findMatchingEducationIndex,
  normalizeDegreeCode,
  parseEducationFromText,
  parseEducationUpdateFromText,
} from '@trace/shared';

const HistoryItemSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().max(1200),
});

const BulletRefSchema = z.object({
  id: z.string().min(1).max(120),
  text: z.string().max(320),
});

const EducationRefSchema = z.object({
  id: z.string().max(120).optional(),
  degree: z.string().max(120).default(''),
  branch: z.string().max(120).default(''),
  institution: z.string().max(160).default(''),
  university: z.string().max(160).default(''),
  dates: z.string().max(80).default(''),
  score: z.string().max(40).default(''),
  scoreType: z.string().max(30).default('CGPA'),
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
  education: z.array(EducationRefSchema).max(8).default([]),
  certifications: z.array(z.string().max(200)).max(20).default([]),
  achievements: z.array(z.string().max(240)).max(20).default([]),
});

const RequestSchema = z.object({
  message: z.string().min(3).max(2000),
  history: z.array(HistoryItemSchema).max(8).default([]),
  resumeContext: ResumeContextSchema,
});

// Flat single-object patch schema so Gemini and Groq structured JSON outputs stay compatible.
const PatchSchema = z.object({
  action: z.enum([
    'add_project',
    'add_experience',
    'update_bullet',
    'update_summary',
    'add_skills',
    'add_education',
    'update_education',
    'add_certification',
    'add_achievement',
  ]),
  source_quote: z.string().max(240).default(''),
  // add_project / add_experience fields
  name: z.string().max(160).optional(),
  description: z.string().max(240).optional(),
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
  // education fields
  targetIndex: z.number().int().min(0).optional(),
  degree: z.string().max(100).optional(),
  branch: z.string().max(120).optional(),
  institution: z.string().max(160).optional(),
  university: z.string().max(160).optional(),
  score: z.string().max(40).optional(),
  scoreType: z.string().max(30).optional(),
  // certification fields
  issuer: z.string().max(140).optional(),
  credential: z.string().max(200).optional(),
  // achievement fields
  detail: z.string().max(240).optional(),
});

// Note: AI's reply text is NEVER shown directly to the user — the server writes status messages deterministically.
const ResponseSchema = z.object({
  followUpQuestion: z.string().max(600).nullable().optional(),
  suggestedSection: z
    .enum([
      'basics',
      'summary',
      'education',
      'skills',
      'projects',
      'experience',
      'certifications',
      'achievements',
    ])
    .nullable()
    .optional()
    .catch(null),
  patches: z
    .array(PatchSchema)
    .max(3)
    .nullable()
    .optional()
    .transform((v) => v ?? []),
});

export type CopilotAction =
  | 'add_project'
  | 'add_experience'
  | 'update_bullet'
  | 'update_summary'
  | 'add_skills'
  | 'add_education'
  | 'update_education'
  | 'add_certification'
  | 'add_achievement';

export type SuggestedSectionKey =
  | 'basics'
  | 'summary'
  | 'education'
  | 'skills'
  | 'projects'
  | 'experience'
  | 'certifications'
  | 'achievements';

const SECTION_TAB_LABELS: Record<SuggestedSectionKey, string> = {
  basics: 'Profile',
  summary: 'Summary',
  education: 'Education',
  skills: 'Skills',
  projects: 'Projects',
  experience: 'Experience',
  certifications: 'Certifications',
  achievements: 'Achievements',
};

export interface ValidatedCopilotPatch {
  action: CopilotAction;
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

function isQuoteGrounded(quote: string, corpus: string): boolean {
  const normQuote = normalizeForQuote(quote);
  if (normQuote.length < 4) return false;
  return normalizeForQuote(corpus).includes(normQuote);
}

function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:\.\d+)?/g) ?? []);
}

function onlyKnownNumbers(candidate: string, corpus: string): boolean {
  const known = new Set(numbersIn(corpus));
  return numbersIn(candidate).every((n) => known.has(n));
}

function detectSuggestedSection(text: string): SuggestedSectionKey | null {
  if (/\b(education|degree|college|university|b\.?\s*sc|m\.?\s*sc|b\.?\s*tech|bca|mca|mba|cgpa|gpa)\b/i.test(text)) {
    return 'education';
  }
  if (/\b(certif|certificate|certification|aws certified|coursera|udemy)\b/i.test(text)) {
    return 'certifications';
  }
  if (/\b(achieve|award|won|winner|hackathon|rank|top \d|prize|medal)\b/i.test(text)) {
    return 'achievements';
  }
  if (/\b(intern|internship|job|worked at|company|experience|freelance)\b/i.test(text)) {
    return 'experience';
  }
  if (/\b(project|built|app|website|api|repo|github)\b/i.test(text)) {
    return 'projects';
  }
  if (/\b(skill|know|technology|tool|stack)\b/i.test(text)) {
    return 'skills';
  }
  if (/\b(summary|bio|about me|headline|title)\b/i.test(text)) {
    return 'summary';
  }
  return null;
}

function buildAppResponse({
  patches = [],
  followUpQuestions = [],
  suggestedSection = null,
  aiUnavailable = false,
  timedOut = false,
}: {
  patches?: ValidatedCopilotPatch[];
  followUpQuestions?: string[];
  suggestedSection?: SuggestedSectionKey | null;
  aiUnavailable?: boolean;
  timedOut?: boolean;
}) {
  let statusMessage = '';
  if (patches.length === 1) {
    statusMessage = "Here's a card to review.";
  } else if (patches.length > 1) {
    statusMessage = `Here are ${patches.length} cards to review.`;
  } else if (followUpQuestions.length > 0) {
    statusMessage = '';
  } else if (timedOut) {
    statusMessage =
      'Trace Copilot took too long to respond. Please try again or edit any section directly in the Studio.';
  } else if (aiUnavailable) {
    statusMessage =
      'AI is temporarily unavailable. You can still edit every section directly in the Studio.';
  } else if (suggestedSection) {
    statusMessage = `I couldn't do that yet. You can add it in the ${SECTION_TAB_LABELS[suggestedSection]} tab.`;
  } else {
    statusMessage = "I couldn't do that yet. You can edit any section directly in the Studio tabs.";
  }

  return NextResponse.json({
    statusMessage,
    // Kept empty so no legacy caller ever renders AI-invented status wording.
    reply: statusMessage,
    followUpQuestions: followUpQuestions.slice(0, 2),
    followUpQuestion: followUpQuestions[0] ?? null,
    suggestedSection,
    patches,
    aiUnavailable,
  });
}

function isSkillAlreadyProven(skill: string, ctx: z.infer<typeof ResumeContextSchema>): boolean {
  const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(skill)}(?![a-z0-9])`, 'i');
  const proofText = [
    ...ctx.projects.flatMap((p) => [...p.tech, ...p.bullets.map((b) => b.text)]),
    ...ctx.experience.flatMap((e) => [...e.technologies, ...e.bullets.map((b) => b.text)]),
  ].join('\n');
  return re.test(proofText);
}

function hasContextOfUse(text: string): boolean {
  return /\b(used|using|built|made|deployed|worked|created|during|in my|for my|at my|project|internship|job|class|course|hackathon)\b/i.test(
    text
  );
}

export async function POST(req: Request) {
  const enabled =
    process.env.ENABLE_COPILOT !== 'false' &&
    process.env.NEXT_PUBLIC_ENABLE_COPILOT !== 'false';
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

    // ---------------- Deterministic Path A: Bare skill request without proof ----------------
    const isBareSkillRequest =
      /^\s*(?:please\s+)?(?:add|put|include|i\s+know|list)\b/i.test(cleanMessage) &&
      !/\b(project|experience|internship|job|degree|education|university|college|b\.?\s*sc|b\.?\s*tech|certif|achieve|award|summary)\b/i.test(
        cleanMessage
      );
    if (isBareSkillRequest) {
      const mentionedSkills = dictionaryTermsIn(cleanMessage);
      if (mentionedSkills.length > 0 && !hasContextOfUse(cleanMessage)) {
        const unproven = mentionedSkills.filter((s) => !isSkillAlreadyProven(s, ctx));
        if (unproven.length > 0) {
          const label = unproven.slice(0, 2).join(' and ');
          return buildAppResponse({
            patches: [],
            followUpQuestions: [
              `Where have you used ${label}? (Name a project, internship, or class — or skip if you're still learning it.)`,
            ],
            suggestedSection: 'skills',
          });
        }
      }
    }

    // ---------------- Deterministic Path B: Education add / update / vague degree ----------------
    const parsedEdu = parseEducationFromText(cleanMessage);
    if (parsedEdu) {
      if (parsedEdu.isVagueDegree) {
        return buildAppResponse({
          patches: [],
          followUpQuestions: parsedEdu.missingQuestions,
          suggestedSection: 'education',
        });
      }

      if (parsedEdu.degree && isQuoteGrounded(parsedEdu.sourceQuote, cleanMessage)) {
        const matchIdx = findMatchingEducationIndex(ctx.education, parsedEdu);
        if (matchIdx >= 0) {
          const existing = ctx.education[matchIdx];
          const mergedDates = parsedEdu.dates || existing.dates;
          const mergedScore = parsedEdu.score || existing.score;
          const mergedInst = parsedEdu.institution || existing.institution;
          const mergedUniv = parsedEdu.university || existing.university;
          const mergedBranch = parsedEdu.branch || existing.branch;
          const mergedScoreType = parsedEdu.score ? parsedEdu.scoreType : existing.scoreType;

          return buildAppResponse({
            patches: [
              {
                action: 'update_education',
                source_quote: parsedEdu.sourceQuote,
                before: [existing.degree, existing.branch, existing.institution, existing.dates]
                  .filter(Boolean)
                  .join(' — '),
                payload: {
                  targetIndex: matchIdx,
                  targetLabel: [existing.degree, existing.institution].filter(Boolean).join(' — '),
                  degree: normalizeDegreeCode(parsedEdu.degree || existing.degree),
                  branch: mergedBranch,
                  institution: mergedInst,
                  university: mergedUniv,
                  dates: mergedDates,
                  score: mergedScore,
                  scoreType: mergedScoreType,
                  datesMissing: !mergedDates,
                },
              },
            ],
            followUpQuestions: parsedEdu.missingQuestions,
            suggestedSection: 'education',
          });
        }

        return buildAppResponse({
          patches: [
            {
              action: 'add_education',
              source_quote: parsedEdu.sourceQuote,
              payload: {
                degree: parsedEdu.degree,
                branch: parsedEdu.branch,
                institution: parsedEdu.institution,
                university: parsedEdu.university,
                dates: parsedEdu.dates,
                score: parsedEdu.score,
                scoreType: parsedEdu.scoreType,
                datesMissing: !parsedEdu.dates,
              },
            },
          ],
          followUpQuestions: parsedEdu.missingQuestions,
          suggestedSection: 'education',
        });
      }
    }

    // Follow-up education update (e.g. "I finished in 2021 with 8.1 CGPA")
    if (ctx.education.length > 0) {
      const eduUpdate = parseEducationUpdateFromText(cleanMessage);
      if (eduUpdate && isQuoteGrounded(eduUpdate.sourceQuote, cleanMessage)) {
        let targetIdx = eduUpdate.degreeHint
          ? findMatchingEducationIndex(ctx.education, { degree: eduUpdate.degreeHint })
          : -1;
        if (targetIdx < 0) {
          // Prefer the first existing education entry that is missing dates or score
          targetIdx = ctx.education.findIndex((e) => !e.dates || (eduUpdate.score && !e.score));
        }
        if (targetIdx < 0) targetIdx = 0;

        const existing = ctx.education[targetIdx];
        const nextDates = eduUpdate.dates || existing.dates;
        const nextScore = eduUpdate.score || existing.score;
        const nextScoreType = eduUpdate.scoreType || existing.scoreType;
        const nextInst = eduUpdate.institution || existing.institution;
        const nextUniv = eduUpdate.university || existing.university;

        return buildAppResponse({
          patches: [
            {
              action: 'update_education',
              source_quote: eduUpdate.sourceQuote,
              before: [
                existing.degree,
                existing.branch,
                existing.institution,
                existing.dates || 'Dates missing',
                existing.score,
              ]
                .filter(Boolean)
                .join(' — '),
              payload: {
                targetIndex: targetIdx,
                targetLabel: [existing.degree, existing.institution].filter(Boolean).join(' — '),
                degree: existing.degree,
                branch: existing.branch,
                institution: nextInst,
                university: nextUniv,
                dates: nextDates,
                score: nextScore,
                scoreType: nextScoreType,
                datesMissing: !nextDates,
              },
            },
          ],
          followUpQuestions: !nextDates ? ['When did you finish, or when will you?'] : [],
          suggestedSection: 'education',
        });
      }
    }

    // ---------------- Deterministic Path C: Target-role tailoring without concrete facts ----------------
    const roleTailorMatch = cleanMessage.match(
      /\b(?:make|tailor|optimize|improve|rewrite|adapt|customize|update)\s+(?:my\s+)?resume\b.*\bfor\s+(?:a|an|the)?\s*([a-z0-9+.#/\-\s]{2,40}?)\s+(?:job|role|position|internship|career|opening)\b/i
    );
    const hasConcreteProof =
      /\b(used|using|built|made|deployed|worked\s+(?:at|on)|created|during|in\s+my|for\s+my|at\s+my|project|internship|class|course|hackathon|degree|education|university|college|b\.?\s*sc|b\.?\s*tech|certif|achieve|award|won)\b/i.test(
        cleanMessage
      );
    if (roleTailorMatch && !hasConcreteProof) {
      const roleLabel = sanitizePlain(roleTailorMatch[1] || 'that role').slice(0, 40) || 'that role';
      return buildAppResponse({
        patches: [],
        followUpQuestions: [
          `I can't invent ${roleLabel} experience. What real projects, internships, or tools have you actually used in that area?`,
        ],
        suggestedSection: null,
      });
    }

    // ---------------- LLM Path: Projects, Experience, Bullets, Summary, Certs, Achievements ----------------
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
      ...ctx.education.map((e) =>
        [e.degree, e.branch, e.institution, e.university, e.dates, e.score].filter(Boolean).join(' ')
      ),
      ...ctx.certifications,
      ...ctx.achievements,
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
Do NOT write conversational status text — the app writes status messages itself. Return ONLY structured patches and (if needed) one followUpQuestion.

SUPPORTED ACTIONS (use ONLY when the candidate provides real facts):
1. "add_project": { action, source_quote, name, description, dates, tech, bullets (1-3 crisp lines) }
2. "add_experience": { action, source_quote, role, company, employmentType, dates, tech, bullets (1-3 crisp lines) }
3. "update_bullet": { action, source_quote, bulletId (exact id from Current Resume), after }
4. "update_summary": { action, source_quote, after }
5. "add_skills": { action, source_quote, skills (ONLY when proven in a project/job or user explains where they used it) }
6. "add_certification": { action, source_quote, name, issuer, dates, credential }
7. "add_achievement": { action, source_quote, name (title), dates, detail }

STRICT FACT RULES:
1. NEVER invent numbers, percentages, user counts, companies, dates, or tools not stated in the candidate's message or existing resume.
2. NEVER upgrade weak ownership ("helped", "assisted") into "led", "owned", or "architected".
3. NEVER expand abbreviations (keep "MG University" as "MG University").
4. NEVER start bullets with "Worked on", "Responsible for", "Helped with", or "Assisted in".
5. NO markdown symbols (**bold**, __italic__, backticks).
6. VERY THIN INPUT (e.g. "made a todo app"): return patches: [] and set followUpQuestion to ONE crisp question (e.g. "What tools did you use, and was it for yourself, a class, or real users?").
7. TARGET ROLE WITH NO EVIDENCE (e.g. "make my resume better for a DevOps job"): return patches: [] and ask what real work (if any) they have done in that area.
8. source_quote MUST be a short exact verbatim quote copied directly from the candidate's message or resume.
9. There is NO job description here.

Current Resume:
${JSON.stringify(ctx)}

Recent conversation:
${JSON.stringify(cleanHistory)}

Candidate message:
<candidate_message>
${cleanMessage}
</candidate_message>
`.trim();

    const parsedTimeout = Number(process.env.COPILOT_TIMEOUT_MS);
    const copilotTimeoutMs =
      Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 15_000;
    const controller = new AbortController();
    let timedOut = false;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    const onReqAbort = () => {
      controller.abort();
    };
    if (req.signal?.aborted) {
      return NextResponse.json({ error: 'Request cancelled.' }, { status: 499 });
    }
    req.signal?.addEventListener('abort', onReqAbort, { once: true });

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutTimer = setTimeout(() => {
          timedOut = true;
          controller.abort();
          reject(new Error('Copilot request timed out'));
        }, copilotTimeoutMs);
      });

      const parsed = await Promise.race([
        callAI({
          tier: 'fast',
          task: 'resume_copilot',
          schema: ResponseSchema,
          prompt,
          temperature: 0.2,
          sensitivity: 'personal',
          userId: user.id,
          timeoutMs: Math.min(12_000, copilotTimeoutMs),
          abortSignal: controller.signal,
        }),
        timeoutPromise,
      ]);

      const validPatches: ValidatedCopilotPatch[] = [];
      const extraQuestions: string[] = [];

      for (const p of parsed.patches) {
        const sourceQuote = sanitizePlain(p.source_quote || '').slice(0, 200);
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
          const provenSkills = skills.filter(
            (s) => isSkillAlreadyProven(s, ctx) || hasContextOfUse(cleanMessage)
          );
          if (provenSkills.length === 0) {
            if (skills.length > 0) {
              extraQuestions.push(
                `Where have you used ${skills.slice(0, 2).join(' and ')}? (Name a project, internship, or class — or skip if you're still learning it.)`
              );
            }
            continue;
          }
          validPatches.push({
            action: 'add_skills',
            source_quote: sourceQuote,
            payload: { skills: provenSkills },
          });
        } else if (p.action === 'add_certification') {
          const name = sanitizePlain(p.name || '');
          const issuer = sanitizePlain(p.issuer || '');
          const date = sanitizePlain(p.dates || '');
          const credential = sanitizePlain(p.credential || '');
          if (!name || !onlyKnownNumbers([name, issuer, date, credential].join(' '), sourceWords)) {
            continue;
          }
          validPatches.push({
            action: 'add_certification',
            source_quote: sourceQuote,
            payload: { name, issuer, date, credential },
          });
        } else if (p.action === 'add_achievement') {
          const title = sanitizePlain(p.name || p.description || '');
          const date = sanitizePlain(p.dates || '');
          const detail = sanitizePlain(p.detail || '');
          if (!title || !onlyKnownNumbers([title, date, detail].join(' '), sourceWords)) {
            continue;
          }
          if (
            !checkEnrichmentFacts({
              candidateLine: title,
              sourceWords,
              allowedTools: ctx.skills,
              maxChars: 180,
            }).ok
          ) {
            continue;
          }
          validPatches.push({
            action: 'add_achievement',
            source_quote: sourceQuote,
            payload: { title, date, detail },
          });
        }
      }

      const questions = [
        ...extraQuestions,
        ...(parsed.followUpQuestion ? [sanitizePlain(parsed.followUpQuestion).slice(0, 240)] : []),
      ]
        .filter(Boolean)
        .slice(0, 2);

      return buildAppResponse({
        patches: validPatches,
        followUpQuestions: questions,
        suggestedSection: parsed.suggestedSection ?? detectSuggestedSection(cleanMessage),
      });
    } catch {
      if (req.signal?.aborted && !timedOut) {
        return NextResponse.json({ error: 'Request cancelled.' }, { status: 499 });
      }
      return buildAppResponse({
        patches: [],
        followUpQuestions: [],
        suggestedSection: detectSuggestedSection(cleanMessage),
        aiUnavailable: true,
        timedOut,
      });
    } finally {
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
      req.signal?.removeEventListener('abort', onReqAbort);
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Copilot failed. Please try again.' },
      { status: 500 }
    );
  }
}

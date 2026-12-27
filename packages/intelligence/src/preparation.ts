import { z } from 'zod';
import { callAI } from '@/lib/ai/provider';
import {
  containsCandidateSkillToken,
  normalizeSkillName,
} from '@/lib/intelligence/candidate';
import { containsSkillToken } from '@/lib/intelligence/matching';
import {
  PreparationPlanSchema,
  type CandidateProfile,
  type InterviewEvaluation,
  type JobSpec,
  type MatchAnalysis,
  type PreparationDrill,
  type PreparationPlan,
} from '@/lib/schemas/ingest';

const GeneratedDrillSchema = z.object({
  title: z.string().min(1),
  target_skill: z.string().nullable().default(null),
  target_claim: z.string().nullable().default(null),
  source_requirement: z.string().min(1),
  source_candidate_evidence: z.string().nullable().default(null),
  reason: z.string().min(1),
  task_description: z.string().min(1),
  expected_demonstration: z.string().min(1),
  evaluation_criteria: z.array(z.string().min(1)).min(1),
});

const GeneratedPlanOutputSchema = z.object({
  drills: z.array(GeneratedDrillSchema).min(1).max(6),
});

const GENERIC_FILLER_REGEX =
  /^(study|learn|read about|review|brush up on|watch tutorials?( on| for)?|practice)\s+[a-z0-9.+_-]+(\s+basics)?\.?$/i;

export function isGenericFillerDrill(drill: {
  task_description: string;
  expected_demonstration: string;
}): boolean {
  const task = drill.task_description.trim();
  const demo = drill.expected_demonstration.trim();
  if (GENERIC_FILLER_REGEX.test(task)) return true;
  if (task.length < 20 || demo.length < 15) return true;
  return false;
}

export function computeOverallProgress(
  drills: PreparationDrill[]
): PreparationPlan['overall_progress'] {
  return {
    total_drills: drills.length,
    practiced_count: drills.filter((d) => d.practice_status === 'practiced').length,
    submitted_count: drills.filter((d) => d.practice_status === 'submitted').length,
    demonstrated_count: drills.filter((d) => d.competency_status === 'demonstrated').length,
    needs_work_count: drills.filter((d) => d.competency_status === 'needs_work').length,
    untested_count: drills.filter((d) => d.competency_status === 'untested').length,
    needs_reassessment_count: drills.filter(
      (d) => d.competency_status === 'needs_reassessment'
    ).length,
  };
}

/**
 * Updates candidate practice state for a drill.
 * Practice completion can NEVER directly set competency_status to 'demonstrated'.
 */
export function recordDrillPractice(
  plan: PreparationPlan,
  drillId: string,
  update: {
    practice_status: 'practiced' | 'submitted';
    user_attempt_note?: string | null;
    artifact_url?: string | null;
  }
): PreparationPlan {
  const updatedDrills = plan.drills.map((drill) => {
    if (drill.id !== drillId) return drill;
    return {
      ...drill,
      practice_status: update.practice_status,
      user_attempt_note:
        update.user_attempt_note !== undefined
          ? update.user_attempt_note
          : drill.user_attempt_note,
      artifact_url:
        update.artifact_url !== undefined ? update.artifact_url : drill.artifact_url,
      competency_status: drill.competency_status,
    };
  });

  return PreparationPlanSchema.parse({
    ...plan,
    drills: updatedDrills,
    overall_progress: computeOverallProgress(updatedDrills),
  });
}

const GENERIC_EVIDENCE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'will', 'have',
  'has', 'had', 'are', 'was', 'were', 'been', 'being', 'into', 'onto', 'over',
  'built', 'build', 'building', 'used', 'using', 'use', 'worked', 'working',
  'work', 'experience', 'project', 'projects', 'system', 'systems', 'engineer',
  'engineering', 'developer', 'team', 'app', 'application', 'applications',
  'service', 'services', 'data', 'code', 'led', 'years', 'year', 'company',
  'role', 'strong', 'good', 'great', 'infrastructure', 'platform', 'tools',
]);

function normalizeEvidenceText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildProfileEvidenceCorpus(profile: CandidateProfile): string {
  return [
    profile.summary ?? '',
    ...profile.skills,
    ...profile.explicit_skills,
    ...profile.demonstrated_skills.flatMap((d) => [d.skill, d.evidence_source]),
    ...profile.experience.flatMap((e) => [
      e.role,
      e.company,
      ...e.bullets,
      ...e.responsibilities,
      ...e.accomplishments,
    ]),
    ...profile.projects.flatMap((p) => [
      p.name,
      p.evidence_summary ?? '',
      ...p.bullets,
    ]),
    ...profile.education.flatMap((ed) => [ed.degree, ed.institution, ed.branch ?? '']),
    ...profile.certifications,
    ...profile.achievements,
  ]
    .join(' ')
    .toLowerCase();
}

export function sanitizeCandidateEvidence(
  evidence: string | null,
  profileCorpus: string
): string | null {
  if (!evidence || !evidence.trim()) return null;
  const normEvidence = normalizeEvidenceText(evidence);
  const normCorpus = normalizeEvidenceText(profileCorpus);
  if (!normEvidence || !normCorpus) return null;

  // 1. Direct normalized phrase match (preserves short distinctive skills & punctuation variance)
  if (normEvidence.length >= 2 && containsCandidateSkillToken(normCorpus, normEvidence)) {
    return evidence.trim();
  }
  if (normEvidence.split(' ').length >= 2 && normCorpus.includes(normEvidence)) {
    return evidence.trim();
  }

  // 2. Meaningful non-generic token overlap
  const meaningfulTokens = Array.from(
    new Set(
      normEvidence
        .split(' ')
        .filter((w) => w.length >= 2 && !GENERIC_EVIDENCE_STOPWORDS.has(w))
    )
  );
  if (meaningfulTokens.length === 0) return null;

  const matchedCount = meaningfulTokens.filter((w) =>
    containsCandidateSkillToken(normCorpus, w)
  ).length;

  if (meaningfulTokens.length <= 2) {
    return matchedCount === meaningfulTokens.length ? evidence.trim() : null;
  }

  return matchedCount >= 2 && matchedCount / meaningfulTokens.length >= 0.6
    ? evidence.trim()
    : null;
}

const REQUIREMENT_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'will', 'have',
  'required', 'must', 'preferred', 'nice', 'good', 'strong', 'experience',
  'years', 'year', 'skills', 'skill', 'ability', 'knowledge', 'using', 'build',
  'general', 'software', 'engineering', 'best', 'practices', 'role', 'position',
]);

const WEAKNESS_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'weak', 'weakness',
  'lacked', 'lacks', 'lack', 'missing', 'poor', 'depth', 'experience', 'understanding',
  'knowledge', 'candidate', 'failed', 'explain', 'handle', 'handling', 'unable',
  'insufficient', 'needs', 'work', 'area', 'areas', 'topic', 'topics', 'about',
  'without', 'could', 'not', 'did', 'production', 'answer', 'answers',
]);

function extractTokensExcluding(text: string, stopwords: Set<string>, minLen = 2): string[] {
  return Array.from(
    new Set(
      normalizeEvidenceText(text)
        .split(' ')
        .filter((t) => t.length >= minLen && !stopwords.has(t))
    )
  );
}

/**
 * Grounds an LLM-proposed source_requirement against real JobSpec requirements.
 * Returns the canonical JobSpec requirement string when matched (exact, paraphrased,
 * or via a grounded targetSkill), or null when the requirement is fabricated/ungrounded.
 */
export function groundSourceRequirement(
  rawSourceReq: string,
  targetSkill: string | null,
  allJobRequirements: string[]
): string | null {
  if (allJobRequirements.length === 0) return null;

  const trimmed = rawSourceReq.trim();
  const normRaw = normalizeEvidenceText(trimmed);

  // 1. Exact or skill-alias match against a real JobSpec requirement
  if (normRaw) {
    for (const req of allJobRequirements) {
      if (normalizeEvidenceText(req) === normRaw) {
        return req;
      }
      if (normalizeSkillName(trimmed).toLowerCase() === normalizeSkillName(req).toLowerCase()) {
        return req;
      }
    }
  }

  // 2. Legitimate paraphrase or annotated requirement (e.g. "Python (required)", "designing scalable REST endpoints")
  const rawTokens = extractTokensExcluding(trimmed, REQUIREMENT_STOPWORDS, 2);
  if (rawTokens.length > 0) {
    let bestReq: string | null = null;
    let bestScore = 0;

    for (const req of allJobRequirements) {
      const reqTokens = extractTokensExcluding(req, REQUIREMENT_STOPWORDS, 2);
      if (reqTokens.length === 0) continue;

      const hits = reqTokens.filter((rt) =>
        rawTokens.some((rawTok) => rawTok === rt || containsCandidateSkillToken(normRaw, rt))
      ).length;

      if (hits === 0) continue;

      // Single-token JD skill requirement (e.g. "Python") matched in "Python (required)"
      const reqCoverage = hits / reqTokens.length;
      const rawCoverage = hits / rawTokens.length;
      const isSingleSkillMatch = reqTokens.length === 1 && hits === 1 && rawTokens.length <= 2;
      const isMultiTokenParaphrase = hits >= 2 && (reqCoverage >= 0.5 || rawCoverage >= 0.5);

      if (isSingleSkillMatch || isMultiTokenParaphrase) {
        const score = hits + reqCoverage;
        if (score > bestScore) {
          bestScore = score;
          bestReq = req;
        }
      }
    }

    if (bestReq) return bestReq;
  }

  // 3. If rawSourceReq was generic/unhelpful, allow grounding ONLY if targetSkill itself
  // maps to a real requirement in JobSpec
  if (targetSkill && targetSkill.trim()) {
    const parsedTargets = parseTargetSkills(targetSkill);
    for (const target of parsedTargets) {
      for (const req of allJobRequirements) {
        if (
          normalizeSkillName(target).toLowerCase() === normalizeSkillName(req).toLowerCase() ||
          containsCandidateSkillToken(req, target)
        ) {
          return req;
        }
      }
    }
  }

  return null;
}

function isWeaknessCoveredByExistingDrills(
  weakness: string,
  drills: PreparationDrill[]
): boolean {
  const weaknessTokens = extractTokensExcluding(weakness, WEAKNESS_STOPWORDS, 3);
  if (weaknessTokens.length === 0) return false;

  for (const drill of drills) {
    const drillCoverageText = [
      drill.title,
      drill.target_skill ?? '',
      drill.target_claim ?? '',
      drill.task_description,
    ].join(' ');

    const matchedCount = weaknessTokens.filter((tok) =>
      containsCandidateSkillToken(drillCoverageText, tok)
    ).length;

    // Single-token broad weakness (e.g., "Docker"): covered if an existing drill targets that skill
    if (weaknessTokens.length === 1 && matchedCount === 1) {
      return true;
    }

    // Specific subtopic weakness (e.g., "Docker networking", "TypeScript generics"):
    // require >= 2 matching tokens AND >= 60% of the weakness tokens to appear in the SAME drill,
    // preventing a broad "Docker" drill from suppressing a distinct "Docker networking" drill.
    if (
      weaknessTokens.length >= 2 &&
      matchedCount >= 2 &&
      matchedCount / weaknessTokens.length >= 0.6
    ) {
      return true;
    }
  }

  return false;
}

const PREPARATION_SYSTEM_PROMPT = `
You are Trace's Preparation Intelligence Engine.
Your goal is to design 5–6 concrete, job-grounded demonstration drills — NOT generic study plans.
Trace measures how well a candidate can DEMONSTRATE what they have learned, not how much they have studied.

STRICT RULES:
1. Prioritize in order:
   (a) Missing required skills (true_gaps / missing_required)
   (b) Weak-evidence skills (listed on resume without project/work proof)
   (c) Important demonstrated claims from the candidate's projects/experience that need strong interview defense
   (d) Exposed weaknesses and actionable drills from any previous interview evaluation
2. Every drill MUST cite its exact 'source_requirement' from the JD (or evaluation weakness) and 'source_candidate_evidence' ONLY if present in <candidate_profile>.
3. NEVER invent candidate projects, employers, metrics, skills, or achievements. If the candidate has no evidence for a skill, set source_candidate_evidence to null.
4. NEVER produce generic tasks like "Study Python", "Learn databases", or "Review TypeScript".
5. Every drill MUST require an observable demonstration: an architecture explanation, coding exercise, debugging walkthrough, schema/API design decision, or verifiable artifact.
6. Provide 2–4 concrete, testable 'evaluation_criteria' per drill.
7. Set 'target_skill' to a SINGLE atomic skill per drill (e.g., "PostgreSQL", not "TypeScript, Python"). Split multi-skill requirements into separate atomic drills.
`.trim();

export async function generatePreparationPlan(params: {
  applicationId: string;
  profile: CandidateProfile;
  jobSpec: JobSpec;
  matchAnalysis: MatchAnalysis;
  previousPlan?: PreparationPlan | null;
  latestEvaluation?: InterviewEvaluation | null;
  userId?: string;
}): Promise<PreparationPlan> {
  const {
    applicationId,
    profile,
    jobSpec,
    matchAnalysis,
    previousPlan,
    latestEvaluation,
    userId,
  } = params;

  const now = new Date().toISOString();
  const hasInsufficientData =
    matchAnalysis.score_band === 'insufficient_data' ||
    (jobSpec.required_skills.length === 0 &&
      jobSpec.responsibilities.length === 0 &&
      jobSpec.required_qualifications.length === 0);

  if (hasInsufficientData) {
    return PreparationPlanSchema.parse({
      version: 1,
      application_id: applicationId,
      generated_at: now,
      source_requirements: [],
      drills: [],
      overall_progress: computeOverallProgress([]),
      status_note:
        'Insufficient job requirements or matching data to generate grounded preparation drills.',
    });
  }

  const sourceRequirements = Array.from(
    new Set([
      ...jobSpec.required_skills,
      ...jobSpec.responsibilities.slice(0, 4),
      ...jobSpec.required_qualifications.slice(0, 3),
    ])
  );

  const allJobRequirements = Array.from(
    new Set([
      ...jobSpec.required_skills,
      ...jobSpec.preferred_skills,
      ...jobSpec.responsibilities,
      ...jobSpec.required_qualifications,
      ...jobSpec.preferred_qualifications,
    ])
  );

  const promptPayload = {
    role_title: jobSpec.role_title,
    company_name: jobSpec.company_name,
    job_requirements: {
      required_skills: jobSpec.required_skills,
      preferred_skills: jobSpec.preferred_skills,
      responsibilities: jobSpec.responsibilities,
      required_qualifications: jobSpec.required_qualifications,
    },
    match_gaps: {
      missing_required: matchAnalysis.gaps.missing_required,
      weak_evidence_skills: matchAnalysis.gaps.weak_evidence_skills,
      demonstrated_matches: matchAnalysis.matched_required,
      preparation_priorities: matchAnalysis.preparation_priorities,
    },
    candidate_profile: {
      skills: profile.skills,
      demonstrated_skills: profile.demonstrated_skills,
      explicit_skills: profile.explicit_skills,
      experience: profile.experience.map((e) => ({
        role: e.role,
        company: e.company,
        bullets: e.bullets,
      })),
      projects: profile.projects.map((p) => ({
        name: p.name,
        tech: p.tech,
        bullets: p.bullets,
      })),
    },
    previous_interview_evaluation: latestEvaluation ?? null,
  };

  const generated = await callAI({
    tier: 'mid',
    userId,
    task: 'preparation_plan',
    schema: GeneratedPlanOutputSchema,
    system: PREPARATION_SYSTEM_PROMPT,
    prompt: `<preparation_context>\n${JSON.stringify(promptPayload)}\n</preparation_context>`,
    temperature: 0.2,
  });

  const profileCorpus = buildProfileEvidenceCorpus(profile);
  const filtered = generated.drills
    .filter((d) => !isGenericFillerDrill(d))
    .map((d) => {
      const groundedReq = groundSourceRequirement(
        d.source_requirement,
        d.target_skill,
        allJobRequirements
      );
      return groundedReq ? { ...d, source_requirement: groundedReq } : null;
    })
    .filter((d): d is NonNullable<typeof d> => d !== null)
    .slice(0, 6);

  if (filtered.length === 0) {
    throw new Error('Preparation model produced only generic or ungrounded drills.');
  }

  const availablePrevious = previousPlan ? [...previousPlan.drills] : [];
  const consumedPreviousIds = new Set<string>();
  const usedIds = new Set<string>();

  const findAndConsumePreviousDrill = (
    d: z.infer<typeof GeneratedDrillSchema>
  ): PreparationDrill | undefined => {
    const normSkill = (d.target_skill ?? '').trim().toLowerCase();
    const normTitle = d.title.trim().toLowerCase();
    const normClaim = (d.target_claim ?? '').trim().toLowerCase();

    // Pass 1: exact (target_skill, title) match
    let match = availablePrevious.find(
      (p) =>
        !consumedPreviousIds.has(p.id) &&
        (p.target_skill ?? '').trim().toLowerCase() === normSkill &&
        p.title.trim().toLowerCase() === normTitle
    );

    // Pass 2: exact (target_skill, target_claim) match when target_claim is present
    if (!match && normClaim) {
      match = availablePrevious.find(
        (p) =>
          !consumedPreviousIds.has(p.id) &&
          (p.target_skill ?? '').trim().toLowerCase() === normSkill &&
          (p.target_claim ?? '').trim().toLowerCase() === normClaim
      );
    }

    // Pass 3: fallback to unconsumed drill with same target_skill or target_claim/title
    if (!match) {
      const fallbackKey = (d.target_skill ?? d.target_claim ?? d.title).trim().toLowerCase();
      match = availablePrevious.find(
        (p) =>
          !consumedPreviousIds.has(p.id) &&
          (p.target_skill ?? p.target_claim ?? p.title).trim().toLowerCase() === fallbackKey
      );
    }

    if (match) {
      consumedPreviousIds.add(match.id);
    }
    return match;
  };

  const allocateUniqueId = (
    preferredId: string | undefined,
    idx: number,
    d: z.infer<typeof GeneratedDrillSchema>
  ): string => {
    if (preferredId && !usedIds.has(preferredId)) {
      usedIds.add(preferredId);
      return preferredId;
    }
    const slug =
      (d.target_skill ?? d.target_claim ?? d.title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32) || 'core';
    const base = `drill-${idx + 1}-${slug}`;
    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const drills: PreparationDrill[] = filtered.map((d, idx) => {
    const existing = findAndConsumePreviousDrill(d);
    const id = allocateUniqueId(existing?.id, idx, d);
    const verifiedEvidence = sanitizeCandidateEvidence(
      d.source_candidate_evidence,
      profileCorpus
    );

    return {
      id,
      title: d.title.trim(),
      target_skill: d.target_skill?.trim() || null,
      target_claim: d.target_claim?.trim() || null,
      source_requirement: d.source_requirement.trim(),
      source_candidate_evidence: verifiedEvidence,
      reason: d.reason.trim(),
      task_description: d.task_description.trim(),
      expected_demonstration: d.expected_demonstration.trim(),
      evaluation_criteria: d.evaluation_criteria.map((c) => c.trim()).filter(Boolean),
      practice_status: existing?.practice_status ?? 'not_started',
      competency_status: existing?.competency_status ?? 'untested',
      user_attempt_note: existing?.user_attempt_note ?? null,
      artifact_url: existing?.artifact_url ?? null,
      verified_by_session_id: existing?.verified_by_session_id ?? null,
      evidence_summary: existing?.evidence_summary ?? null,
      last_evaluated_at: existing?.last_evaluated_at ?? null,
    };
  });

  return PreparationPlanSchema.parse({
    version: 1,
    application_id: applicationId,
    generated_at: now,
    source_requirements: sourceRequirements,
    drills,
    overall_progress: computeOverallProgress(drills),
    status_note: null,
  });
}

const PROTECTED_SLASH_TERMS: Array<{ pattern: RegExp; placeholder: string; value: string }> = [
  { pattern: /\bci\s*\/\s*cd\b/gi, placeholder: '__PROTECTED_CICD__', value: 'CI/CD' },
  { pattern: /\btcp\s*\/\s*ip\b/gi, placeholder: '__PROTECTED_TCPIP__', value: 'TCP/IP' },
  { pattern: /\bui\s*\/\s*ux\b/gi, placeholder: '__PROTECTED_UIUX__', value: 'UI/UX' },
  { pattern: /\bpl\s*\/\s*sql\b/gi, placeholder: '__PROTECTED_PLSQL__', value: 'PL/SQL' },
  { pattern: /\bi\s*\/\s*o\b/gi, placeholder: '__PROTECTED_IO__', value: 'I/O' },
];

/**
 * Splits comma/semicolon/"and"/slash-separated multi-skill strings into normalized atomic skill tokens,
 * while preserving legitimate slash-containing terms such as CI/CD.
 */
export function parseTargetSkills(targetSkill: string | null | undefined): string[] {
  if (!targetSkill || !targetSkill.trim()) return [];
  let masked = targetSkill;
  for (const term of PROTECTED_SLASH_TERMS) {
    masked = masked.replace(term.pattern, term.placeholder);
  }

  const parts = masked
    .split(/[,;/]|\s+and\s+|\s*&\s*/i)
    .map((p) => {
      let restored = p.trim();
      for (const term of PROTECTED_SLASH_TERMS) {
        restored = restored.replace(term.placeholder, term.value);
      }
      return normalizeSkillName(restored);
    })
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const skill of parts) {
    const key = skill.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(skill);
    }
  }
  return unique;
}

function findTokenMatchInTexts(texts: string[], skill: string): string | null {
  for (const text of texts) {
    if (containsCandidateSkillToken(text, skill)) {
      return text;
    }
  }
  return null;
}

function findClaimMatchInTexts(texts: string[], targetClaim: string | null): string | null {
  if (!targetClaim) return null;
  const claimWords = targetClaim
    .split(/[^a-zA-Z0-9+.#]+/)
    .filter((w) => w.length >= 4);
  if (claimWords.length >= 2) {
    for (const text of texts) {
      const hits = claimWords.filter((w) => containsSkillToken(text, w)).length;
      if (hits >= 2) return text;
    }
  }
  return null;
}

/**
 * Pure deterministic reconciliation between a PreparationPlan and an InterviewEvaluation.
 * High overall_score alone NEVER demonstrates drills; each drill requires skill/claim-specific evidence.
 * Multi-skill drills (e.g. "TypeScript, Python") require evidence for EVERY target skill to become demonstrated.
 */
export function reconcilePrepWithEvaluation(params: {
  plan: PreparationPlan;
  evaluation: InterviewEvaluation;
  sessionId: string;
  evaluatedAt?: string;
}): PreparationPlan {
  const { plan, evaluation, sessionId, evaluatedAt = new Date().toISOString() } = params;

  const activeVerdicts = (evaluation.probe_verdicts ?? []).filter(
    (v) => v.verdict !== 'not_asked' && v.target
  );

  // Exclude question_asked from weaknessTexts: interviewer questions must never
  // independently mark a skill as needs_work when candidate answer evidence is absent.
  const weaknessTexts = [
    ...evaluation.exposed_weaknesses,
    ...evaluation.actionable_drills.map((d) => d.critique),
  ];
  const strengthTexts = evaluation.verified_strengths;

  const updatedDrills: PreparationDrill[] = plan.drills.map((drill) => {
    const targetSkills = parseTargetSkills(drill.target_skill);

    if (targetSkills.length > 0 && activeVerdicts.length > 0) {
      const verdictHits = targetSkills.map((skill) => {
        const skillNorm = normalizeSkillName(skill).toLowerCase();
        const matching = activeVerdicts.filter((v) => {
          const targetNorm = normalizeSkillName(v.target ?? '').toLowerCase();
          return (
            targetNorm === skillNorm ||
            containsSkillToken(v.target ?? '', skill)
          );
        });
        return { skill, matching };
      });
      const anyMatched = verdictHits.some((h) => h.matching.length > 0);
      if (anyMatched) {
        const failed = verdictHits.find((h) => h.matching.some((m) => m.verdict === 'failed'));
        if (failed) {
          const v = failed.matching.find((m) => m.verdict === 'failed')!;
          return {
            ...drill,
            competency_status: 'needs_work',
            verified_by_session_id: sessionId,
            evidence_summary: v.reason || `Failed probe for ${failed.skill}`,
            last_evaluated_at: evaluatedAt,
          };
        }
        const allDefended = verdictHits.every((h) =>
          h.matching.some((m) => m.verdict === 'defended')
        );
        if (allDefended) {
          const first = verdictHits[0].matching.find((m) => m.verdict === 'defended')!;
          return {
            ...drill,
            competency_status: 'demonstrated',
            verified_by_session_id: sessionId,
            evidence_summary: first.reason || `Defended probe for ${targetSkills.join(', ')}`,
            last_evaluated_at: evaluatedAt,
          };
        }
        const firstPartial = verdictHits.flatMap((h) => h.matching)[0];
        return {
          ...drill,
          competency_status:
            drill.competency_status === 'demonstrated'
              ? 'needs_reassessment'
              : drill.competency_status,
          verified_by_session_id: sessionId,
          evidence_summary:
            firstPartial?.reason || `Partial defense for ${targetSkills.join(', ')}`,
          last_evaluated_at: evaluatedAt,
        };
      }
      // Structured probe_verdicts exist and none targeted this drill's skill:
      // preserve prior competency status instead of letting unrelated prose flip it.
      return drill;
    }

    if (targetSkills.length > 0) {
      // Evaluate each target skill independently across weaknesses and strengths
      const weaknessHits: Array<{ skill: string; text: string }> = [];
      const strengthHits: Array<{ skill: string; text: string }> = [];
      const missingStrengths: string[] = [];

      for (const skill of targetSkills) {
        const wHit = findTokenMatchInTexts(weaknessTexts, skill);
        if (wHit) {
          weaknessHits.push({ skill, text: wHit });
        }
        const sHit = findTokenMatchInTexts(strengthTexts, skill);
        if (sHit && !wHit) {
          strengthHits.push({ skill, text: sHit });
        } else if (!sHit) {
          missingStrengths.push(skill);
        }
      }

      if (weaknessHits.length > 0) {
        const demonstratedNote =
          strengthHits.length > 0
            ? `Demonstrated: ${strengthHits.map((s) => s.skill).join(', ')}. `
            : '';
        const summary =
          targetSkills.length === 1
            ? weaknessHits[0].text
            : `${demonstratedNote}Weakness exposed for ${weaknessHits.map((w) => w.skill).join(', ')}: ${weaknessHits[0].text}`;
        return {
          ...drill,
          competency_status: 'needs_work',
          verified_by_session_id: sessionId,
          evidence_summary: summary,
          last_evaluated_at: evaluatedAt,
        };
      }

      if (strengthHits.length === targetSkills.length) {
        // Every required target skill is supported by verified evidence
        return {
          ...drill,
          competency_status: 'demonstrated',
          verified_by_session_id: sessionId,
          evidence_summary:
            targetSkills.length === 1
              ? strengthHits[0].text
              : Array.from(new Set(strengthHits.map((s) => s.text))).join(' | '),
          last_evaluated_at: evaluatedAt,
        };
      }

      if (strengthHits.length > 0 && missingStrengths.length > 0) {
        // Partial evidence on multi-skill drill: preserve non-demonstrated status and record distinction
        return {
          ...drill,
          competency_status:
            drill.competency_status === 'demonstrated'
              ? 'needs_reassessment'
              : drill.competency_status,
          verified_by_session_id: sessionId,
          evidence_summary: `Partial evidence: ${strengthHits.map((s) => s.skill).join(', ')} demonstrated; unverified for: ${missingStrengths.join(', ')}.`,
          last_evaluated_at: evaluatedAt,
        };
      }

      return drill;
    }

    // Fallback for claim-only drills (target_skill is null)
    const claimWeakness = findClaimMatchInTexts(weaknessTexts, drill.target_claim);
    if (claimWeakness) {
      return {
        ...drill,
        competency_status: 'needs_work',
        verified_by_session_id: sessionId,
        evidence_summary: claimWeakness,
        last_evaluated_at: evaluatedAt,
      };
    }

    const claimStrength = findClaimMatchInTexts(strengthTexts, drill.target_claim);
    if (claimStrength) {
      return {
        ...drill,
        competency_status: 'demonstrated',
        verified_by_session_id: sessionId,
        evidence_summary: claimStrength,
        last_evaluated_at: evaluatedAt,
      };
    }

    // Ambiguous or absent evidence: preserve existing competency_status and history
    return drill;
  });

  return PreparationPlanSchema.parse({
    ...plan,
    drills: updatedDrills,
    overall_progress: computeOverallProgress(updatedDrills),
  });
}

/**
 * Preserves existing drill IDs, practice records, and verification history while
 * updating affected drills and appending new drills for newly exposed weaknesses.
 */
export function adaptPreparationPlan(params: {
  previousPlan: PreparationPlan;
  evaluation: InterviewEvaluation;
  sessionId: string;
  evaluatedAt?: string;
}): PreparationPlan {
  const { previousPlan, evaluation, sessionId, evaluatedAt = new Date().toISOString() } = params;

  const reconciled = reconcilePrepWithEvaluation({
    plan: previousPlan,
    evaluation,
    sessionId,
    evaluatedAt,
  });

  const newDrills: PreparationDrill[] = [...reconciled.drills];

  for (let i = 0; i < evaluation.exposed_weaknesses.length; i++) {
    if (newDrills.length >= 8) break;
    const weakness = evaluation.exposed_weaknesses[i].trim();
    if (!weakness) continue;

    if (isWeaknessCoveredByExistingDrills(weakness, newDrills)) continue;

    const matchingAction = evaluation.actionable_drills.find((ad) =>
      weakness
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4)
        .some((w) => containsSkillToken(`${ad.question_asked} ${ad.critique}`, w))
    );

    newDrills.push({
      id: `drill-eval-${sessionId.slice(0, 8)}-${i + 1}`,
      title: `Address interview weakness: ${weakness.slice(0, 60)}`,
      target_skill: null,
      target_claim: weakness,
      source_requirement: `Interview evaluation (${sessionId})`,
      source_candidate_evidence: null,
      reason: `Exposed during interview session ${sessionId}.`,
      task_description: matchingAction
        ? `Re-answer "${matchingAction.question_asked}" addressing: ${matchingAction.critique}`
        : `Prepare a concise, concrete technical walkthrough addressing: ${weakness}`,
      expected_demonstration: matchingAction
        ? matchingAction.stronger_framing
        : 'Deliver a structured explanation with concrete architecture tradeoffs and verifiable details.',
      evaluation_criteria: [
        'Addresses the specific critique without vague generalizations',
        'Grounds answer in verifiable project or technical mechanisms',
      ],
      practice_status: 'not_started',
      competency_status: 'needs_work',
      user_attempt_note: null,
      artifact_url: null,
      verified_by_session_id: sessionId,
      evidence_summary: weakness,
      last_evaluated_at: evaluatedAt,
    });
  }

  return PreparationPlanSchema.parse({
    ...reconciled,
    drills: newDrills,
    overall_progress: computeOverallProgress(newDrills),
  });
}

export interface PreparationInterviewContext {
  weak_evidence_skills: string[];
  active_untested_drills: Array<{
    id: string;
    title: string;
    target_skill: string | null;
    target_claim: string | null;
    expected_demonstration: string;
  }>;
  needs_work_drills: Array<{
    id: string;
    title: string;
    target_skill: string | null;
    target_claim: string | null;
    evidence_summary: string | null;
  }>;
  demonstrated_claims_to_defend: Array<{
    title: string;
    target_skill: string | null;
    target_claim: string | null;
    source_candidate_evidence: string | null;
  }>;
}

export function buildPreparationContext(
  plan: PreparationPlan | null | undefined,
  matchAnalysis?: MatchAnalysis | null
): PreparationInterviewContext {
  const drills = plan?.drills ?? [];

  return {
    weak_evidence_skills: matchAnalysis?.gaps?.weak_evidence_skills ?? [],
    active_untested_drills: drills
      .filter((d) => d.competency_status === 'untested')
      .map((d) => ({
        id: d.id,
        title: d.title,
        target_skill: d.target_skill,
        target_claim: d.target_claim,
        expected_demonstration: d.expected_demonstration,
      })),
    needs_work_drills: drills
      .filter(
        (d) =>
          d.competency_status === 'needs_work' ||
          d.competency_status === 'needs_reassessment'
      )
      .map((d) => ({
        id: d.id,
        title: d.title,
        target_skill: d.target_skill,
        target_claim: d.target_claim,
        evidence_summary: d.evidence_summary,
      })),
    demonstrated_claims_to_defend: drills
      .filter((d) => d.source_candidate_evidence !== null)
      .map((d) => ({
        title: d.title,
        target_skill: d.target_skill,
        target_claim: d.target_claim,
        source_candidate_evidence: d.source_candidate_evidence,
      })),
  };
}

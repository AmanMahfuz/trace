import {
  MatchAnalysisSchema,
  type CandidateProfile,
  type JobSpec,
  type MatchAnalysis,
} from '@/lib/schemas/ingest';
import type { UserProfile } from '@/lib/eligibility';
import { normalizeSkillName } from '@/lib/intelligence/candidate';

export interface MatchingInput {
  profile: CandidateProfile;
  jobSpec: JobSpec;
  userBaseline?: UserProfile | null;
}

const EVIDENCE_WEIGHTS = {
  demonstrated: 1.0,
  explicit_only: 0.45,
  inferred: 0.15,
  missing: 0.0,
} as const;

const SYNONYM_MAP: Record<string, string[]> = {
  postgresql: ['postgres', 'psql', 'supabase'],
  sql: ['postgresql', 'postgres', 'psql', 'mysql', 'sqlite'],
  databases: ['postgresql', 'postgres', 'mysql', 'mongodb', 'redis', 'sql', 'supabase', 'sqlite'],
  'next.js': ['nextjs', 'app router'],
  typescript: ['ts'],
  javascript: ['js', 'typescript', 'ts', 'react', 'next.js', 'node.js'],
  'node.js': ['nodejs', 'node'],
  react: ['reactjs', 'react.js', 'next.js', 'nextjs'],
  git: ['github', 'gitlab'],
  'ci/cd': ['github actions', 'gitlab ci', 'continuous integration', 'continuous deployment'],
  aws: ['amazon web services', 'ec2', 's3', 'lambda'],
  gcp: ['google cloud', 'google cloud platform'],
  kubernetes: ['k8s'],
  docker: ['containerization', 'containers'],
  mongodb: ['mongo'],
  python: ['py', 'python3'],
  'llm application development': [
    'llm',
    'llm-backed',
    'llm-powered',
    'gemini api',
    'ollama',
    'prompt engineering',
    'llm evaluation',
  ],
  'llm applications': [
    'llm',
    'llm-backed',
    'llm-powered',
    'gemini api',
    'ollama',
    'prompt engineering',
  ],
  'ai engineering': [
    'llm',
    'llm-backed',
    'gemini api',
    'ollama',
    'prompt engineering',
    'llm evaluation',
  ],
  'rest apis': ['rest api', 'restful', 'api', 'apis'],
  'rest api design': ['rest apis', 'rest api', 'restful'],
  'rest api integration': ['rest apis', 'rest api', 'restful'],
  'row-level security': ['rls', 'supabase rls'],
  'row-level security (rls)': ['row-level security', 'rls', 'supabase rls'],
  'core web vitals optimization': ['core web vitals'],
  'responsive ui engineering': ['responsive web applications', 'responsive ui', 'responsive design', 'responsive'],
  'structured json extraction': ['strict json schemas', 'json schemas', 'json schema', 'structured outputs'],
  'authentication and authorization': ['supabase auth', 'auth', 'authentication', 'authorization', 'row-level security', 'rls', 'role-based'],
  'authentication and authorization flows': ['supabase auth', 'auth', 'authentication', 'authorization', 'row-level security', 'rls', 'role-based'],
  'authentication and authorization mechanisms': ['supabase auth', 'auth', 'authentication', 'authorization', 'row-level security', 'rls', 'role-based'],
  'access control': ['row-level security', 'rls', 'role-based', 'supabase auth', 'auth'],
  'e2e testing': ['playwright'],
  'end-to-end testing': ['playwright'],
  'browser automation': ['playwright'],
  'python scripting': ['python'],
};

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Boundary-safe token matching so "go" does not match "google"/"mongodb",
 * "java" does not match "javascript", and "c" does not match "react".
 */
export function containsSkillToken(corpus: string, rawSkill: string): boolean {
  const term = rawSkill.trim().toLowerCase();
  if (!term || !corpus) return false;
  const pattern = new RegExp(`(?<![a-z0-9])${escapeRegExp(term)}(?![a-z0-9])`, 'i');
  return pattern.test(corpus);
}

function getSkillVariants(skill: string): string[] {
  const normalized = normalizeSkillName(skill);
  const key = normalized.toLowerCase();
  const synonyms = [...(SYNONYM_MAP[key] ?? [])];
  if (synonyms.length === 0 && /\bllm\b/i.test(key)) {
    synonyms.push(...(SYNONYM_MAP['llm application development'] ?? []));
  }
  const parenMatch = skill.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  const parenParts = parenMatch
    ? [parenMatch[1].trim(), ...parenMatch[2].split(',').map((s) => s.trim())]
    : [];
  return Array.from(new Set([skill.trim(), normalized, ...parenParts, ...synonyms].filter(Boolean)));
}

function matchesAnyVariant(corpus: string, skill: string): boolean {
  return getSkillVariants(skill).some((variant) => containsSkillToken(corpus, variant));
}

function findJdEvidence(jobSpec: JobSpec, skill: string): string | null {
  const variants = getSkillVariants(skill).map((v) => v.toLowerCase());
  for (const ev of jobSpec.evidence_excerpts ?? []) {
    const reqLower = ev.requirement.toLowerCase();
    const excLower = ev.excerpt.toLowerCase();
    if (variants.some((v) => containsSkillToken(reqLower, v) || containsSkillToken(excLower, v))) {
      return ev.excerpt;
    }
  }
  return null;
}

function parseExperienceYearsRange(rangeStr: string | null): { min: number; max: number | null } | null {
  if (!rangeStr) return null;
  const lower = rangeStr.toLowerCase();
  if (/fresher|new grad|entry[- ]level|0\s*years?/i.test(lower)) {
    return { min: 0, max: 1 };
  }
  const rangeMatch = lower.match(/(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)/);
  if (rangeMatch) {
    return { min: Number(rangeMatch[1]), max: Number(rangeMatch[2]) };
  }
  const plusMatch = lower.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:yrs?|years?)/);
  if (plusMatch) {
    return { min: Number(plusMatch[1]), max: null };
  }
  return null;
}

function parseDateToMonthIndex(raw: string | null | undefined, isEndDate = false): number | null {
  if (!raw || !raw.trim()) {
    if (!isEndDate) return null;
    const now = new Date();
    return now.getUTCFullYear() * 12 + now.getUTCMonth();
  }

  const trimmed = raw.trim();
  if (/^(?:present|current|now|ongoing)$/i.test(trimmed)) {
    const now = new Date();
    return now.getUTCFullYear() * 12 + now.getUTCMonth();
  }

  // Handle YYYY-MM or YYYY-MM-DD deterministically without timezone shift
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (month >= 1 && month <= 12) {
      return year * 12 + (month - 1);
    }
    return null;
  }

  // Handle bare year YYYY
  const yearOnlyMatch = trimmed.match(/^(\d{4})$/);
  if (yearOnlyMatch) {
    return Number(yearOnlyMatch[1]) * 12;
  }

  // Handle natural formats like "May 2024", "January 2022"
  const parsedMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedMs)) {
    const d = new Date(parsedMs);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  }

  return null;
}

export function estimateCandidateYears(profile: CandidateProfile): {
  years: number | null;
  hasUnclearDates: boolean;
} {
  if (!profile.experience || profile.experience.length === 0) {
    return { years: 0, hasUnclearDates: false };
  }

  const datedIntervals: Array<{ start: number; end: number; weight: number }> = [];
  const seenUndatedKeys = new Set<string>();
  let undatedMonths = 0;
  let hasUnclearDates = false;

  for (const exp of profile.experience) {
    const factor = exp.employment_type === 'internship' ? 0.5 : 1.0;

    if (exp.start_date) {
      const startMonth = parseDateToMonthIndex(exp.start_date, false);
      const endMonth = parseDateToMonthIndex(exp.end_date, true);
      if (startMonth !== null && endMonth !== null && endMonth >= startMonth) {
        const normalizedEnd = endMonth === startMonth ? startMonth + 1 : endMonth;
        datedIntervals.push({ start: startMonth, end: normalizedEnd, weight: factor });
        continue;
      }
    }

    if (exp.duration) {
      const yrMatch = exp.duration.match(/(\d+(?:\.\d+)?)\s*(?:yrs?|years?)/i);
      const moMatch = exp.duration.match(/(\d+(?:\.\d+)?)\s*(?:mos?|months?)/i);
      const rawMonths = yrMatch
        ? Number(yrMatch[1]) * 12
        : moMatch
        ? Number(moMatch[1])
        : null;
      if (rawMonths !== null && rawMonths > 0) {
        const dedupKey = [
          (exp.company ?? '').trim().toLowerCase(),
          (exp.role ?? '').trim().toLowerCase(),
          exp.duration.trim().toLowerCase(),
          exp.employment_type ?? '',
        ].join('|');
        if (!seenUndatedKeys.has(dedupKey)) {
          seenUndatedKeys.add(dedupKey);
          undatedMonths += rawMonths * factor;
        }
        continue;
      }
    }

    hasUnclearDates = true;
  }

  // Sort intervals chronologically and merge/sweep overlapping & adjacent ranges
  datedIntervals.sort((a, b) => a.start - b.start || a.end - b.end);
  let datedMonths = 0;
  if (datedIntervals.length > 0) {
    const boundaries = Array.from(
      new Set(datedIntervals.flatMap((iv) => [iv.start, iv.end]))
    ).sort((a, b) => a - b);

    for (let i = 0; i < boundaries.length - 1; i++) {
      const segStart = boundaries[i];
      const segEnd = boundaries[i + 1];
      let maxWeight = 0;
      for (const iv of datedIntervals) {
        if (iv.start <= segStart && iv.end >= segEnd && iv.weight > maxWeight) {
          maxWeight = iv.weight;
        }
      }
      if (maxWeight > 0) {
        datedMonths += (segEnd - segStart) * maxWeight;
      }
    }
  }

  const totalMonths = datedMonths + undatedMonths;

  if (totalMonths === 0 && hasUnclearDates) {
    return { years: null, hasUnclearDates: true };
  }

  return { years: Number((totalMonths / 12).toFixed(2)), hasUnclearDates };
}

type ScoreScale = 'gpa4' | 'cgpa10' | 'pct100' | 'ambiguous';

function detectExplicitScale(raw: string): ScoreScale | null {
  if (/\/\s*4(?:\.0+)?\b|\bout\s+of\s+4(?:\.0+)?\b/i.test(raw)) return 'gpa4';
  if (/cgpa|\/\s*10(?:\.0+)?\b|\bout\s+of\s+10(?:\.0+)?\b/i.test(raw)) return 'cgpa10';
  if (/%|\/\s*100\b|\bout\s+of\s+100\b/i.test(raw)) return 'pct100';
  return null;
}

function parseCandidateScoreWithScale(
  userBaseline?: UserProfile | null,
  profile?: CandidateProfile
): { value: number; scale: ScoreScale } | null {
  let explicitEduScale: ScoreScale | null = null;
  for (const edu of profile?.education ?? []) {
    if (!edu.score) continue;
    const raw = edu.score.trim();
    const numMatch = raw.match(/(\d+(?:\.\d+)?)/);
    if (!numMatch) continue;
    const val = Number(numMatch[1]);
    if (Number.isNaN(val)) continue;
    const explicit = detectExplicitScale(raw);
    if (explicit) {
      explicitEduScale = explicit;
      return { value: val, scale: explicit };
    }
    if (val > 10) {
      return { value: val, scale: 'pct100' };
    }
    if (val > 4 && val <= 10) {
      return { value: val, scale: 'cgpa10' };
    }
    // <= 4.0 without explicit /4, /10, cgpa, or % is ambiguous
    return { value: val, scale: 'ambiguous' };
  }

  if (userBaseline?.aggregate_pct != null) {
    const val = Number(userBaseline.aggregate_pct);
    if (!Number.isNaN(val)) {
      if (explicitEduScale) return { value: val, scale: explicitEduScale };
      if (val > 10) return { value: val, scale: 'pct100' };
      if (val > 4) return { value: val, scale: 'cgpa10' };
      return { value: val, scale: 'ambiguous' };
    }
  }

  return null;
}

function resolveJdScoreScale(jobSpec: JobSpec): ScoreScale {
  if (jobSpec.min_cgpa == null) return 'ambiguous';
  const contextText = [
    ...(jobSpec.eligibility_restrictions ?? []),
    ...(jobSpec.evidence_excerpts ?? []).map((e) => e.excerpt),
    ...(jobSpec.required_qualifications ?? []),
  ].join(' ');
  const explicit = detectExplicitScale(contextText);
  if (explicit) return explicit;
  if (jobSpec.min_cgpa > 10) return 'pct100';
  if (jobSpec.min_cgpa > 4) return 'cgpa10';
  // <= 4.0 without explicit scale indicator cannot safely assume 4.0 vs 10.0
  return 'ambiguous';
}

function evaluateEligibility(
  profile: CandidateProfile,
  jobSpec: JobSpec,
  userBaseline?: UserProfile | null
): MatchAnalysis['eligibility'] {
  const conditions: MatchAnalysis['eligibility']['conditions'] = [];

  // 1. Graduation year
  const minYear = jobSpec.min_grad_year;
  const maxYear = jobSpec.max_grad_year;
  const candidateGradYear =
    userBaseline?.grad_year ??
    (() => {
      for (const edu of profile.education ?? []) {
        const yr = edu.graduation_year ? Number(edu.graduation_year.match(/\d{4}/)?.[0]) : NaN;
        if (!Number.isNaN(yr)) return yr;
      }
      return null;
    })();

  if (minYear != null || maxYear != null) {
    const reqText =
      minYear != null && maxYear != null
        ? `${minYear}–${maxYear}`
        : minYear != null
        ? `>= ${minYear}`
        : `<= ${maxYear}`;
    if (candidateGradYear == null) {
      conditions.push({
        condition: 'grad_year',
        status: 'unknown',
        jd_requirement: reqText,
        candidate_value: null,
        reason: 'JD specifies graduation year criteria, but candidate graduation year is not provided.',
      });
    } else {
      const okMin = minYear == null || candidateGradYear >= minYear;
      const okMax = maxYear == null || candidateGradYear <= maxYear;
      conditions.push({
        condition: 'grad_year',
        status: okMin && okMax ? 'eligible' : 'ineligible',
        jd_requirement: reqText,
        candidate_value: String(candidateGradYear),
        reason:
          okMin && okMax
            ? `Graduation year ${candidateGradYear} is within ${reqText}.`
            : `Graduation year ${candidateGradYear} is outside ${reqText}.`,
      });
    }
  }

  // 2. Experience requirements (only evaluate when JD states a numeric range)
  const parsedExpRange = parseExperienceYearsRange(jobSpec.experience_range);
  const candExp = estimateCandidateYears(profile);
  if (parsedExpRange) {
    if (candExp.years === null) {
      conditions.push({
        condition: 'experience',
        status: 'unknown',
        jd_requirement: jobSpec.experience_range,
        candidate_value: null,
        reason: 'Candidate experience dates are unclear; cannot verify against JD requirement.',
      });
    } else if (candExp.years < parsedExpRange.min) {
      conditions.push({
        condition: 'experience',
        status: 'ineligible',
        jd_requirement: jobSpec.experience_range,
        candidate_value: `${candExp.years} yrs`,
        reason: `Estimated ${candExp.years} yrs is below required ${parsedExpRange.min} yr(s).`,
      });
    } else if (parsedExpRange.max != null && candExp.years > parsedExpRange.max) {
      conditions.push({
        condition: 'experience',
        status: 'ineligible',
        jd_requirement: jobSpec.experience_range,
        candidate_value: `${candExp.years} yrs`,
        reason: `Estimated ${candExp.years} yrs exceeds maximum ${parsedExpRange.max} yr(s).`,
      });
    } else {
      conditions.push({
        condition: 'experience',
        status: 'eligible',
        jd_requirement: jobSpec.experience_range,
        candidate_value: `${candExp.years} yrs`,
        reason: `Estimated ${candExp.years} yrs satisfies ${jobSpec.experience_range}.`,
      });
    }
  }

  // 3. CGPA / Aggregate (only evaluate when JD states min_cgpa)
  if (jobSpec.min_cgpa != null) {
    const jdScale = resolveJdScoreScale(jobSpec);
    const candScore = parseCandidateScoreWithScale(userBaseline, profile);
    if (!candScore) {
      conditions.push({
        condition: 'cgpa',
        status: 'unknown',
        jd_requirement: String(jobSpec.min_cgpa),
        candidate_value: null,
        reason: 'JD specifies a minimum academic score, but candidate score is missing.',
      });
    } else if (jdScale === 'ambiguous' || candScore.scale === 'ambiguous') {
      conditions.push({
        condition: 'cgpa',
        status: 'unknown',
        jd_requirement: String(jobSpec.min_cgpa),
        candidate_value: String(candScore.value),
        reason: 'Academic score scale is ambiguous; cannot compare without explicit scale.',
      });
    } else if (candScore.scale !== jdScale) {
      conditions.push({
        condition: 'cgpa',
        status: 'unknown',
        jd_requirement: `${jobSpec.min_cgpa} (${jdScale})`,
        candidate_value: `${candScore.value} (${candScore.scale})`,
        reason: 'CGPA and percentage scales differ; cannot compare without explicit university conversion.',
      });
    } else {
      conditions.push({
        condition: 'cgpa',
        status: candScore.value >= jobSpec.min_cgpa ? 'eligible' : 'ineligible',
        jd_requirement: String(jobSpec.min_cgpa),
        candidate_value: String(candScore.value),
        reason:
          candScore.value >= jobSpec.min_cgpa
            ? `Score ${candScore.value} meets minimum ${jobSpec.min_cgpa}.`
            : `Score ${candScore.value} is below minimum ${jobSpec.min_cgpa}.`,
      });
    }
  }

  // 4. Backlogs (only evaluate when JD requires zero backlogs)
  if (jobSpec.zero_backlogs_required) {
    const backlogs = userBaseline?.active_backlogs;
    if (backlogs == null) {
      conditions.push({
        condition: 'backlogs',
        status: 'unknown',
        jd_requirement: '0 active backlogs',
        candidate_value: null,
        reason: 'JD requires zero active backlogs, but candidate backlog count is not provided.',
      });
    } else {
      conditions.push({
        condition: 'backlogs',
        status: backlogs === 0 ? 'eligible' : 'ineligible',
        jd_requirement: '0 active backlogs',
        candidate_value: String(backlogs),
        reason:
          backlogs === 0
            ? 'Candidate has 0 active backlogs.'
            : `Candidate has ${backlogs} active backlog(s).`,
      });
    }
  }

  // 5. Location & employment type
  if (jobSpec.location) {
    const isRemote = /\bremote\b/i.test(jobSpec.location);
    if (isRemote) {
      conditions.push({
        condition: 'location_employment',
        status: 'eligible',
        jd_requirement: jobSpec.location,
        candidate_value: profile.location ?? 'Any',
        reason: 'Role is listed as Remote.',
      });
    } else if (!profile.location) {
      conditions.push({
        condition: 'location_employment',
        status: 'unknown',
        jd_requirement: jobSpec.location,
        candidate_value: null,
        reason: `JD specifies location (${jobSpec.location}), but candidate location is not stated.`,
      });
    } else {
      const sameLocation =
        containsSkillToken(profile.location, jobSpec.location) ||
        containsSkillToken(jobSpec.location, profile.location);
      conditions.push({
        condition: 'location_employment',
        status: sameLocation ? 'eligible' : 'unknown',
        jd_requirement: jobSpec.location,
        candidate_value: profile.location,
        reason: sameLocation
          ? `Candidate location (${profile.location}) matches ${jobSpec.location}.`
          : `Candidate location (${profile.location}) differs from ${jobSpec.location}; verify relocation/hybrid policy.`,
      });
    }
  }

  // 6. Other explicit restrictions
  for (const restriction of jobSpec.eligibility_restrictions ?? []) {
    conditions.push({
      condition: 'other',
      status: 'unknown',
      jd_requirement: restriction,
      candidate_value: null,
      reason: `Explicit JD restriction requires manual verification: "${restriction}".`,
    });
  }

  const overall: 'eligible' | 'ineligible' | 'unknown' =
    conditions.length === 0
      ? 'eligible'
      : conditions.some((c) => c.status === 'ineligible')
      ? 'ineligible'
      : conditions.every((c) => c.status === 'eligible')
      ? 'eligible'
      : 'unknown';

  return { overall, conditions };
}

const DEGREE_LEVEL_PATTERNS: Array<{ level: number; regex: RegExp }> = [
  { level: 4, regex: /\b(?:phd|ph\.d\.?|doctorate|doctoral|d\.phil\.?)\b/i },
  {
    level: 3,
    regex: /\b(?:master'?s?|m\.?s\.?|m\.?sc\.?|m\.?tech\.?|m\.?e\.?|mba|mca|graduate\s+degree)\b/i,
  },
  {
    level: 2,
    regex: /\b(?:bachelor'?s?|b\.?s\.?|b\.?sc\.?|b\.?e\.?|b\.?tech\.?|b\.?a\.?|undergraduate)\b/i,
  },
  { level: 1, regex: /\b(?:diploma|associate'?s?|a\.?s\.?|a\.?a\.?)\b/i },
];

const GENERIC_DEGREE_WORDS = new Set([
  'phd', 'doctorate', 'doctoral', 'master', 'masters', 'mtech', 'mba', 'mca',
  'bachelor', 'bachelors', 'btech', 'diploma', 'associate', 'degree', 'science',
  'engineering', 'technology', 'arts', 'honors', 'hons', 'with', 'from', 'and',
  'or', 'equivalent', 'related', 'field', 'discipline', 'minimum', 'required',
]);

function getDegreeLevel(text: string): number | null {
  for (const entry of DEGREE_LEVEL_PATTERNS) {
    if (entry.regex.test(text)) {
      return entry.level;
    }
  }
  return null;
}

function getCandidateHighestDegreeLevel(profile: CandidateProfile): number | null {
  let maxLevel: number | null = null;
  for (const edu of profile.education ?? []) {
    const level = getDegreeLevel(`${edu.degree} ${edu.branch ?? ''}`);
    if (level !== null && (maxLevel === null || level > maxLevel)) {
      maxLevel = level;
    }
  }
  return maxLevel;
}

function isQualificationMatched(
  target: string,
  profile: CandidateProfile,
  candQualCorpus: string
): boolean {
  const reqLevel = getDegreeLevel(target);
  if (reqLevel !== null) {
    const candLevel = getCandidateHighestDegreeLevel(profile);
    if (candLevel === null || candLevel < reqLevel) {
      return false;
    }
    const subjectTokens = target
      .toLowerCase()
      .split(/[^a-z0-9+.#]+/)
      .filter((w) => w.length >= 3 && !GENERIC_DEGREE_WORDS.has(w));
    if (subjectTokens.length === 0) {
      return true;
    }
    const subjectHits = subjectTokens.filter((tok) =>
      containsSkillToken(candQualCorpus, tok)
    ).length;
    return subjectHits >= Math.min(subjectTokens.length, 2) || subjectHits / subjectTokens.length >= 0.5;
  }

  const tokens = target
    .toLowerCase()
    .split(/[^a-z0-9+.#]+/)
    .filter((w) => w.length >= 3 && !GENERIC_DEGREE_WORDS.has(w));
  if (tokens.length === 0) return false;
  if (tokens.length === 1) {
    return containsSkillToken(candQualCorpus, tokens[0]);
  }
  const hits = tokens.filter((tok) => containsSkillToken(candQualCorpus, tok)).length;
  return hits >= 2 || hits / tokens.length >= 0.6;
}

export function evaluateCandidateJobMatch(input: MatchingInput): MatchAnalysis {
  const { profile, jobSpec, userBaseline } = input;

  // Build evidence-only work/project corpus (excludes skills list and inferred_skills)
  const workEntries = (profile.experience ?? []).map((exp) => ({
    label: `Experience: ${exp.role} at ${exp.company}`,
    text: [
      exp.role,
      exp.company,
      ...exp.responsibilities,
      ...exp.accomplishments,
      ...exp.bullets,
      ...exp.technologies,
    ].join(' '),
  }));

  const projectEntries = (profile.projects ?? []).map((proj) => ({
    label: `Project: ${proj.name}`,
    text: [proj.name, proj.evidence_summary ?? '', ...proj.tech, ...proj.bullets].join(' '),
  }));

  const demonstratedBySkill = new Map<string, string>();
  for (const d of profile.demonstrated_skills ?? []) {
    const norm = normalizeSkillName(d.skill).toLowerCase();
    if (norm && !demonstratedBySkill.has(norm)) {
      demonstratedBySkill.set(norm, d.evidence_source);
    }
  }

  const explicitSkillsCorpus = [
    ...(profile.explicit_skills ?? []),
    ...(profile.skills ?? []),
    profile.summary ?? '',
  ].join(' ');

  const inferredBySkill = new Map<string, string>();
  for (const inf of profile.inferred_skills ?? []) {
    const norm = normalizeSkillName(inf.skill).toLowerCase();
    if (norm && !inferredBySkill.has(norm)) {
      inferredBySkill.set(norm, inf.rationale);
    }
  }

  const evaluateSkill = (
    rawSkill: string,
    requirementType: 'required' | 'preferred'
  ): {
    match: MatchAnalysis['skill_matches'][number];
    inExactSkillsList: boolean;
  } => {
    const skill = normalizeSkillName(rawSkill) || rawSkill.trim();
    const variants = getSkillVariants(skill);
    const jdEvidence = findJdEvidence(jobSpec, skill);
    const inExactSkillsList = containsSkillToken(explicitSkillsCorpus, skill);

    // 1. Check demonstrated_skills from Phase 2
    for (const variant of variants) {
      const ev = demonstratedBySkill.get(variant.toLowerCase());
      if (ev) {
        return {
          match: {
            skill,
            requirement_type: requirementType,
            match_strength: 'demonstrated',
            candidate_evidence: ev,
            jd_evidence: jdEvidence,
          },
          inExactSkillsList,
        };
      }
    }

    // 2. Check work experience & project narratives with boundary-safe matching
    for (const entry of [...workEntries, ...projectEntries]) {
      if (matchesAnyVariant(entry.text, skill)) {
        return {
          match: {
            skill,
            requirement_type: requirementType,
            match_strength: 'demonstrated',
            candidate_evidence: entry.label,
            jd_evidence: jdEvidence,
          },
          inExactSkillsList,
        };
      }
    }

    // 3. Check explicit-only skills list
    if (matchesAnyVariant(explicitSkillsCorpus, skill)) {
      return {
        match: {
          skill,
          requirement_type: requirementType,
          match_strength: 'explicit_only',
          candidate_evidence: 'Listed in skills section without work or project evidence.',
          jd_evidence: jdEvidence,
        },
        inExactSkillsList,
      };
    }

    // 4. Check inferred skills (weighted 0.15, never classified as demonstrated/matched_required)
    for (const variant of variants) {
      const rationale = inferredBySkill.get(variant.toLowerCase());
      if (rationale) {
        return {
          match: {
            skill,
            requirement_type: requirementType,
            match_strength: 'inferred',
            candidate_evidence: `Inferred (${rationale})`,
            jd_evidence: jdEvidence,
          },
          inExactSkillsList: false,
        };
      }
    }

    return {
      match: {
        skill,
        requirement_type: requirementType,
        match_strength: 'missing',
        candidate_evidence: null,
        jd_evidence: jdEvidence,
      },
      inExactSkillsList: false,
    };
  };

  const requiredInput = jobSpec.required_skills;

  const skillMatches: MatchAnalysis['skill_matches'] = [];
  const matchedRequired: string[] = [];
  const framingGaps: string[] = [];
  const trueGaps: string[] = [];
  const weakEvidenceSkills: string[] = [];
  const missingPreferred: string[] = [];

  for (const reqSkill of requiredInput) {
    const { match, inExactSkillsList } = evaluateSkill(reqSkill, 'required');
    skillMatches.push(match);

    if (match.match_strength === 'demonstrated') {
      matchedRequired.push(match.skill);
      if (!inExactSkillsList) {
        framingGaps.push(match.skill);
      }
    } else if (match.match_strength === 'explicit_only') {
      weakEvidenceSkills.push(match.skill);
      framingGaps.push(match.skill);
    } else {
      // 'inferred' or 'missing' -> true gap
      trueGaps.push(match.skill);
    }
  }

  for (const prefSkill of jobSpec.preferred_skills) {
    const { match } = evaluateSkill(prefSkill, 'preferred');
    skillMatches.push(match);

    if (match.match_strength === 'missing' || match.match_strength === 'inferred') {
      missingPreferred.push(match.skill);
    } else if (match.match_strength === 'explicit_only') {
      weakEvidenceSkills.push(match.skill);
    }
  }

  // Dimension 1: Skill Demonstration (45%)
  const requiredMatches = skillMatches.filter((m) => m.requirement_type === 'required');
  const skillDemoScore =
    requiredMatches.length > 0
      ? Math.round(
          (requiredMatches.reduce((acc, m) => acc + EVIDENCE_WEIGHTS[m.match_strength], 0) /
            requiredMatches.length) *
            100
        )
      : null;

  const skillDemoSummary =
    skillDemoScore === null
      ? 'No required technical skills stated in JD.'
      : `${matchedRequired.length} of ${requiredMatches.length} required skills demonstrated in projects/experience; ${weakEvidenceSkills.filter((s) => requiredMatches.some((r) => r.skill === s)).length} listed without proof.`;

  // Dimension 2: Experience & Project Relevance (30%)
  const allWorkText = [...workEntries, ...projectEntries].map((e) => e.text).join(' ');
  const respList = jobSpec.responsibilities ?? [];
  const hasAnyWork = workEntries.length > 0 || projectEntries.length > 0;
  const parsedExpRange = parseExperienceYearsRange(jobSpec.experience_range);
  const candExp = estimateCandidateYears(profile);

  let expScore: number | null = null;
  let expSummary = 'JD does not state responsibilities or experience requirements.';

  if (respList.length > 0 || parsedExpRange) {
    if (!hasAnyWork && !parsedExpRange) {
      expScore = 0;
      expSummary = 'Candidate has no recorded work experience or projects for target responsibilities.';
    } else if (!hasAnyWork && parsedExpRange) {
      expScore = 0;
      expSummary = `Candidate has no recorded experience against required ${jobSpec.experience_range}.`;
    } else if (respList.length === 0 && parsedExpRange) {
      if (candExp.years === null) {
        expScore = null;
        expSummary = `Experience dates unclear; cannot verify against ${jobSpec.experience_range}.`;
      } else if (candExp.years < parsedExpRange.min) {
        expScore = Math.max(0, Math.round((candExp.years / parsedExpRange.min) * 100));
        expSummary = `Estimated ${candExp.years} yrs is below required ${parsedExpRange.min} yr(s).`;
      } else if (parsedExpRange.max != null && candExp.years > parsedExpRange.max) {
        expScore = Math.max(40, 100 - Math.round((candExp.years - parsedExpRange.max) * 10));
        expSummary = `Estimated ${candExp.years} yrs exceeds stated maximum ${parsedExpRange.max} yr(s).`;
      } else {
        expScore = 100;
        expSummary = `Estimated ${candExp.years} yrs satisfies ${jobSpec.experience_range}.`;
      }
    } else {
      const matchedResp = respList.filter((resp) => {
        const keywords = resp
          .toLowerCase()
          .split(/[^a-z0-9+.#]+/)
          .filter((w) => w.length >= 4);
        if (keywords.length === 0) return false;
        const hits = keywords.filter((kw) => containsSkillToken(allWorkText, kw)).length;
        return hits >= Math.min(2, keywords.length);
      }).length;
      const respScore = Math.round((matchedResp / respList.length) * 100);

      const proofBonus = [...workEntries, ...projectEntries].some((e) =>
        /\b\d+([.,]\d+)?\s*(%|x|ms|s|users|requests|k|mb|gb)\b/i.test(e.text)
      )
        ? 15
        : 0;

      let computedExpScore = Math.min(100, Math.round(respScore * 0.85 + proofBonus));
      if (parsedExpRange && candExp.years !== null) {
        if (candExp.years < parsedExpRange.min) {
          const ratio = candExp.years / parsedExpRange.min;
          const scaled = Math.round(computedExpScore * (0.35 + 0.65 * ratio));
          computedExpScore = ratio < 0.5 ? Math.min(scaled, Math.round(ratio * 100)) : scaled;
        } else if (parsedExpRange.max != null && candExp.years > parsedExpRange.max) {
          computedExpScore = Math.max(
            40,
            computedExpScore - Math.round((candExp.years - parsedExpRange.max) * 10)
          );
        }
      }
      expScore = computedExpScore;
      expSummary = `Evaluated ${workEntries.length} experience(s) and ${projectEntries.length} project(s) against ${respList.length} stated responsibilities${parsedExpRange ? ` (${jobSpec.experience_range})` : ''}.`;
    }
  }

  // Dimension 3: Qualification & Domain Fit (15%)
  const qualTargets = [
    ...(jobSpec.required_qualifications ?? []),
    ...(jobSpec.domain_keywords ?? []),
  ];
  const candQualCorpus = [
    profile.summary ?? '',
    ...profile.education.map((e) => `${e.degree} ${e.branch ?? ''} ${e.institution}`),
    ...profile.certifications,
    allWorkText,
  ].join(' ');

  const missingQualifications: string[] = [];
  let qualScore: number | null = null;
  let qualSummary = 'No formal qualifications or domain keywords stated in JD.';

  if (qualTargets.length > 0) {
    let matchedCount = 0;
    for (const q of qualTargets) {
      const isMatched = isQualificationMatched(q, profile, candQualCorpus);
      if (isMatched) {
        matchedCount += 1;
      } else if (jobSpec.required_qualifications.includes(q)) {
        missingQualifications.push(q);
      }
    }
    qualScore = Math.round((matchedCount / qualTargets.length) * 100);
    qualSummary = `Matched ${matchedCount} of ${qualTargets.length} qualification/domain signals.`;
  }

  // Dimension 4: Preferred Alignment (10%)
  const prefMatches = skillMatches.filter((m) => m.requirement_type === 'preferred');
  const prefScore =
    prefMatches.length > 0
      ? Math.round(
          (prefMatches.reduce((acc, m) => acc + EVIDENCE_WEIGHTS[m.match_strength], 0) /
            prefMatches.length) *
            100
        )
      : null;

  const prefSummary =
    prefMatches.length === 0
      ? 'No preferred skills stated in JD.'
      : `Matched ${prefMatches.length - missingPreferred.length} of ${prefMatches.length} preferred skills.`;

  // Overall score: null when JD has insufficient requirements
  const hasInsufficientJd =
    jobSpec.required_skills.length === 0 &&
    jobSpec.responsibilities.length === 0 &&
    jobSpec.required_qualifications.length === 0;

  let overallScore: number | null = null;
  if (!hasInsufficientJd) {
    const activeDims = [
      { score: skillDemoScore, weight: 0.45 },
      { score: expScore, weight: 0.3 },
      { score: qualScore, weight: 0.15 },
      { score: prefScore, weight: 0.1 },
    ].filter((d): d is { score: number; weight: number } => d.score !== null);

    if (activeDims.length > 0) {
      const totalWeight = activeDims.reduce((acc, d) => acc + d.weight, 0);
      const weightedSum = activeDims.reduce((acc, d) => acc + d.score * d.weight, 0);
      overallScore = Math.round(weightedSum / totalWeight);
    }
  }

  // Eligibility (evaluated before score_band so confirmed ineligibility is never concealed as 'strong')
  const eligibility = evaluateEligibility(profile, jobSpec, userBaseline);

  const scoreBand: MatchAnalysis['score_band'] =
    overallScore === null
      ? 'insufficient_data'
      : eligibility.overall === 'ineligible'
      ? overallScore >= 50
        ? 'fair'
        : 'weak'
      : overallScore >= 75
      ? 'strong'
      : overallScore >= 50
      ? 'fair'
      : 'weak';

  const experienceGaps = eligibility.conditions
    .filter((c) => c.condition === 'experience' && c.status === 'ineligible')
    .map((c) => c.reason);
  const unverifiedEligibility = eligibility.conditions
    .filter((c) => c.status === 'unknown' && c.jd_requirement !== null)
    .map((c) => `${c.condition}: ${c.reason}`);

  // Preparation priorities
  const priorities: MatchAnalysis['preparation_priorities'] = [];

  for (const cond of eligibility.conditions) {
    if (cond.status === 'ineligible') {
      priorities.push({
        priority: 'high',
        category: 'eligibility',
        title: `Eligibility blocker: ${cond.condition.replace('_', ' ')}`,
        action: cond.reason,
        evidence_basis: `JD requires ${cond.jd_requirement ?? 'criteria'}; candidate has ${cond.candidate_value ?? 'mismatch'}.`,
      });
    }
  }

  for (const gapSkill of trueGaps.slice(0, 3)) {
    priorities.push({
      priority: 'high',
      category: 'skill_gap',
      title: `Address missing required skill: ${gapSkill}`,
      action: `Build a small, verifiable project or review core fundamentals for ${gapSkill} before applying.`,
      evidence_basis: `${gapSkill} is required by the JD with no candidate project/work evidence.`,
    });
  }

  for (const weakSkill of Array.from(new Set(weakEvidenceSkills)).slice(0, 3)) {
    priorities.push({
      priority: 'medium',
      category: 'proof_defense',
      title: `Strengthen evidence for ${weakSkill}`,
      action: `Add concrete project or internship bullets demonstrating how you used ${weakSkill}.`,
      evidence_basis: `${weakSkill} is listed in your skills section without supporting work/project evidence.`,
    });
  }

  for (const fg of framingGaps.filter((s) => !weakEvidenceSkills.includes(s)).slice(0, 2)) {
    priorities.push({
      priority: 'medium',
      category: 'tailoring',
      title: `Surface ${fg} explicitly in resume`,
      action: `Review and approve resume diffs highlighting your existing ${fg} work.`,
      evidence_basis: `${fg} appears in your experience/projects but is missing exact JD phrasing.`,
    });
  }

  for (const unverified of unverifiedEligibility.slice(0, 2)) {
    priorities.push({
      priority: 'low',
      category: 'eligibility',
      title: 'Verify unconfirmed eligibility condition',
      action: unverified,
      evidence_basis: 'JD states an eligibility criterion that could not be verified from your profile.',
    });
  }

  // Confidence
  const profConf = profile.extraction_quality?.confidence ?? 'medium';
  const jdConf = jobSpec.extraction_quality?.confidence ?? 'medium';
  const confidence: 'high' | 'medium' | 'low' =
    profConf === 'low' || jdConf === 'low' || overallScore === null
      ? 'low'
      : profConf === 'medium' || jdConf === 'medium'
      ? 'medium'
      : 'high';

  const uniqueMatched = Array.from(new Set(matchedRequired));
  const matchedLower = new Set(uniqueMatched.map((s) => s.toLowerCase()));
  const uniqueFraming = Array.from(new Set(framingGaps)).filter(
    (s) => !matchedLower.has(s.toLowerCase())
  );
  const framingLower = new Set(uniqueFraming.map((s) => s.toLowerCase()));
  const uniqueTrueGaps = Array.from(new Set(trueGaps)).filter(
    (s) => !matchedLower.has(s.toLowerCase()) && !framingLower.has(s.toLowerCase())
  );

  return MatchAnalysisSchema.parse({
    matched_required: uniqueMatched,
    framing_gaps: uniqueFraming,
    true_gaps: uniqueTrueGaps,
    overall_score: overallScore,
    score_band: scoreBand,
    dimensions: {
      skill_demonstration: {
        score: skillDemoScore,
        weight: 0.45,
        summary: skillDemoSummary,
      },
      experience_relevance: {
        score: expScore,
        weight: 0.3,
        summary: expSummary,
      },
      qualification_fit: {
        score: qualScore,
        weight: 0.15,
        summary: qualSummary,
      },
      preferred_alignment: {
        score: prefScore,
        weight: 0.1,
        summary: prefSummary,
      },
    },
    eligibility,
    skill_matches: skillMatches,
    gaps: {
      missing_required: Array.from(new Set(trueGaps)),
      missing_preferred: Array.from(new Set(missingPreferred)),
      weak_evidence_skills: Array.from(new Set(weakEvidenceSkills)),
      missing_qualifications: Array.from(new Set(missingQualifications)),
      experience_gaps: experienceGaps,
      unverified_eligibility: unverifiedEligibility,
    },
    preparation_priorities: priorities,
    confidence,
  });
}

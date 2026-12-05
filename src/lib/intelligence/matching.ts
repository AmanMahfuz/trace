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
  'next.js': ['nextjs', 'app router'],
  typescript: ['ts'],
  javascript: ['js'],
  'node.js': ['nodejs', 'node'],
  react: ['reactjs', 'react.js'],
  'ci/cd': ['github actions', 'gitlab ci', 'continuous integration', 'continuous deployment'],
  aws: ['amazon web services', 'ec2', 's3', 'lambda'],
  gcp: ['google cloud', 'google cloud platform'],
  kubernetes: ['k8s'],
  docker: ['containerization', 'containers'],
  mongodb: ['mongo'],
  python: ['py', 'python3'],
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
  const synonyms = SYNONYM_MAP[key] ?? [];
  return Array.from(new Set([skill.trim(), normalized, ...synonyms].filter(Boolean)));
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

function estimateCandidateYears(profile: CandidateProfile): {
  years: number | null;
  hasUnclearDates: boolean;
} {
  if (!profile.experience || profile.experience.length === 0) {
    return { years: 0, hasUnclearDates: false };
  }

  let totalMonths = 0;
  let hasUnclearDates = false;

  for (const exp of profile.experience) {
    const factor = exp.employment_type === 'internship' ? 0.5 : 1.0;

    if (exp.duration) {
      const yrMatch = exp.duration.match(/(\d+(?:\.\d+)?)\s*(?:yrs?|years?)/i);
      const moMatch = exp.duration.match(/(\d+(?:\.\d+)?)\s*(?:mos?|months?)/i);
      if (yrMatch) {
        totalMonths += Number(yrMatch[1]) * 12 * factor;
        continue;
      }
      if (moMatch) {
        totalMonths += Number(moMatch[1]) * factor;
        continue;
      }
    }

    if (exp.start_date) {
      const startMs = Date.parse(exp.start_date);
      const endMs =
        !exp.end_date || /present|current|now/i.test(exp.end_date)
          ? Date.now()
          : Date.parse(exp.end_date);
      if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
        const months = Math.max(1, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24 * 30.4)));
        totalMonths += months * factor;
        continue;
      }
    }

    hasUnclearDates = true;
  }

  if (totalMonths === 0 && hasUnclearDates) {
    return { years: null, hasUnclearDates: true };
  }

  return { years: Number((totalMonths / 12).toFixed(2)), hasUnclearDates };
}

function parseCandidateScoreWithScale(
  userBaseline?: UserProfile | null,
  profile?: CandidateProfile
): { value: number; scale: 'cgpa10' | 'pct100' } | null {
  if (userBaseline?.aggregate_pct != null) {
    const val = Number(userBaseline.aggregate_pct);
    if (!Number.isNaN(val)) {
      return { value: val, scale: val <= 10 ? 'cgpa10' : 'pct100' };
    }
  }

  for (const edu of profile?.education ?? []) {
    if (!edu.score) continue;
    const raw = edu.score.trim();
    const numMatch = raw.match(/(\d+(?:\.\d+)?)/);
    if (!numMatch) continue;
    const val = Number(numMatch[1]);
    if (Number.isNaN(val)) continue;
    if (/cgpa|\/\s*10\b/i.test(raw) || val <= 10) {
      return { value: val, scale: 'cgpa10' };
    }
    if (/%|\/\s*100\b/i.test(raw) || val > 10) {
      return { value: val, scale: 'pct100' };
    }
  }

  return null;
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
  } else {
    conditions.push({
      condition: 'grad_year',
      status: 'unknown',
      jd_requirement: null,
      candidate_value: candidateGradYear != null ? String(candidateGradYear) : null,
      reason: 'No graduation year restriction stated in JD.',
    });
  }

  // 2. Experience requirements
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
    } else if (candExp.years >= parsedExpRange.min) {
      conditions.push({
        condition: 'experience',
        status: 'eligible',
        jd_requirement: jobSpec.experience_range,
        candidate_value: `${candExp.years} yrs`,
        reason: `Estimated ${candExp.years} yrs meets minimum ${parsedExpRange.min} yr(s).`,
      });
    } else {
      conditions.push({
        condition: 'experience',
        status: 'ineligible',
        jd_requirement: jobSpec.experience_range,
        candidate_value: `${candExp.years} yrs`,
        reason: `Estimated ${candExp.years} yrs is below required ${parsedExpRange.min} yr(s).`,
      });
    }
  } else {
    conditions.push({
      condition: 'experience',
      status: 'unknown',
      jd_requirement: jobSpec.experience_range,
      candidate_value: candExp.years !== null ? `${candExp.years} yrs` : null,
      reason: 'JD does not state a numeric experience requirement.',
    });
  }

  // 3. CGPA / Aggregate
  if (jobSpec.min_cgpa != null) {
    const jdScale = jobSpec.min_cgpa <= 10 ? 'cgpa10' : 'pct100';
    const candScore = parseCandidateScoreWithScale(userBaseline, profile);
    if (!candScore) {
      conditions.push({
        condition: 'cgpa',
        status: 'unknown',
        jd_requirement: String(jobSpec.min_cgpa),
        candidate_value: null,
        reason: 'JD specifies a minimum academic score, but candidate score is missing.',
      });
    } else if (candScore.scale !== jdScale) {
      conditions.push({
        condition: 'cgpa',
        status: 'unknown',
        jd_requirement: `${jobSpec.min_cgpa} (${jdScale === 'cgpa10' ? 'CGPA' : '%'})`,
        candidate_value: `${candScore.value} (${candScore.scale === 'cgpa10' ? 'CGPA' : '%'})`,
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
  } else {
    conditions.push({
      condition: 'cgpa',
      status: 'unknown',
      jd_requirement: null,
      candidate_value: null,
      reason: 'No CGPA or percentage cutoff stated in JD.',
    });
  }

  // 4. Backlogs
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
  } else {
    conditions.push({
      condition: 'backlogs',
      status: 'unknown',
      jd_requirement: null,
      candidate_value: userBaseline?.active_backlogs != null ? String(userBaseline.active_backlogs) : null,
      reason: 'No backlog restriction stated in JD.',
    });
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

  const overall: 'eligible' | 'ineligible' | 'unknown' = conditions.some(
    (c) => c.status === 'ineligible'
  )
    ? 'ineligible'
    : conditions.every((c) => c.status === 'eligible')
    ? 'eligible'
    : 'unknown';

  return { overall, conditions };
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

  const requiredInput =
    jobSpec.required_skills.length > 0
      ? jobSpec.required_skills
      : jobSpec.tools_and_technologies;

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

  let expScore: number | null = null;
  let expSummary = 'JD does not state responsibilities or experience requirements.';

  if (respList.length > 0 || jobSpec.experience_range) {
    if (!hasAnyWork) {
      expScore = 0;
      expSummary = 'Candidate has no recorded work experience or projects for target responsibilities.';
    } else {
      let respScore = 50;
      if (respList.length > 0) {
        const matchedResp = respList.filter((resp) => {
          const keywords = resp
            .toLowerCase()
            .split(/[^a-z0-9+.#]+/)
            .filter((w) => w.length >= 4);
          if (keywords.length === 0) return false;
          const hits = keywords.filter((kw) => containsSkillToken(allWorkText, kw)).length;
          return hits >= Math.min(2, keywords.length);
        }).length;
        respScore = Math.round((matchedResp / respList.length) * 100);
      }

      const proofBonus = [...workEntries, ...projectEntries].some((e) =>
        /\b\d+([.,]\d+)?\s*(%|x|ms|s|users|requests|k|mb|gb)\b/i.test(e.text)
      )
        ? 15
        : 0;

      expScore = Math.min(100, Math.round(respScore * 0.85 + proofBonus));
      expSummary = `Evaluated ${workEntries.length} experience(s) and ${projectEntries.length} project(s) against ${respList.length} stated responsibilities.`;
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
      const tokens = q
        .toLowerCase()
        .split(/[^a-z0-9+.#]+/)
        .filter((w) => w.length >= 3);
      const isMatched =
        tokens.length > 0 &&
        tokens.some((tok) => containsSkillToken(candQualCorpus, tok));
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

  const scoreBand: MatchAnalysis['score_band'] =
    overallScore === null
      ? 'insufficient_data'
      : overallScore >= 75
      ? 'strong'
      : overallScore >= 50
      ? 'fair'
      : 'weak';

  // Eligibility
  const eligibility = evaluateEligibility(profile, jobSpec, userBaseline);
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

  return MatchAnalysisSchema.parse({
    matched_required: Array.from(new Set(matchedRequired)),
    framing_gaps: Array.from(new Set(framingGaps)),
    true_gaps: Array.from(new Set(trueGaps)),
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

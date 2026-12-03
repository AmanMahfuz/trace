export interface CandidateProfile {
  skills: string[];
  experience: Array<{
    role: string;
    company: string;
    bullets: string[];
  }>;
  projects?: Array<{
    name: string;
    tech: string[];
    bullets: string[];
  }>;
}

export interface JobSpec {
  role_title: string;
  company_name: string;
  must_have_skills: string[];
  nice_to_have_skills: string[];
  domain_keywords: string[];
}

export interface GapAnalysisResult {
  baseline_ats_score: number;
  matched_keywords: string[];
  framing_gaps: string[]; // Present in profile corpus, missing exact JD phrasing
  true_gaps: string[]; // Absent from profile corpus entirely
}

// Lightweight canonical synonym map for deterministic pre-LLM matching
const SYNONYM_MAP: Record<string, string[]> = {
  postgres: ['postgresql', 'supabase', 'psql', 'relational database'],
  postgresql: ['postgres', 'supabase', 'sql'],
  nextjs: ['next.js', 'next', 'app router', 'ssr'],
  'next.js': ['nextjs', 'next', 'react framework'],
  typescript: ['ts', 'typed javascript'],
  ci_cd: ['github actions', 'gitlab ci', 'continuous integration', 'continuous deployment'],
  aws: ['amazon web services', 'ec2', 's3', 'lambda'],
};

function normalizeToken(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9+.#]/g, ' ').trim();
}

export function computeDeterministicAtsScore(
  profile: CandidateProfile,
  jobSpec: JobSpec
): GapAnalysisResult {
  const fullCorpus = normalizeToken(
    [
      ...profile.skills,
      ...profile.experience.flatMap((e) => [e.role, ...e.bullets]),
      ...(profile.projects?.flatMap((p) => [p.name, ...p.tech, ...p.bullets]) ?? []),
    ].join(' ')
  );

  const matched_keywords: string[] = [];
  const framing_gaps: string[] = [];
  const true_gaps: string[] = [];

  const evaluateRequirement = (rawTerm: string) => {
    const term = normalizeToken(rawTerm);
    if (!term) return;

    // 1. Exact lexical match in resume corpus
    if (fullCorpus.includes(term)) {
      matched_keywords.push(rawTerm);
      return;
    }

    // 2. Synonym / adjacent evidence check -> Framing Gap
    const variants = SYNONYM_MAP[term] ?? [];
    const hasAdjacentEvidence = variants.some((v) => fullCorpus.includes(normalizeToken(v)));

    if (hasAdjacentEvidence) {
      framing_gaps.push(rawTerm);
    } else {
      true_gaps.push(rawTerm);
    }
  };

  // Weight must-have skills at 2x compared to nice-to-have/domain keywords
  jobSpec.must_have_skills.forEach(evaluateRequirement);
  const mustHaveCount = jobSpec.must_have_skills.length;
  const mustHaveMatched = matched_keywords.length;

  [...jobSpec.nice_to_have_skills, ...jobSpec.domain_keywords].forEach(evaluateRequirement);

  const secondaryTotal = jobSpec.nice_to_have_skills.length + jobSpec.domain_keywords.length;
  const secondaryMatched = matched_keywords.length - mustHaveMatched;

  const weightedEarned = mustHaveMatched * 2 + secondaryMatched;
  const weightedMax = Math.max(1, mustHaveCount * 2 + secondaryTotal);

  const baseline_ats_score = Math.round((weightedEarned / weightedMax) * 100);

  return {
    baseline_ats_score,
    matched_keywords: Array.from(new Set(matched_keywords)),
    framing_gaps: Array.from(new Set(framing_gaps)),
    true_gaps: Array.from(new Set(true_gaps)),
  };
}

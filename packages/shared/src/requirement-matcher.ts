import type { ResumeDocument } from './resume-document';

export type RequirementGrade = 'Proven' | 'Mentioned' | 'Listed only' | 'Missing';
export type ExclusiveRequirementBucket = 'proven' | 'listed' | 'adjacent' | 'missing';
export type RequirementHitType = 'bullet' | 'project_tech' | 'skills_list' | 'summary';

export function requirementGradeToBucket(grade: RequirementGrade): ExclusiveRequirementBucket {
  switch (grade) {
    case 'Proven':
      return 'proven';
    case 'Listed only':
      return 'listed';
    case 'Mentioned':
      return 'adjacent';
    default:
      return 'missing';
  }
}

/**
 * Splits compound/parenthesized JD requirement phrases into atomic testable concepts.
 * Examples:
 * - "Linux and Windows" -> ["Linux", "Windows"]
 * - "networking fundamentals (TCP/IP, DNS, HTTP, HTTPS)" -> ["TCP/IP", "DNS", "HTTP", "HTTPS"]
 * - "Git and basic command-line operations" -> ["Git", "command-line operations"]
 */
export function splitCompoundRequirement(raw: string): string[] {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  // Parenthesized concrete list (e.g. "networking fundamentals (TCP/IP, DNS, HTTP, HTTPS)")
  const parenMatch = clean.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    const inside = parenMatch[2]
      .split(/\s*,\s*|\s+\bor\b\s+/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (inside.length >= 2 && !/^(rls|e\.g\.|etc\.?)$/i.test(inside[0])) {
      return inside;
    }
  }

  // Two distinct operating systems / tools joined by "and"
  if (/^linux\s+and\s+windows(?:\s+operating\s+systems)?$/i.test(clean)) {
    return ['Linux', 'Windows'];
  }
  const gitCli = clean.match(/\bgit\b\s+and\s+(?:basic\s+)?(command[- ]line(?:\s+operations)?)/i);
  if (gitCli) {
    return ['Git', gitCli[1].trim()];
  }

  return [clean];
}

/**
 * Safe ONE-WAY implications (never reverse!):
 * key = target JD requirement, values = concrete resume evidence that implies familiarity.
 */
const ONE_WAY_IMPLICATIONS: Record<string, string[]> = {
  sql: ['postgresql', 'postgres', 'psql', 'supabase', 'mysql', 'sqlite'],
  databases: ['postgresql', 'postgres', 'supabase', 'mysql', 'mongodb', 'redis', 'sql', 'sqlite', 'firebase'],
  database: ['postgresql', 'postgres', 'supabase', 'mysql', 'mongodb', 'redis', 'sql', 'sqlite', 'firebase'],
  react: ['next.js', 'nextjs'],
  javascript: ['typescript', 'react', 'next.js', 'node.js'],
  git: ['github', 'gitlab'],
  'e2e testing': ['playwright'],
  'end-to-end testing': ['playwright'],
  'browser automation': ['playwright'],
  'authentication and authorization': ['supabase auth', 'auth', 'row-level security', 'rls', 'role-based', 'authentication', 'authorization'],
  'authentication and authorization flows': ['supabase auth', 'auth', 'row-level security', 'rls', 'role-based', 'authentication', 'authorization'],
  'authentication and authorization mechanisms': ['supabase auth', 'auth', 'row-level security', 'rls', 'role-based', 'authentication', 'authorization'],
  'access control': ['row-level security', 'rls', 'role-based', 'supabase auth', 'auth'],
  'python scripting': ['python'],
  'python or bash scripting': ['python'],
};

export interface RequirementHit {
  id: string;
  type: RequirementHitType;
  sectionTitle: string;
  label: string;
  text: string;
  weak?: boolean;
}

export interface RequirementMatchResult {
  requirement: string;
  grade: RequirementGrade;
  hits: RequirementHit[];
  matchedVariants: string[];
}

const REQUIREMENT_ALIASES: Record<string, string[]> = {
  'node.js': ['node.js', 'nodejs', 'node js', 'node'],
  nodejs: ['nodejs', 'node.js', 'node js', 'node'],
  react: ['react', 'reactjs', 'react.js'],
  'react native': ['react native', 'react-native'],
  'next.js': ['next.js', 'nextjs', 'app router'],
  nextjs: ['nextjs', 'next.js', 'app router'],
  typescript: ['typescript', 'ts'],
  javascript: ['javascript', 'js'],
  postgresql: ['postgresql', 'postgres', 'psql', 'supabase'],
  'c++': ['c++', 'cpp'],
  '.net': ['.net', 'dotnet', 'asp.net', 'asp.net core'],
  'c#': ['c#', 'csharp'],
  'ci/cd': ['ci/cd', 'github actions', 'gitlab ci', 'continuous integration', 'continuous deployment'],
  'ci/cd pipelines': ['ci/cd', 'github actions', 'gitlab ci', 'continuous integration', 'continuous deployment'],
  'rest apis': ['rest apis', 'rest api', 'restful', 'restful apis'],
  'rest api design': ['rest apis', 'rest api', 'restful', 'restful apis'],
  'rest api integration': ['rest apis', 'rest api', 'restful', 'restful apis'],
  'row-level security': ['row-level security', 'rls', 'supabase rls'],
  'row-level security (rls)': ['row-level security', 'rls', 'supabase rls'],
  'core web vitals optimization': ['core web vitals', 'core web vitals optimization'],
  'responsive ui engineering': ['responsive ui engineering', 'responsive web applications', 'responsive ui', 'responsive design', 'responsive'],
  'structured json extraction': ['structured json extraction', 'strict json schemas', 'json schemas', 'json schema', 'structured outputs'],
  'authentication and authorization flows': ['authentication and authorization flows', 'supabase auth', 'auth', 'authentication', 'authorization', 'row-level security', 'rls', 'role-based'],
  'authentication and authorization': ['authentication and authorization', 'supabase auth', 'auth', 'authentication', 'authorization', 'row-level security', 'rls', 'role-based'],
  'authentication and authorization mechanisms': ['authentication and authorization mechanisms', 'supabase auth', 'auth', 'authentication', 'authorization', 'row-level security', 'rls', 'role-based'],
  'access control': ['access control', 'row-level security', 'rls', 'role-based', 'supabase auth', 'auth'],
  'e2e testing': ['e2e testing', 'end-to-end testing', 'playwright'],
  'browser automation': ['browser automation', 'playwright'],
  'python scripting': ['python scripting', 'python'],
  'python or bash scripting': ['python or bash scripting', 'python', 'bash'],
  llm: ['llm', 'llms', 'large language model', 'large language models'],
  llms: ['llm', 'llms', 'large language model', 'large language models'],
  'large language models': ['llm', 'llms', 'large language model', 'large language models'],
  'llm application development': [
    'llm application development',
    'llm',
    'llm-backed',
    'llm-powered',
    'gemini api',
    'ollama',
    'prompt engineering',
    'llm evaluation',
  ],
  docker: ['docker', 'containerization', 'containers'],
  kubernetes: ['kubernetes', 'k8s'],
  mongodb: ['mongodb', 'mongo'],
  python: ['python', 'py', 'python3'],
  aws: ['aws', 'amazon web services', 'ec2', 's3', 'lambda'],
  gcp: ['gcp', 'google cloud', 'google cloud platform'],
  databases: ['databases', 'database', 'postgresql', 'postgres', 'mysql', 'mongodb', 'redis', 'sql', 'supabase', 'firebase', 'sqlite'],
  database: ['databases', 'database', 'postgresql', 'postgres', 'mysql', 'mongodb', 'redis', 'sql', 'supabase', 'firebase', 'sqlite'],
  'cloud platforms': ['cloud platforms', 'aws', 'azure', 'gcp', 'google cloud', 'vercel', 'netlify', 'supabase'],
  'version control': ['version control', 'git', 'github', 'gitlab'],
  testing: ['testing', 'playwright', 'jest', 'vitest', 'cypress'],
  'frontend frameworks': ['frontend frameworks', 'react', 'next.js', 'vue', 'angular'],
};

/** Dictionary entries that are compound phrases rather than single-skill synonyms. */
const PHRASE_REQUIREMENTS = new Set<string>([
  'llm application development',
]);

/** Longer compound phrases that should not be partially matched by a shorter base token. */
const COMPOUND_EXCLUSIONS: Record<string, string[]> = {
  react: ['react native', 'react-native'],
  reactjs: ['react native', 'react-native'],
  'react.js': ['react native', 'react-native'],
  java: ['javascript'],
};

export function canonicalRequirementKey(term: string): string {
  const clean = term.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!clean) return '';
  if (REQUIREMENT_ALIASES[clean] && !PHRASE_REQUIREMENTS.has(clean)) {
    return REQUIREMENT_ALIASES[clean][0];
  }
  for (const [canon, variants] of Object.entries(REQUIREMENT_ALIASES)) {
    if (PHRASE_REQUIREMENTS.has(canon)) continue;
    if (variants.includes(clean)) return variants[0];
  }
  return clean;
}

export function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractParenParts(term: string): string[] {
  const m = term.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (!m) return [];
  return [m[1].trim(), ...m[2].split(',').map((s) => s.trim())].filter(Boolean);
}

export function getRequirementVariants(requirement: string, aliases: string[] = []): string[] {
  const clean = requirement.trim();
  if (!clean) return [];
  const key = clean.toLowerCase();
  const dictAliases = REQUIREMENT_ALIASES[key] ?? [];
  const parenParts = extractParenParts(clean);
  return Array.from(
    new Set([clean, ...parenParts, ...dictAliases, ...aliases.map((a) => a.trim())].filter(Boolean))
  );
}

function getOwnAndLooseVariants(
  requirement: string,
  aliases: string[] = []
): { own: string[]; loose: string[] } {
  const clean = requirement.trim();
  if (!clean) return { own: [], loose: [] };
  const key = clean.toLowerCase();
  const dictAliases = REQUIREMENT_ALIASES[key] ?? [];
  const oneWay = ONE_WAY_IMPLICATIONS[key] ?? [];
  const parenParts = extractParenParts(clean);
  const isKnownSkill = Boolean(REQUIREMENT_ALIASES[key]) && !PHRASE_REQUIREMENTS.has(key);

  if (isKnownSkill) {
    const own = Array.from(new Set([clean, ...parenParts, ...dictAliases, ...oneWay].filter(Boolean)));
    const ownLower = new Set(own.map((v) => v.toLowerCase()));
    const loose = aliases
      .map((a) => a.trim())
      .filter((a) => a && !ownLower.has(a.toLowerCase()));
    return { own, loose };
  }

  // Phrase requirement or unknown term: exact name is "own";
  // dictionary/one-way implications can still grade honestly when backed by a bullet.
  const own = [clean];
  const ownLower = new Set([clean.toLowerCase()]);
  const loose = Array.from(
    new Set(
      [...dictAliases, ...oneWay, ...aliases.map((a) => a.trim())].filter(
        (a) => a && !ownLower.has(a.toLowerCase())
      )
    )
  );
  return { own, loose };
}

function maskExcludedCompounds(text: string, variant: string): string {
  const exclusions = COMPOUND_EXCLUSIONS[variant.toLowerCase()];
  if (!exclusions || exclusions.length === 0) return text;
  let masked = text;
  for (const phrase of exclusions) {
    const re = new RegExp(`(?<![A-Za-z0-9+#.])${escapeRegExp(phrase)}(?![A-Za-z0-9+#])`, 'gi');
    masked = masked.replace(re, (m) => ' '.repeat(m.length));
  }
  return masked;
}

function buildBoundaryRegex(term: string): RegExp {
  return new RegExp(`(?<![A-Za-z0-9+#.])${escapeRegExp(term)}(?![A-Za-z0-9+#])`, 'gi');
}

export function findVariantMatchesInText(
  text: string,
  requirement: string,
  aliases: string[] = []
): Array<{ start: number; end: number; variant: string }> {
  if (!text || !requirement.trim()) return [];
  const variants = getRequirementVariants(requirement, aliases).sort((a, b) => b.length - a.length);
  const ranges: Array<{ start: number; end: number; variant: string }> = [];

  for (const variant of variants) {
    const searchable = maskExcludedCompounds(text, variant);
    const re = buildBoundaryRegex(variant);
    let m: RegExpExecArray | null;
    while ((m = re.exec(searchable)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (!ranges.some((r) => !(end <= r.start || start >= r.end))) {
        ranges.push({ start, end, variant });
      }
      if (m[0].length === 0) break;
    }
  }

  return ranges.sort((a, b) => a.start - b.start);
}

export function containsRequirementToken(text: string, requirement: string): boolean {
  return findVariantMatchesInText(text, requirement).length > 0;
}

export function findKeywordRanges(
  text: string,
  keywords: string[]
): Array<{ start: number; end: number }> {
  if (!text || keywords.length === 0) return [];
  const all: Array<{ start: number; end: number }> = [];
  for (const kw of keywords) {
    for (const match of findVariantMatchesInText(text, kw)) {
      all.push({ start: match.start, end: match.end });
    }
  }
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const r of all) {
    const prev = merged[merged.length - 1];
    if (!prev || r.start >= prev.end) {
      merged.push({ ...r });
    } else if (r.end > prev.end) {
      prev.end = r.end;
    }
  }
  return merged;
}

export function splitTextByKeywords(
  text: string,
  keywords: string[],
  enabled = true
): Array<{ text: string; highlighted: boolean }> {
  if (!enabled || !text || keywords.length === 0) {
    return text ? [{ text, highlighted: false }] : [];
  }
  const ranges = findKeywordRanges(text, keywords);
  if (ranges.length === 0) return [{ text, highlighted: false }];

  const segments: Array<{ text: string; highlighted: boolean }> = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) {
      segments.push({ text: text.slice(cursor, r.start), highlighted: false });
    }
    segments.push({ text: text.slice(r.start, r.end), highlighted: true });
    cursor = r.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }
  return segments;
}

const HIT_WHERE_ORDER: Record<RequirementHitType, number> = {
  bullet: 0,
  project_tech: 1,
  summary: 2,
  skills_list: 3,
};

export function matchRequirement(
  resume: ResumeDocument,
  requirement: string,
  aliases: string[] = []
): RequirementMatchResult {
  const cleanReq = requirement.trim();
  if (!cleanReq) {
    return { requirement, grade: 'Missing', hits: [], matchedVariants: [] };
  }

  const { own, loose } = getOwnAndLooseVariants(cleanReq, aliases);
  const hits: RequirementHit[] = [];
  const matchedVariants = new Set<string>();

  const findInVariants = (text: string, variants: string[]): string[] => {
    const found: string[] = [];
    for (const variant of [...variants].sort((a, b) => b.length - a.length)) {
      const searchable = maskExcludedCompounds(text, variant);
      const re = buildBoundaryRegex(variant);
      if (re.test(searchable)) {
        found.push(variant);
      }
    }
    return found;
  };

  const recordMatches = (
    text: string,
    hitMeta: Omit<RequirementHit, 'text' | 'weak'>
  ) => {
    const ownMatches = findInVariants(text, own);
    if (ownMatches.length > 0) {
      for (const m of ownMatches) matchedVariants.add(m);
      hits.push({ ...hitMeta, text });
      return;
    }
    const looseMatches = findInVariants(text, loose);
    if (looseMatches.length > 0) {
      for (const m of looseMatches) matchedVariants.add(m);
      hits.push({ ...hitMeta, text, weak: true });
    }
  };

  if (resume.summary) {
    recordMatches(resume.summary, {
      id: 'summary',
      type: 'summary',
      sectionTitle: 'Summary',
      label: 'Summary',
    });
  }

  resume.skills.forEach((skill, idx) => {
    recordMatches(skill, {
      id: `skill-${idx}`,
      type: 'skills_list',
      sectionTitle: 'Technical Skills',
      label: 'Skills',
    });
  });

  resume.experience.forEach((exp, eIdx) => {
    const expId = exp.id || `exp-${eIdx}`;
    const expLabel = [exp.role, exp.company].filter(Boolean).join(' — ') || 'Experience';
    exp.bullets.forEach((b, bIdx) => {
      const bId = exp.bulletIds?.[bIdx] || `${expId}-b-${bIdx}`;
      recordMatches(b, {
        id: bId,
        type: 'bullet',
        sectionTitle: 'Work Experience',
        label: expLabel,
      });
    });
  });

  resume.projects.forEach((proj, pIdx) => {
    const projId = proj.id || `proj-${pIdx}`;
    const projLabel = proj.name || 'Project';
    if (proj.tech.length > 0) {
      recordMatches(proj.tech.join(', '), {
        id: `${projId}-tech`,
        type: 'project_tech',
        sectionTitle: 'Projects',
        label: `${projLabel} (Tech)`,
      });
    }
    proj.bullets.forEach((b, bIdx) => {
      const bId = proj.bulletIds?.[bIdx] || `${projId}-b-${bIdx}`;
      recordMatches(b, {
        id: bId,
        type: 'bullet',
        sectionTitle: 'Projects',
        label: projLabel,
      });
    });
  });

  // Contextual one-way match: "Python scripting" is proven when a project/experience lists
  // Python and describes automation/pipeline/script work in its bullets.
  const reqLower = cleanReq.toLowerCase();
  if (
    (reqLower === 'python scripting' || reqLower === 'python or bash scripting') &&
    !hits.some((h) => h.type === 'bullet' && !h.weak)
  ) {
    resume.projects.forEach((proj, pIdx) => {
      const hasPythonTech = proj.tech.some((t) => /\bpython\b/i.test(t));
      if (!hasPythonTech) return;
      const projId = proj.id || `proj-${pIdx}`;
      proj.bullets.forEach((b, bIdx) => {
        if (/\b(automat(?:e|ed|ion|ing)|pipeline|script(?:s|ing)?|scrap(?:e|er|ing))\b/i.test(b)) {
          const bId = proj.bulletIds?.[bIdx] || `${projId}-b-${bIdx}`;
          if (!hits.some((h) => h.id === bId)) {
            matchedVariants.add('Python');
            hits.push({
              id: bId,
              type: 'bullet',
              sectionTitle: 'Projects',
              label: proj.name || 'Project',
              text: b,
            });
          }
        }
      });
    });
  }

  hits.sort((a, b) => {
    const wa = a.weak ? 1 : 0;
    const wb = b.weak ? 1 : 0;
    return wa - wb || HIT_WHERE_ORDER[a.type] - HIT_WHERE_ORDER[b.type];
  });

  const grade: RequirementGrade = hits.some((h) => h.type === 'bullet' && !h.weak)
    ? 'Proven'
    : hits.some((h) => h.type === 'bullet' || h.type === 'summary' || h.type === 'project_tech')
      ? 'Mentioned'
      : hits.some((h) => h.type === 'skills_list')
        ? 'Listed only'
        : 'Missing';

  return {
    requirement: cleanReq,
    grade,
    hits,
    matchedVariants: Array.from(matchedVariants),
  };
}

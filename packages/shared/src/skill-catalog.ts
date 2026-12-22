export type SkillCategoryKey = 'languages' | 'frameworks' | 'databases' | 'tools' | 'other';

export const SKILL_CATEGORY_LABELS: Record<SkillCategoryKey, string> = {
  languages: 'Languages',
  frameworks: 'Frameworks and libraries',
  databases: 'Databases and cloud',
  tools: 'Tools',
  other: 'Other',
};

const SKILL_ALIASES: Record<string, string> = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  py: 'Python',
  python: 'Python',
  python3: 'Python',
  reactjs: 'React',
  'react.js': 'React',
  react: 'React',
  nextjs: 'Next.js',
  'next.js': 'Next.js',
  next: 'Next.js',
  nodejs: 'Node.js',
  'node.js': 'Node.js',
  node: 'Node.js',
  expressjs: 'Express',
  'express.js': 'Express',
  express: 'Express',
  postgres: 'PostgreSQL',
  postgresql: 'PostgreSQL',
  psql: 'PostgreSQL',
  mongo: 'MongoDB',
  mongodb: 'MongoDB',
  tailwind: 'Tailwind CSS',
  tailwindcss: 'Tailwind CSS',
  'tailwind css': 'Tailwind CSS',
  k8s: 'Kubernetes',
  kubernetes: 'Kubernetes',
  aws: 'AWS',
  'amazon web services': 'AWS',
  gcp: 'GCP',
  'google cloud': 'GCP',
  docker: 'Docker',
  git: 'Git',
  github: 'GitHub',
  'github actions': 'GitHub Actions',
  'ci/cd': 'CI/CD',
  cicd: 'CI/CD',
  cpp: 'C++',
  'c++': 'C++',
  csharp: 'C#',
  'c#': 'C#',
  golang: 'Go',
  go: 'Go',
  fastapi: 'FastAPI',
  graphql: 'GraphQL',
  redis: 'Redis',
  sql: 'SQL',
  mysql: 'MySQL',
  sqlite: 'SQLite',
  supabase: 'Supabase',
  firebase: 'Firebase',
  prisma: 'Prisma',
  drizzle: 'Drizzle ORM',
  vitest: 'Vitest',
  jest: 'Jest',
  playwright: 'Playwright',
  linux: 'Linux',
  figma: 'Figma',
  vercel: 'Vercel',
};

const SKILL_CATEGORY_MAP: Record<string, SkillCategoryKey> = {
  // Languages
  JavaScript: 'languages',
  TypeScript: 'languages',
  Python: 'languages',
  Java: 'languages',
  'C++': 'languages',
  'C#': 'languages',
  C: 'languages',
  Go: 'languages',
  Rust: 'languages',
  SQL: 'languages',
  HTML: 'languages',
  CSS: 'languages',
  Bash: 'languages',
  // Frameworks & libraries
  React: 'frameworks',
  'Next.js': 'frameworks',
  'Node.js': 'frameworks',
  Express: 'frameworks',
  FastAPI: 'frameworks',
  Django: 'frameworks',
  Flask: 'frameworks',
  'Spring Boot': 'frameworks',
  Angular: 'frameworks',
  Vue: 'frameworks',
  'Tailwind CSS': 'frameworks',
  Redux: 'frameworks',
  GraphQL: 'frameworks',
  Prisma: 'frameworks',
  'Drizzle ORM': 'frameworks',
  // Databases & cloud
  PostgreSQL: 'databases',
  MongoDB: 'databases',
  MySQL: 'databases',
  SQLite: 'databases',
  Redis: 'databases',
  Supabase: 'databases',
  Firebase: 'databases',
  AWS: 'databases',
  GCP: 'databases',
  Azure: 'databases',
  Vercel: 'databases',
  Cloudflare: 'databases',
  // Tools
  Docker: 'tools',
  Kubernetes: 'tools',
  Git: 'tools',
  GitHub: 'tools',
  'GitHub Actions': 'tools',
  'CI/CD': 'tools',
  Vitest: 'tools',
  Jest: 'tools',
  Playwright: 'tools',
  Linux: 'tools',
  Figma: 'tools',
  Postman: 'tools',
  Vite: 'tools',
};

const RELATED_SKILLS: Record<string, string[]> = {
  React: ['Next.js', 'TypeScript', 'Tailwind CSS', 'Redux'],
  'Next.js': ['React', 'TypeScript', 'Vercel', 'Tailwind CSS'],
  'Node.js': ['Express', 'TypeScript', 'PostgreSQL', 'Docker'],
  TypeScript: ['JavaScript', 'React', 'Node.js', 'Vitest'],
  Python: ['FastAPI', 'Django', 'PostgreSQL', 'Docker'],
  PostgreSQL: ['SQL', 'Prisma', 'Supabase', 'Redis'],
  Docker: ['Kubernetes', 'CI/CD', 'Linux', 'GitHub Actions'],
  AWS: ['Docker', 'PostgreSQL', 'CI/CD', 'Linux'],
};

export const LOCAL_SKILL_SUGGESTIONS: string[] = Array.from(
  new Set([...Object.keys(SKILL_CATEGORY_MAP), ...Object.values(SKILL_ALIASES)])
).sort((a, b) => a.localeCompare(b));

/**
 * Splits pasted or typed skill text by comma, semicolon, or newline while
 * preserving commas inside parentheses/brackets (e.g. "AWS (S3, EC2)").
 */
export function parseSkillInputText(raw: string): string[] {
  const results: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
      current += ch;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (depth === 0 && (ch === ',' || ch === ';' || ch === '\n' || ch === '\r')) {
      const trimmed = current.trim();
      if (trimmed) results.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }

  const tail = current.trim();
  if (tail) results.push(tail);
  return results;
}

const GENERIC_SKILL_PHRASES = new Set([
  'databases',
  'database',
  'cloud storage',
  'cloud platforms',
  'networking',
  'shell scripting',
  'version control',
  'testing',
  'frontend frameworks',
  'backend frameworks',
  'operating systems',
  'responsive ui engineering',
  'rest api design',
  'rest api integration',
  'authentication and authorization flows',
  'structured json extraction',
]);

/**
 * Returns true when a term is a broad JD category label (e.g. "Databases", "Cloud storage",
 * "Networking", "Shell scripting") rather than a concrete tool/language/framework.
 */
export function isGenericSkillPhrase(raw: string): boolean {
  return GENERIC_SKILL_PHRASES.has(raw.trim().toLowerCase());
}

export function normalizeSkillEntry(raw: string): {
  skill: string;
  correctedFrom?: string;
  category: SkillCategoryKey;
} {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  const canonical = SKILL_ALIASES[lower];
  const finalSkill = canonical ?? trimmed;
  const correctedFrom = canonical && canonical !== trimmed ? trimmed : undefined;

  let category: SkillCategoryKey = SKILL_CATEGORY_MAP[finalSkill] ?? 'other';
  if (category === 'other') {
    const baseName = finalSkill.split('(')[0]?.trim() ?? '';
    const baseCanonical = SKILL_ALIASES[baseName.toLowerCase()] ?? baseName;
    category = SKILL_CATEGORY_MAP[baseCanonical] ?? 'other';
  }

  return { skill: finalSkill, correctedFrom, category };
}

export function getSkillAutocomplete(query: string, existingSkills: string[]): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const existingSet = new Set(existingSkills.map((s) => s.toLowerCase()));
  return LOCAL_SKILL_SUGGESTIONS.filter(
    (s) => s.toLowerCase().includes(q) && !existingSet.has(s.toLowerCase())
  ).slice(0, 6);
}

export function getRelatedSkillRecommendations(existingSkills: string[]): string[] {
  const existingSet = new Set(existingSkills.map((s) => s.toLowerCase()));
  const recs = new Set<string>();
  for (const skill of existingSkills) {
    const list = RELATED_SKILLS[skill];
    if (!list) continue;
    for (const candidate of list) {
      if (!existingSet.has(candidate.toLowerCase())) {
        recs.add(candidate);
      }
    }
  }
  return Array.from(recs).slice(0, 6);
}

export interface BulletHint {
  weakOpening: boolean;
  tooLong: boolean;
  missingResult: boolean;
  messages: string[];
}

const WEAK_OPENINGS = [
  /^responsible for\b/i,
  /^worked on\b/i,
  /^helped\b/i,
  /^assisted\b/i,
  /^tasked with\b/i,
  /^handled\b/i,
];

export function lintBullet(text: string): BulletHint {
  const trimmed = text.trim();
  if (!trimmed) {
    return { weakOpening: false, tooLong: false, missingResult: false, messages: [] };
  }
  const messages: string[] = [];
  const weakOpening = WEAK_OPENINGS.some((re) => re.test(trimmed));
  if (weakOpening) {
    messages.push('Starts with a passive phrase — try a strong action verb (Built, Reduced, Designed).');
  }
  const tooLong = trimmed.length > 165;
  if (tooLong) {
    messages.push('Over ~2 lines — consider trimming to keep it scannable.');
  }
  const hasMetricOrResult =
    /\d+%|\d+x|\d+\s*(ms|s|sec|users|requests|req\/s|pages|hours|days|k\b|m\b)|\b(cut|reduced|improved|increased|eliminated|saved|shipped|launched|prevented|accelerated)\b/i.test(
      trimmed
    );
  const missingResult = trimmed.length >= 20 && !hasMetricOrResult;
  if (missingResult) {
    messages.push('No clear outcome yet — add what changed or improved (only if true).');
  }
  return { weakOpening, tooLong, missingResult, messages };
}

export function cleanPastedBullets(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[•\-*◦▪]+|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

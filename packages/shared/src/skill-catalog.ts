export const SKILL_CATEGORY_KEYS = [
  'languages',
  'frameworks',
  'databases',
  'ai',
  'tools',
  'other',
] as const;

export type SkillCategoryKey = (typeof SKILL_CATEGORY_KEYS)[number];

export const SKILL_CATEGORY_LABELS: Record<SkillCategoryKey, string> = {
  languages: 'Languages',
  frameworks: 'Frameworks & Mobile',
  databases: 'Backend & Databases',
  ai: 'AI & Automation',
  tools: 'Cloud & Tools',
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
  HTML5: 'languages',
  CSS: 'languages',
  CSS3: 'languages',
  'HTML5/CSS3': 'languages',
  'HTML/CSS': 'languages',
  Bash: 'languages',
  Shell: 'languages',
  PHP: 'languages',
  Ruby: 'languages',
  Kotlin: 'languages',
  Swift: 'languages',
  Dart: 'languages',
  R: 'languages',
  Scala: 'languages',
  // Frameworks & Mobile
  React: 'frameworks',
  'Next.js': 'frameworks',
  'React Native': 'frameworks',
  Expo: 'frameworks',
  Flutter: 'frameworks',
  'Node.js': 'frameworks',
  Express: 'frameworks',
  NestJS: 'frameworks',
  FastAPI: 'frameworks',
  Django: 'frameworks',
  Flask: 'frameworks',
  'Spring Boot': 'frameworks',
  '.NET': 'frameworks',
  'ASP.NET': 'frameworks',
  Angular: 'frameworks',
  Vue: 'frameworks',
  Svelte: 'frameworks',
  'Tailwind CSS': 'frameworks',
  Bootstrap: 'frameworks',
  'Material UI': 'frameworks',
  Redux: 'frameworks',
  Zustand: 'frameworks',
  'Framer Motion': 'frameworks',
  Vite: 'frameworks',
  WordPress: 'frameworks',
  'Chrome Extensions': 'frameworks',
  Webflow: 'frameworks',
  Framer: 'frameworks',
  // Backend & Databases
  PostgreSQL: 'databases',
  MongoDB: 'databases',
  MySQL: 'databases',
  SQLite: 'databases',
  Redis: 'databases',
  Supabase: 'databases',
  Firebase: 'databases',
  'REST APIs': 'databases',
  'REST API': 'databases',
  GraphQL: 'databases',
  gRPC: 'databases',
  WebSockets: 'databases',
  Prisma: 'databases',
  'Drizzle ORM': 'databases',
  Snowflake: 'databases',
  BigQuery: 'databases',
  DynamoDB: 'databases',
  Elasticsearch: 'databases',
  // AI & Automation
  'Gemini API': 'ai',
  'OpenAI API': 'ai',
  'Anthropic API': 'ai',
  'Claude API': 'ai',
  Ollama: 'ai',
  'Prompt Engineering': 'ai',
  'LLM Evaluation': 'ai',
  LLM: 'ai',
  LLMs: 'ai',
  RAG: 'ai',
  'RAG Pipelines': 'ai',
  LangChain: 'ai',
  LlamaIndex: 'ai',
  'Vector Databases': 'ai',
  Pinecone: 'ai',
  ChromaDB: 'ai',
  pgvector: 'ai',
  Embeddings: 'ai',
  'Machine Learning': 'ai',
  'Deep Learning': 'ai',
  PyTorch: 'ai',
  TensorFlow: 'ai',
  'Scikit-learn': 'ai',
  Pandas: 'ai',
  NumPy: 'ai',
  'Hugging Face': 'ai',
  'Google Antigravity': 'ai',
  Antigravity: 'ai',
  Cursor: 'ai',
  'Claude Code': 'ai',
  'GitHub Copilot': 'ai',
  DDGS: 'ai',
  // Cloud & Tools
  AWS: 'tools',
  GCP: 'tools',
  'Google Cloud': 'tools',
  Azure: 'tools',
  Vercel: 'tools',
  Netlify: 'tools',
  Cloudflare: 'tools',
  Render: 'tools',
  Railway: 'tools',
  Heroku: 'tools',
  Docker: 'tools',
  Kubernetes: 'tools',
  Terraform: 'tools',
  Ansible: 'tools',
  Jenkins: 'tools',
  Git: 'tools',
  GitHub: 'tools',
  GitLab: 'tools',
  'GitHub Actions': 'tools',
  'CI/CD': 'tools',
  Vitest: 'tools',
  Jest: 'tools',
  Playwright: 'tools',
  'Headless Playwright': 'tools',
  Cypress: 'tools',
  Selenium: 'tools',
  Pytest: 'tools',
  Linux: 'tools',
  Nginx: 'tools',
  Prometheus: 'tools',
  Grafana: 'tools',
  Figma: 'tools',
  Postman: 'tools',
  Jira: 'tools',
  Linear: 'tools',
};

const SKILL_CATEGORY_MAP_LOWER: Record<string, SkillCategoryKey> = Object.fromEntries(
  Object.entries(SKILL_CATEGORY_MAP).map(([k, v]) => [k.toLowerCase(), v])
);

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

  let category: SkillCategoryKey =
    SKILL_CATEGORY_MAP[finalSkill] ?? SKILL_CATEGORY_MAP_LOWER[finalSkill.toLowerCase()] ?? 'other';
  if (category === 'other') {
    const baseName = finalSkill.split('(')[0]?.trim() ?? '';
    const baseCanonical = SKILL_ALIASES[baseName.toLowerCase()] ?? baseName;
    category =
      SKILL_CATEGORY_MAP[baseCanonical] ??
      SKILL_CATEGORY_MAP_LOWER[baseCanonical.toLowerCase()] ??
      'other';
  }
  if (category === 'other') {
    if (/\b(?:llm|llms|gpt|gemini|openai|ollama|rag|prompt|antigravity|langchain|llamaindex|embedding|embeddings|copilot)\b/i.test(finalSkill)) {
      category = 'ai';
    } else if (/\b(?:rest\s*api|apis|graphql|grpc|websocket|postgres|postgresql|mysql|sqlite|mongodb|redis|supabase|firebase)\b/i.test(finalSkill)) {
      category = 'databases';
    } else if (/\b(?:docker|kubernetes|aws|gcp|azure|vercel|netlify|cloudflare|ci\/cd|git|github|playwright|jest|vitest|cypress|terraform|linux|nginx)\b/i.test(finalSkill)) {
      category = 'tools';
    } else if (/\b(?:react|next\.?js|vue|angular|svelte|tailwind|expo|flutter|vite)\b/i.test(finalSkill)) {
      category = 'frameworks';
    }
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

export interface TermGroup {
  canonical: string;
  /** every spelling that means the same thing (canonical is added automatically) */
  terms: string[];
  /** terms must not be directly followed by these words (e.g. React vs React Native) */
  notFollowedBy?: string[];
  /** force case-sensitive matching (for ambiguous short words such as "Go") */
  caseSensitive?: boolean;
}

export const TERM_GROUPS: TermGroup[] = [
  { canonical: 'JavaScript', terms: ['JS', 'ecmascript', 'es6'] },
  { canonical: 'TypeScript', terms: ['TS'] },
  { canonical: 'Python', terms: ['python3'] },
  { canonical: 'Java', terms: [] },
  { canonical: 'C++', terms: ['cpp'] },
  { canonical: 'C#', terms: ['csharp'] },
  { canonical: '.NET', terms: ['dotnet', 'asp.net'] },
  { canonical: 'Go', terms: ['golang'], caseSensitive: true },
  { canonical: 'Rust', terms: [] },
  { canonical: 'PHP', terms: [] },
  { canonical: 'SQL', terms: [] },
  { canonical: 'React', terms: ['reactjs', 'react.js'], notFollowedBy: ['native'] },
  { canonical: 'React Native', terms: ['react-native'] },
  { canonical: 'Next.js', terms: ['nextjs', 'next js'] },
  { canonical: 'Node.js', terms: ['nodejs', 'node js'] },
  { canonical: 'Express', terms: ['express.js', 'expressjs'], caseSensitive: true },
  { canonical: 'Vue', terms: ['vue.js', 'vuejs'] },
  { canonical: 'Angular', terms: ['angularjs'] },
  { canonical: 'Tailwind CSS', terms: ['tailwind', 'tailwindcss'] },
  { canonical: 'HTML5', terms: ['html'] },
  { canonical: 'CSS3', terms: ['css'] },
  { canonical: 'PostgreSQL', terms: ['postgres', 'postgre sql'] },
  { canonical: 'MySQL', terms: [] },
  { canonical: 'SQLite', terms: ['sqlite3'] },
  { canonical: 'MongoDB', terms: ['mongo'] },
  { canonical: 'Redis', terms: [] },
  { canonical: 'Supabase', terms: [] },
  { canonical: 'Firebase', terms: [] },
  { canonical: 'REST APIs', terms: ['rest api', 'restful', 'restful api', 'restful apis', 'rest-api', 'rest api design', 'rest api integration'] },
  { canonical: 'GraphQL', terms: [] },
  { canonical: 'Docker', terms: [] },
  { canonical: 'Kubernetes', terms: ['k8s'] },
  { canonical: 'AWS', terms: ['amazon web services'] },
  { canonical: 'Google Cloud', terms: ['gcp', 'google cloud platform'] },
  { canonical: 'Azure', terms: ['microsoft azure'] },
  { canonical: 'Git', terms: [] },
  { canonical: 'GitHub', terms: [] },
  { canonical: 'CI/CD', terms: ['ci cd', 'ci/cd pipelines', 'continuous integration', 'continuous delivery'] },
  { canonical: 'Playwright', terms: ['headless playwright'] },
  { canonical: 'Jest', terms: [] },
  { canonical: 'Vercel', terms: [] },
  { canonical: 'Netlify', terms: [] },
  { canonical: 'Gemini API', terms: ['gemini'] },
  { canonical: 'OpenAI API', terms: ['openai'] },
  { canonical: 'Ollama', terms: [] },
  { canonical: 'LLM', terms: ['llms', 'large language model', 'large language models', 'llm evaluation'] },
  { canonical: 'RAG', terms: ['retrieval augmented generation', 'retrieval-augmented generation'], caseSensitive: true },
  { canonical: 'Prompt Engineering', terms: ['prompt design'] },
  { canonical: 'Machine Learning', terms: ['ML'] },
  { canonical: 'Agile', terms: ['scrum'] },
  { canonical: 'Row-Level Security', terms: ['rls', 'row level security', 'row-level security (rls)'] },
  { canonical: 'Core Web Vitals', terms: ['core web vitals optimization'] },
  { canonical: 'Responsive UI', terms: ['responsive ui engineering', 'responsive web applications', 'responsive design', 'responsive'] },
  { canonical: 'Structured JSON', terms: ['structured json extraction', 'strict json schemas', 'json schemas', 'json schema', 'structured outputs'] },
  { canonical: 'Authentication', terms: ['authentication and authorization flows', 'supabase auth', 'auth'] },
  { canonical: 'Linux', terms: ['ubuntu', 'debian', 'centos'] },
  { canonical: 'Windows', terms: [], caseSensitive: true },
  { canonical: 'Bash', terms: ['shell scripting'] },
  { canonical: 'Terraform', terms: ['infrastructure as code', 'iac'] },
  { canonical: 'Jenkins', terms: [] },
  { canonical: 'GitHub Actions', terms: ['gh actions'] },
  { canonical: 'Nginx', terms: ['reverse proxy'] },
  { canonical: 'Prometheus', terms: [] },
  { canonical: 'Grafana', terms: [] },
  { canonical: 'ELK Stack', terms: ['elk', 'elasticsearch'] },
  { canonical: 'CloudWatch', terms: ['aws cloudwatch'] },
  { canonical: 'Google Antigravity', terms: ['antigravity'] },
  { canonical: 'WordPress', terms: [] },
  { canonical: 'Figma', terms: [] },
];

export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

const LOOKUP = new Map<string, TermGroup>();
for (const g of TERM_GROUPS) {
  LOOKUP.set(normalizeName(g.canonical), g);
  for (const t of g.terms) {
    // do not let a short alias steal a canonical name that already exists
    if (!LOOKUP.has(normalizeName(t))) LOOKUP.set(normalizeName(t), g);
  }
}

export function findGroup(name: string): TermGroup | undefined {
  return LOOKUP.get(normalizeName(name));
}

/** Stable key used to merge duplicate requirements ("LLM", "LLMs", "large language models"). */
export function canonicalKey(name: string): string {
  const g = findGroup(name);
  return normalizeName(g ? g.canonical : name);
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whole-term pattern. Not preceded by letters, digits, + or #.
 * Not followed by letters, digits, + or # (so Java never matches JavaScript,
 * SQL never matches PostgreSQL, C never matches C++), nor by ".letter" (so Node
 * does not match inside Node.js unless that is the term itself).
 */
export function buildTermRegex(term: string, group?: TermGroup): RegExp {
  const trimmed = term.trim();
  let body = escapeRegExp(trimmed).replace(/ +/g, '[\\s-]+');
  // allow a plural for plain words longer than 3 letters (microservice / microservices)
  if (trimmed.length > 3 && /[A-Za-z]$/.test(trimmed)) body += '(?:e?s)?';
  const notFollowed = (group?.notFollowedBy ?? []).map((w) => escapeRegExp(w)).join('|');
  const extra = notFollowed ? `(?!\\s+(?:${notFollowed})\\b)` : '';
  const src = `(?<![A-Za-z0-9+#])(?<![A-Za-z0-9]\\.)${body}(?![A-Za-z0-9+#]|\\.[A-Za-z0-9])${extra}`;
  const caseSensitive = group?.caseSensitive === true || trimmed.length <= 2;
  return new RegExp(src, caseSensitive ? '' : 'i');
}

/** Every spelling we should search for a requirement, with the group's rules. */
export function termsFor(name: string, aliases: string[] = []): { regexes: RegExp[]; group?: TermGroup } {
  const group = findGroup(name);
  const raw = new Set<string>([name, ...aliases]);
  if (group) {
    raw.add(group.canonical);
    for (const t of group.terms) raw.add(t);
  }
  const regexes = [...raw].filter((t) => t.trim().length > 0).map((t) => buildTermRegex(t, group));
  return { regexes, group };
}

/** Dictionary canonical names found in a text (used by the fact guard). */
export function dictionaryTermsIn(text: string): string[] {
  const found: string[] = [];
  for (const g of TERM_GROUPS) {
    const all = [g.canonical, ...g.terms];
    if (all.some((t) => buildTermRegex(t, g).test(text))) found.push(g.canonical);
  }
  return found;
}


/**
 * Generic requirement labels that a job description uses for a whole group of tools.
 * "Databases" is shown by PostgreSQL, MySQL, Supabase and so on.
 */
export const CATEGORIES: { names: string[]; members: string[] }[] = [
  { names: ['database', 'databases', 'sql databases', 'relational databases', 'nosql databases'], members: ['PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'SQL', 'Firebase', 'Supabase'] },
  { names: ['cloud', 'cloud platforms', 'cloud platform', 'cloud services', 'cloud computing'], members: ['AWS', 'Google Cloud', 'Azure'] },
  { names: ['version control', 'source control'], members: ['Git', 'GitHub'] },
  { names: ['testing', 'automated testing', 'test automation'], members: ['Playwright', 'Jest'] },
  { names: ['frontend frameworks', 'front-end frameworks', 'javascript frameworks'], members: ['React', 'Next.js', 'Vue', 'Angular'] },
];

export function categoryMembers(name: string): string[] | undefined {
  const key = normalizeName(name);
  return CATEGORIES.find((c) => c.names.includes(key))?.members;
}

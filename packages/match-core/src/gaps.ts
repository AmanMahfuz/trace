import { canonicalKey, dictionaryTermsIn, termsFor } from './aliases.ts';
import { indexResume } from './core.ts';
import type { Requirement, ResumeLike } from './types.ts';

// ---------- areas and families (deterministic knowledge, no AI) ----------

export type Area = 'frontend' | 'backend' | 'data' | 'devops' | 'testing' | 'ai' | 'other';

const AREA_OF: Record<string, Area> = {};
const put = (area: Area, names: string[]) => names.forEach((n) => (AREA_OF[canonicalKey(n)] = area));
put('frontend', ['React', 'Next.js', 'Vue', 'Angular', 'Tailwind CSS', 'HTML5', 'CSS3', 'React Native', 'Figma']);
put('backend', ['Node.js', 'Express', 'Python', 'Java', 'Go', 'C#', '.NET', 'PHP', 'Rust', 'C++', 'REST APIs', 'GraphQL', 'JavaScript', 'TypeScript']);
put('data', ['PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'SQL', 'Supabase', 'Firebase', 'Row-Level Security']);
put('devops', ['Docker', 'Kubernetes', 'AWS', 'Google Cloud', 'Azure', 'CI/CD', 'Vercel', 'Netlify', 'Git', 'GitHub', 'Linux', 'Bash', 'Terraform', 'Jenkins', 'GitHub Actions', 'Nginx', 'Prometheus', 'Grafana', 'ELK Stack', 'CloudWatch', 'Windows']);
put('testing', ['Playwright', 'Jest']);
put('ai', ['LLM', 'RAG', 'Prompt Engineering', 'Gemini API', 'OpenAI API', 'Ollama', 'Machine Learning']);

const RELATED: Record<Area, Area[]> = {
  frontend: ['backend', 'testing'],
  backend: ['data', 'devops', 'ai', 'testing', 'frontend'],
  data: ['backend', 'devops'],
  devops: ['backend', 'data'],
  testing: ['frontend', 'backend'],
  ai: ['backend', 'data'],
  other: [],
};

const FAMILY_OF: Record<string, string> = {};
const fam = (family: string, names: string[]) => names.forEach((n) => (FAMILY_OF[canonicalKey(n)] = family));
fam('Cloud and containers', ['Docker', 'Kubernetes', 'AWS', 'Google Cloud', 'Azure']);
fam('CI/CD and automation', ['CI/CD', 'Jenkins', 'GitHub Actions', 'Terraform']);
fam('Monitoring and web servers', ['Prometheus', 'Grafana', 'ELK Stack', 'CloudWatch', 'Nginx']);
fam('Linux, Windows and command line', ['Linux', 'Windows', 'Bash']);
fam('Databases', ['PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'SQL', 'Firebase']);
fam('Other languages', ['Python', 'Java', 'Go', 'C#', 'C++', 'PHP', 'Rust', '.NET']);
fam('AI and LLM', ['LLM', 'RAG', 'Prompt Engineering', 'Gemini API', 'OpenAI API', 'Ollama', 'Machine Learning']);
fam('Testing', ['Playwright', 'Jest']);
fam('Frontend', ['React', 'Next.js', 'Vue', 'Angular', 'Tailwind CSS', 'HTML5', 'CSS3', 'React Native']);

export function areaOf(skill: string): Area {
  return AREA_OF[canonicalKey(skill)] ?? 'other';
}

export interface GapGroup {
  family: string;
  requirements: Requirement[];
}

/**
 * Turn many gaps into a few questions. "Docker, Kubernetes, AWS" becomes one
 * question ("Cloud and DevOps"); a skill with no family stays on its own.
 * Must-haves come first and groups are ordered by total weight.
 */
const FAMILY_PATTERNS: { family: string; test: RegExp }[] = [
  { family: 'CI/CD and automation', test: /ci\/cd|jenkins|github actions|pipeline|terraform|infrastructure as code|ansible/i },
  { family: 'Monitoring and web servers', test: /cloudwatch|prometheus|grafana|\belk\b|nginx|reverse proxy|monitoring|logging/i },
  { family: 'Cloud and containers', test: /\baws\b|\bec2\b|docker|container|kubernetes|\bazure\b|\bgcp\b|cloud/i },
  { family: 'Deployment and configuration', test: /environment configuration|configuration|infrastructure/i },
  { family: 'Linux, Windows and command line', test: /\blinux\b|\bwindows\b|\bunix\b|command[- ]line|\bbash\b|\bshell\b|\bterminal\b|operating systems?/i },
  { family: 'Networking and security tools', test: /network|\btcp\b|\bdns\b|\bhttps?\b|wireshark|nmap|burp|splunk|wazuh|\bsiem\b|metasploit|firewall/i },
  { family: 'Security knowledge and certificates', test: /cyber|security|owasp|penetration|vulnerab|threat|incident|compliance|certif|comptia/i },
];

export function groupGaps(gaps: Requirement[]): GapGroup[] {
  const groups = new Map<string, GapGroup>();
  for (const g of gaps) {
    const family =
      FAMILY_OF[canonicalKey(g.name)] ?? FAMILY_PATTERNS.find((p) => p.test.test(g.name))?.family ?? g.name;
    const entry = groups.get(family) ?? { family, requirements: [] };
    entry.requirements.push(g);
    groups.set(family, entry);
  }
  const weight = (r: Requirement) => r.weight ?? (r.level === 'must' ? 2 : 1);
  const total = (g: GapGroup) => g.requirements.reduce((n, r) => n + weight(r), 0);
  const list = [...groups.values()];
  for (const g of list) g.requirements.sort((a, b) => weight(b) - weight(a));
  return list.sort((a, b) => total(b) - total(a));
}

// ---------- where could this skill plausibly have been used? ----------

export interface Placement {
  itemId: string;
  kind: 'experience' | 'project';
  name: string;
  score: number;
  /** why this item is a plausible place, in words the user can check */
  reason: string;
}

/**
 * Rank the user's own jobs and projects by how plausible it is that they used a skill there.
 * This only decides the ORDER of the choices in a dropdown. It never claims the user used the
 * skill: the user must still confirm. Uses the skills already shown in each item.
 */
export function suggestPlacements(resume: ResumeLike, skill: string, limit = 3): Placement[] {
  const area = areaOf(skill);
  if (area === 'other') return [];
  const related = new Set(RELATED[area]);
  const core = indexResume(resume);
  const out: Placement[] = [];

  const consider = (itemId: string, kind: Placement['kind'], name: string, text: string) => {
    let score = 0;
    const same: string[] = [];
    for (const term of dictionaryTermsIn(text)) {
      if (canonicalKey(term) === canonicalKey(skill)) continue;
      const a = areaOf(term);
      if (a === area) {
        score += 2;
        same.push(term);
      } else if (related.has(a)) {
        score += 1;
        same.push(term);
      }
    }
    if (score > 0) {
      out.push({
        itemId, kind, name, score,
        reason: `Uses ${same.slice(0, 3).join(', ')}, which often goes with ${skill}.`,
      });
    }
  };

  for (const item of core.experience) {
    const e = resume.experience[item.ref]!;
    consider(item.id, 'experience', e.company || e.role || 'Experience', [e.role ?? '', e.company ?? '', ...e.bullets].join(' \n '));
  }
  for (const item of core.projects) {
    const p = resume.projects[item.ref]!;
    consider(item.id, 'project', p.name || 'Project', [p.name ?? '', p.description ?? '', ...(p.tech ?? []), ...p.bullets].join(' \n '));
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---------- plain bullet options from one tap ----------

export type UseKind = 'built' | 'deployed' | 'tested' | 'integrated' | 'configured';

export const USE_KINDS: { kind: UseKind; label: string }[] = [
  { kind: 'built', label: 'Built with it' },
  { kind: 'deployed', label: 'Deployed with it' },
  { kind: 'tested', label: 'Tested with it' },
  { kind: 'integrated', label: 'Integrated it' },
  { kind: 'configured', label: 'Set it up' },
];

/**
 * Simple, truthful starting bullets from what the user tapped. No numbers, no outcomes.
 * An AI may polish these, but every polished version must pass checkSuggestionFacts
 * with allowedTerms = [skill] and the user's own words as extraFacts.
 * "detail" is an optional short phrase the user typed ("run the API in containers").
 */
export function gapBulletOptions(input: {
  skill: string;
  itemName: string;
  itemKind: Placement['kind'];
  use: UseKind;
  detail?: string;
}): string[] {
  const { skill, itemName, itemKind, use } = input;
  const detail = input.detail?.trim().replace(/[.\s]+$/, '');
  const cleanName = itemName.trim();
  const projectPhrase = /\bproject\b$/i.test(cleanName) ? cleanName : `${cleanName} project`;
  const where = itemKind === 'project' ? `the ${projectPhrase}` : `applications at ${cleanName}`;
  const options: string[] = [];
  if (detail) options.push(`Used ${skill} to ${detail.replace(/^to /i, '')}.`);
  switch (use) {
    case 'built':
      options.push(
        itemKind === 'project'
          ? `Built ${where} using ${skill}.`
          : `Built features using ${skill} at ${cleanName}.`
      );
      break;
    case 'deployed':
      options.push(`Deployed ${where} using ${skill}.`);
      break;
    case 'tested':
      options.push(`Wrote automated tests for ${where} using ${skill}.`);
      break;
    case 'integrated':
      options.push(`Integrated ${skill} into ${where}.`);
      break;
    case 'configured':
      options.push(`Configured ${skill} for ${where}.`);
      break;
  }
  return [...new Set(options)];
}

// ---------- one paragraph instead of seven forms ----------

export interface BrainDumpClaim {
  skill: string;
  /** exact words from the user's own paragraph that mention this skill */
  quote: string;
  itemId?: string;
}

export interface BrainDumpCheck {
  valid: BrainDumpClaim[];
  rejected: { claim: BrainDumpClaim; reason: 'not_a_gap' | 'quote_not_in_text' | 'quote_does_not_mention_skill' }[];
}

const squash = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The user writes ONE paragraph about where they used the missing skills. An AI maps it to
 * claims. Code accepts a claim only if (1) the skill really is one of the gaps, (2) the quote
 * is word for word in the paragraph, and (3) the quote itself mentions the skill. Accepted
 * claims still go to the user as one-tap confirmations, never straight into the resume.
 */
export function validateBrainDump(
  userText: string,
  claims: BrainDumpClaim[],
  gaps: Requirement[],
): BrainDumpCheck {
  const gapKeys = new Set(gaps.map((g) => canonicalKey(g.name)));
  const text = squash(userText);
  const valid: BrainDumpClaim[] = [];
  const rejected: BrainDumpCheck['rejected'] = [];

  for (const claim of claims) {
    if (!gapKeys.has(canonicalKey(claim.skill))) {
      rejected.push({ claim, reason: 'not_a_gap' });
      continue;
    }
    const q = squash(claim.quote);
    if (!q || !text.includes(q)) {
      rejected.push({ claim, reason: 'quote_not_in_text' });
      continue;
    }
    const gap = gaps.find((g) => canonicalKey(g.name) === canonicalKey(claim.skill))!;
    const { regexes } = termsFor(gap.name, gap.aliases);
    if (!regexes.some((r) => r.test(claim.quote))) {
      rejected.push({ claim, reason: 'quote_does_not_mention_skill' });
      continue;
    }
    valid.push(claim);
  }
  return { valid, rejected };
}

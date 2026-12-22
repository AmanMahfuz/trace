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
  { family: 'AI and LLM', test: /\brag\b|vector\s+databases?|embeddings?|\bllm\b|prompt\s+engineering|langchain|ai\s+agents?|generative\s+ai/i },
  { family: 'CI/CD and automation', test: /ci\/cd|jenkins|github actions|\bpipelines?\b|terraform|infrastructure as code|ansible/i },
  { family: 'Monitoring and web servers', test: /cloudwatch|prometheus|grafana|\belk\b|nginx|reverse proxy|monitoring|logging/i },
  { family: 'Cloud and containers', test: /\baws\b|\bec2\b|docker|container|kubernetes|\bazure\b|\bgcp\b|cloud/i },
  { family: 'Deployment and configuration', test: /environment configuration|configuration|infrastructure/i },
  { family: 'Linux, Windows and command line', test: /\blinux\b|\bwindows\b|\bunix\b|command[- ]line|\bbash\b|\bshell\b|\bterminal\b|operating systems?/i },
  { family: 'Networking and security tools', test: /network|\btcp\b|\bdns\b|\bhttps?\b|wireshark|nmap|burp|splunk|wazuh|\bsiem\b|metasploit|firewall/i },
  { family: 'Security knowledge and certificates', test: /cyber|security|owasp|penetration|vulnerab|threat|incident|compliance|certif|comptia/i },
];

const HARD_TECH_TOKEN_RE =
  /\b(?:api|apis|http|https|grpc|websocket|websockets|tcp|udp|ip|ipc|dns|network|networking|linux|unix|windows|server|servers|database|databases|sql|nosql|postgres|postgresql|mysql|sqlite|mongodb|redis|supabase|firebase|cloud|aws|gcp|azure|docker|kubernetes|k8s|terraform|ansible|jenkins|ci\/cd|git|github|python|javascript|typescript|java|rust|golang|react|nextjs|next\.js|node|nodejs|playwright|jest|vitest|pytest|cypress|figma|wcag|a11y|llm|rag|embeddings|vector|machine\s+learning|microservice|microservices)\b/i;

const SOFT_SKILL_PATTERNS: RegExp[] = [
  /^(?:(?:strong|clear|effective|excellent|good|written|verbal|oral|spoken|written\s+and\s+verbal|stakeholder|client|interpersonal|team|cross[- ]functional)\s+)*communication(?:\s+skills?)?$/i,
  /^(?:(?:cross[- ]functional|agile|team|agile\s+team|effective|strong|interdisciplinary)\s+)*(?:collaboration|teamwork)(?:\s+(?:skills?|and\s+problem[- ]solving(?:\s+skills?)?))?$/i,
  /^collaborat(?:e|ing|ion)\s+with\b/i,
  /^(?:data\s+storytelling|storytelling\s+with\s+data)$/i,
  /^(?:(?:strong|analytical|creative)\s+)*problem[- ]solving(?:\s+(?:skills?|abilities))?$/i,
  /^(?:strong\s+)?troubleshooting\s+and\s+problem[- ]solving(?:\s+(?:skills?|abilities))?$/i,
  /^(?:critical|analytical)\s+thinking(?:\s+skills?)?$/i,
  /^(?:time\s+management|prioritization|organizational\s+skills?)$/i,
  /^(?:leadership|mentorship|empathy|adaptability|flexibility|curiosity|proactive(?:ness)?|self[- ](?:motivated|starter)|fast\s+learner|willingness\s+to\s+learn|eager(?:ness)?\s+to\s+learn)(?:\s+skills?)?$/i,
  /^(?:strong\s+)?attention\s+to\s+detail$|^detail[- ]oriented$/i,
  /^(?:ability\s+to\s+)?work\s+independently(?:\s+and\s+.*)?$/i,
  /^(?:interpersonal|presentation)\s+skills?$/i,
  /^(?:present\s+design\s+decisions|synthesize\s+feedback)$/i,
  /^(?:(?:strong|clear|effective|excellent|good)\s+)?(?:written|verbal|oral|spoken|interpersonal|cross[- ]functional)$/i,
];

/**
 * Returns true when a JD requirement is a non-technical soft/interpersonal phrase
 * (e.g. "communication", "cross-functional collaboration") that should never become a gap form.
 */
export function isSoftSkillRequirement(name: string): boolean {
  const clean = name.trim();
  if (!clean) return false;
  if (HARD_TECH_TOKEN_RE.test(clean)) return false;
  return SOFT_SKILL_PATTERNS.some((re) => re.test(clean));
}

export function groupGaps(gaps: Requirement[]): GapGroup[] {
  const groups = new Map<string, GapGroup>();
  for (const g of gaps) {
    if (isSoftSkillRequirement(g.name)) continue;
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
/** "Smart Floor Inventory — Commercial Operations Web App" becomes "Smart Floor Inventory". */
export function shortName(name: string): string {
  return name.split(/\s+[—–]\s+|\s+-\s+/)[0]!.trim();
}

export function gapBulletOptions(input: {
  skill: string;
  itemName: string;
  itemKind: Placement['kind'];
  use: UseKind;
  detail?: string;
}): string[] {
  const { skill, itemKind, use } = input;
  const detail = input.detail?.trim().replace(/[.\s]+$/, '');
  const cleanName = shortName(input.itemName);
  const projectPhrase = /\bproject\b$/i.test(cleanName) ? cleanName : `${cleanName} project`;
  const where = itemKind === 'project' ? `the ${projectPhrase}` : `applications at ${cleanName}`;
  const options: string[] = [];
  if (detail) {
    const cleaned = detail.replace(/^to\s+/i, '').trim();
    const startsPastTense =
      /^(?:[a-z]+ed|built|made|wrote|ran|led|set|put|cut|sent|shipped|owned|drew|gave|found|held|kept|read|told|won|drove|chose|spoke|taught)\b/i.test(
        cleaned
      );
    const hasSkill = termsFor(skill).regexes.some((r) => r.test(cleaned));
    if (startsPastTense) {
      const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      options.push(hasSkill ? `${capitalized}.` : `${capitalized} (using ${skill}).`);
    } else {
      options.push(`Used ${skill} to ${cleaned}.`);
    }
  }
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

/**
 * A bullet written for a gap must actually mention the skill it claims. Use this on every
 * generated or AI-polished gap bullet before it can be accepted.
 */
export function bulletMentionsSkill(text: string, skill: string): boolean {
  return termsFor(skill).regexes.some((r) => r.test(text));
}

// ---------- fewer questions: one-tap confirmations ----------

export interface Confirmation {
  requirementId: string;
  skill: string;
  itemId: string;
  itemKind: Placement['kind'];
  itemName: string;
  /** the question, already filled in with the best guess */
  question: string;
  /** the line that is added if the user taps Yes (it mentions the skill) */
  proposedBullet: string;
  /** shown under the question so the user can see why we are asking */
  reason: string;
}

const DEFAULT_USE: Record<Area, UseKind> = {
  frontend: 'built', backend: 'built', data: 'built', devops: 'configured', testing: 'tested', ai: 'integrated', other: 'built',
};

function bulletFor(skill: string, itemName: string, itemKind: Placement['kind']): string {
  if (/^(git|github)$/i.test(skill)) {
    const where = itemKind === 'project' ? `the ${itemName} project` : `applications at ${itemName}`;
    return `Managed source control for ${where} using ${skill}.`;
  }
  return gapBulletOptions({ skill, itemName, itemKind, use: DEFAULT_USE[areaOf(skill)] })[0]!;
}

/**
 * Skills the job asks for that already appear in the resume, but only in the skills list.
 * For each, the best guess for where it was used is filled in, so confirming is ONE tap
 * ("Did you use Git in Smart Floor Inventory? Yes / Other project / No").
 * Needs at most one tap per skill and no typing. Nothing is added until the user taps Yes.
 */
export function oneTapConfirmations(
  resume: ResumeLike,
  requirements: Requirement[],
  gradeOf: (requirementId: string) => 'proven' | 'mentioned' | 'listed' | 'missing',
  confirmedSkills: string[] = [],
): Confirmation[] {
  const done = new Set(confirmedSkills.map((s) => canonicalKey(s)));
  const out: Confirmation[] = [];
  for (const req of requirements) {
    if (gradeOf(req.id) !== 'listed') continue;
    if (!findGroupSafe(req.name) || done.has(canonicalKey(req.name))) continue;
    const found = suggestPlacements(resume, req.name, 1)[0];
    if (!found) continue;
    const place = { ...found, name: shortName(found.name) };
    out.push({
      requirementId: req.id,
      skill: req.name,
      itemId: place.itemId,
      itemKind: place.kind,
      itemName: place.name,
      question: `Did you use ${req.name} in ${place.name}?`,
      proposedBullet: bulletFor(req.name, place.name, place.kind),
      reason: `${req.name} is in your skills list but no job or project shows it. ${place.reason}`,
    });
  }
  return out;
}

function findGroupSafe(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(AREA_OF, canonicalKey(name));
}

// ---------- real gaps: a plan to earn the skill, never a made-up experience ----------

export interface LearnItem {
  family: string;
  skills: string[];
  /** a small project the user can really build, using one of their own projects as the base */
  project: string;
  steps: string[];
  hours: number;
}

const PLANS: Record<string, (p: string) => Omit<LearnItem, 'family' | 'skills'>> = {
  'Cloud and containers': (p) => ({ project: `Containerise ${p} with Docker and deploy it to AWS`, steps: ['Write a Dockerfile and run the app in a container', 'Push the image to a registry', 'Run it on an AWS EC2 instance (or ECS)', 'Write a short README saying what you did'], hours: 12 }),
  'CI/CD and automation': (p) => ({ project: `Add a GitHub Actions pipeline to ${p}`, steps: ['Create a workflow that installs, tests and builds on every push', 'Add an automatic deploy step', 'Show the passing badge in the README'], hours: 6 }),
  'Linux, Windows and command line': (p) => ({ project: `Run ${p} on a Linux server`, steps: ['Create a small Linux server (VPS or VM)', 'Install the app with shell commands and run it as a service', 'Write a Bash script that backs up and restarts it'], hours: 8 }),
  'Monitoring and web servers': (p) => ({ project: `Put Nginx in front of ${p} and add monitoring`, steps: ['Set up Nginx as a reverse proxy', 'Add Prometheus and a Grafana dashboard', 'Write down how you would investigate an outage'], hours: 8 }),
  'Networking and security tools': (p) => ({ project: `Inspect and test the traffic of ${p} (your own app only)`, steps: ['Capture HTTP and DNS traffic in Wireshark and explain what you see', 'Scan your own local setup with Nmap', 'Test your own login and forms with Burp Suite', 'Write a one-page findings report'], hours: 10 }),
  'Security knowledge and certificates': (p) => ({ project: `Check ${p} against the OWASP Top 10 and start a security certificate`, steps: ['Go through each OWASP Top 10 item against your own app', 'Fix what you find and note it', 'Start CompTIA Security+ or the Google Cybersecurity Certificate'], hours: 20 }),
  'Deployment and configuration': (p) => ({ project: `Document the environments and deployment of ${p}`, steps: ['List the environment variables and where each is set', 'Describe how a change goes from commit to production'], hours: 3 }),
};

/**
 * For the gaps the user really does not have: a small, doable project per group, built on one
 * of their own projects. Once they build it, they confirm and it can be added to the resume.
 * Until then it appears only as a "learn next" list, never as experience.
 */
export function learningPlan(resume: ResumeLike, gaps: Requirement[]): LearnItem[] {
  const base = (resume.projects[0]?.name ?? 'your best project').split(/\s+[—–-]\s+/)[0]!.trim();
  return groupGaps(gaps).map((g) => {
    const make = PLANS[g.family];
    const plan = make
      ? make(base)
      : { project: `Build a small project with ${g.requirements.map((r) => r.name).join(', ')}`, steps: ['Pick a small idea', 'Build it and publish the code', 'Write a short README'], hours: 8 };
    return { family: g.family, skills: g.requirements.map((r) => r.name), ...plan };
  });
}

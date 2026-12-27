import { dictionaryTermsIn } from './aliases.ts';
import { indexResume } from './core.ts';
import { matchRequirement } from './match.ts';
import type { ResumeLike } from './types.ts';

export type TruthSeverity = 'critical' | 'warning' | 'info';

export type TruthCode =
  | 'date_order'
  | 'date_future'
  | 'date_overlap'
  | 'superlative'
  | 'ownership_vs_title'
  | 'metric_to_defend'
  | 'padded_skills'
  | 'listed_only_skills'
  | 'unsupported_keyword'
  | 'title_claim'
  | 'title_stuffing'
  | 'excessive_bullets';

export interface TruthFlag {
  code: TruthCode;
  severity: TruthSeverity;
  /** where the problem is, in words ("Experience: Aura Web Labs") */
  where: string;
  /** exact resume text the flag is about, when there is one */
  quote?: string;
  message: string;
  /** a question an interviewer could ask, or a question to ask the user */
  question?: string;
  itemId?: string;
  bulletId?: string;
}

export interface TruthOptions {
  /** "today" so results are reproducible in tests */
  now?: Date;
  /** more skills than this looks padded (default 25) */
  maxSkills?: number;
  /** more bullets than this under one role dilutes impact (default 7) */
  maxBulletsPerRole?: number;
}

// ---------- dates ----------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export interface MonthRange {
  start: number;
  end: number;
}

const monthIndex = (year: number, month: number) => year * 12 + month;

/** Parse "Feb 2025 – Present", "May 2024 - Aug 2024", "2026". Returns null when it cannot. */
export function parseRange(text: string | undefined, now: Date): MonthRange | null {
  if (!text) return null;
  const re = /(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*)?(\d{4})/gi;
  const tokens: { y: number; m: number | null }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    tokens.push({ y: Number(m[2]), m: m[1] ? MONTHS.indexOf(m[1].toLowerCase()) : null });
  }
  const present = /present|current|ongoing|\bnow\b/i.test(text);
  const nowIdx = monthIndex(now.getUTCFullYear(), now.getUTCMonth());
  const first = tokens[0];
  if (!first) return null;
  const startIdx = monthIndex(first.y, first.m ?? 0);
  if (tokens.length >= 2) {
    const second = tokens[1]!;
    return { start: startIdx, end: monthIndex(second.y, second.m ?? 11) };
  }
  if (present) return { start: startIdx, end: Math.max(nowIdx, startIdx) };
  return { start: startIdx, end: first.m === null ? monthIndex(first.y, 11) : startIdx };
}

// ---------- word lists ----------

const SUPERLATIVES = [
  'expert', 'world-class', 'best-in-class', 'guru', 'ninja', 'rockstar', 'flawless',
  'perfect', 'unmatched', 'industry-leading', 'top-tier', 'unparalleled', 'genius',
];
const OWNERSHIP = ['led', 'architected', 'spearheaded', 'managed', 'directed', 'headed', 'owned', 'founded'];
const JUNIOR_TITLE = /\b(intern|internship|trainee|fellow|apprentice|junior|volunteer)\b/i;
const FLEXIBLE_ROLE = /(freelance|part[- ]?time|contract|intern|fellow|self[- ]?employed|consult)/i;

function words(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z][a-z-]*/g) ?? []);
}

function metricsIn(text: string): string[] {
  const out: string[] = [];
  const re = /\d[\d,.]*\s?(?:%|x\b|\+|k\b|m\b|ms\b|users\b|clients\b|projects\b|apps\b|applications\b|students\b|teams\b|people\b)|\bby (?:about |around |nearly )?\d[\d,.]*%?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.push(m[0].trim());
  // amounts written as words: "by about a third", "halved", "doubled", "3-fold"
  const wordy = /\b(?:by |roughly |about |nearly )*(?:a|one|two) (?:third|thirds|quarter|half)\b|\b(?:doubled|tripled|halved|twice as)\b|\b\d+-fold\b|\btenfold\b/gi;
  while ((m = wordy.exec(text)) !== null) out.push(m[0].trim());
  return out;
}

/** Dictionary terms that an item already shows in its own name, tech list or bullets. */
export function termsProvenInItem(resume: ResumeLike, itemId: string): string[] {
  const core = indexResume(resume);
  const exp = core.experience.find((i) => i.id === itemId);
  if (exp) {
    const e = resume.experience[exp.ref]!;
    return dictionaryTermsIn([e.role ?? '', e.company ?? '', ...e.bullets].join(' \n '));
  }
  const proj = core.projects.find((i) => i.id === itemId);
  if (proj) {
    const p = resume.projects[proj.ref]!;
    return dictionaryTermsIn([p.name ?? '', p.description ?? '', ...(p.tech ?? []), ...p.bullets].join(' \n '));
  }
  return [];
}

// ---------- resume level checks ----------

/**
 * Looks for things that could mislead a reader or hurt in an interview.
 * Everything here is deterministic. It never rewrites anything: the user decides.
 * Severity: critical = likely wrong or contradictory, warning = likely to be challenged,
 * info = be ready to explain.
 */
export function checkResumeTruth(resume: ResumeLike, options: TruthOptions = {}): TruthFlag[] {
  const now = options.now ?? new Date();
  const maxSkills = options.maxSkills ?? 25;
  const maxBulletsPerRole = options.maxBulletsPerRole ?? 7;
  const flags: TruthFlag[] = [];
  const core = indexResume(resume);
  const nowIdx = monthIndex(now.getUTCFullYear(), now.getUTCMonth());

  // dates, overlaps, and bullet volume between roles
  const ranges: { label: string; range: MonthRange; flexible: boolean }[] = [];
  for (const item of core.experience) {
    const e = resume.experience[item.ref]!;
    const label = `Experience: ${[e.role, e.company].filter(Boolean).join(', ') || 'role'}`;
    if (item.bullets.length > maxBulletsPerRole) {
      flags.push({
        code: 'excessive_bullets',
        severity: 'warning',
        where: label,
        itemId: item.id,
        message: `This role has ${item.bullets.length} bullets. More than ${maxBulletsPerRole} bullets under one role can dilute your strongest impact.`,
        question: 'Which 4–6 bullets matter most for this job?',
      });
    }
    const range = parseRange(e.dates, now);
    if (!range) continue;
    if (range.end < range.start) {
      flags.push({
        code: 'date_order', severity: 'critical', where: label, quote: e.dates, itemId: item.id,
        message: 'The end date is before the start date.',
        question: 'What are the correct start and end dates?',
      });
    }
    if (range.start > nowIdx) {
      flags.push({
        code: 'date_future', severity: 'warning', where: label, quote: e.dates, itemId: item.id,
        message: 'This role starts in the future.',
        question: 'Is this role confirmed, or should it be removed or marked as upcoming?',
      });
    }
    ranges.push({ label, range, flexible: FLEXIBLE_ROLE.test(`${e.role ?? ''} ${e.company ?? ''}`) });
  }
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      const a = ranges[i]!;
      const b = ranges[j]!;
      const overlap = Math.min(a.range.end, b.range.end) - Math.max(a.range.start, b.range.start);
      if (overlap >= 2) {
        const soft = a.flexible || b.flexible;
        flags.push({
          code: 'date_overlap', severity: soft ? 'info' : 'warning',
          where: `${a.label} and ${b.label}`,
          message: soft
            ? 'These roles overlap. That is normal for freelance, part-time or internships, but say so if asked.'
            : 'These two roles overlap by more than a month.',
          question: 'Were both roles active at the same time? Add "part-time" or "freelance" if so.',
        });
      }
    }
  }

  // bullet level claims
  const scanBullets = (where: string, itemId: string, title: string, bullets: { id: string; text: string }[]) => {
    const junior = JUNIOR_TITLE.test(title);
    for (const b of bullets) {
      const w = words(b.text);
      for (const s of SUPERLATIVES) {
        if (w.has(s)) {
          flags.push({
            code: 'superlative', severity: 'warning', where, quote: b.text, itemId, bulletId: b.id,
            message: `"${s}" is a claim a reader cannot check.`,
            question: 'What specific result or skill shows this? Replace the label with the fact.',
          });
        }
      }
      if (junior) {
        for (const o of OWNERSHIP) {
          if (w.has(o)) {
            flags.push({
              code: 'ownership_vs_title', severity: 'warning', where, quote: b.text, itemId, bulletId: b.id,
              message: `"${o}" sounds bigger than an intern, trainee or fellow role.`,
              question: 'What exactly did you lead or own? Say that, or soften the verb.',
            });
          }
        }
      }
      const metrics = metricsIn(b.text);
      if (metrics.length > 0) {
        flags.push({
          code: 'metric_to_defend', severity: 'info', where, quote: b.text, itemId, bulletId: b.id,
          message: `Contains a number (${metrics.join(', ')}) an interviewer may ask about.`,
          question: `How did you measure "${metrics[0]}"? Be ready to explain the before and after.`,
        });
      }
    }
  };

  for (const item of core.experience) {
    const e = resume.experience[item.ref]!;
    scanBullets(`Experience: ${[e.role, e.company].filter(Boolean).join(', ') || 'role'}`, item.id, e.role ?? '', item.bullets);
  }
  for (const item of core.projects) {
    const p = resume.projects[item.ref]!;
    scanBullets(`Project: ${p.name ?? 'project'}`, item.id, '', item.bullets);
  }

  // summary: numbers to defend and superlatives
  if (resume.summary) {
    const sm = metricsIn(resume.summary);
    if (sm.length > 0) {
      flags.push({
        code: 'metric_to_defend', severity: 'info', where: 'Summary', quote: resume.summary,
        message: `The summary contains a claim (${sm.join(', ')}) an interviewer may ask about.`,
        question: `How did you measure "${sm[0]}"? Be ready to explain it, or move it to the bullet that supports it.`,
      });
    }
  }
  if (resume.summary) {
    const w = words(resume.summary);
    for (const s of SUPERLATIVES) {
      if (w.has(s)) {
        flags.push({
          code: 'superlative', severity: 'warning', where: 'Summary', quote: resume.summary,
          message: `"${s}" is a claim a reader cannot check.`,
          question: 'Replace the label with a specific skill or result.',
        });
      }
    }
  }

  // skills: padded list and skills never shown in work
  if (resume.skills.length > maxSkills) {
    flags.push({
      code: 'padded_skills', severity: 'warning', where: 'Skills',
      message: `${resume.skills.length} skills listed. Long lists look padded and invite questions on each one.`,
      question: 'Keep the skills you could answer questions on today.',
    });
  }
  const listedOnly: string[] = [];
  for (const skill of resume.skills) {
    const name = skill.split('(')[0]!.trim();
    if (!name) continue;
    const ev = matchRequirement(resume, { id: name, name, level: 'nice' });
    if (ev.grade === 'listed') listedOnly.push(name);
  }
  if (listedOnly.length > 0) {
    flags.push({
      code: 'listed_only_skills', severity: 'info', where: 'Skills',
      message: `${listedOnly.length} ${listedOnly.length === 1 ? 'skill appears' : 'skills appear'} only in the skills list, with no project or job showing ${listedOnly.length === 1 ? 'it' : 'them'}: ${listedOnly.join(', ')}.`,
      question: 'For each one, where have you used it? Add it to a project, or remove it if you could not discuss it.',
    });
  }

  const rank: Record<TruthSeverity, number> = { critical: 0, warning: 1, info: 2 };
  return flags.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

// ---------- tailoring level check ----------

/**
 * Compares the tailored resume with the locked snapshot and flags every keyword that
 * was ADDED to an item that does not already show it. "Confirmed" lists terms the user
 * confirmed for a specific item id (from a gap answer or a card confirmation).
 */
export function checkTailoringTruth(
  snapshot: ResumeLike,
  tailored: ResumeLike,
  confirmed: Record<string, string[]> = {},
): TruthFlag[] {
  const flags: TruthFlag[] = [];
  const snapCore = indexResume(snapshot);
  const tailCore = indexResume(tailored);

  const check = (kind: 'experience' | 'projects') => {
    for (const tItem of tailCore[kind]) {
      const sItem = snapCore[kind].find((i) => i.id === tItem.id);
      if (!sItem) continue;
      const texts = tItem.bullets.map((b) => b.text).join(' \n ');
      const beforeTexts = sItem.bullets.map((b) => b.text).join(' \n ');
      const added = dictionaryTermsIn(texts).filter((t) => !dictionaryTermsIn(beforeTexts).includes(t));
      if (added.length === 0) continue;
      const ok = new Set([...termsProvenInItem(snapshot, tItem.id), ...(confirmed[tItem.id] ?? [])]);
      for (const term of added) {
        if (ok.has(term)) continue;
        const label =
          kind === 'experience'
            ? `Experience: ${[tailored.experience[tItem.ref]?.role, tailored.experience[tItem.ref]?.company].filter(Boolean).join(', ')}`
            : `Project: ${tailored.projects[tItem.ref]?.name ?? ''}`;
        flags.push({
          code: 'unsupported_keyword', severity: 'critical', where: label, itemId: tItem.id,
          message: `"${term}" was added to this item, but nothing in it shows you used ${term} here.`,
          question: `Did you use ${term} in this ${kind === 'experience' ? 'role' : 'project'}? If not, remove it.`,
        });
      }
    }
  };
  check('experience');
  check('projects');

  // summary: new terms must be shown somewhere as work, not only in the skills list
  if (tailored.summary && tailored.summary !== snapshot.summary) {
    const workText = [
      ...snapshot.experience.flatMap((e) => e.bullets),
      ...snapshot.projects.flatMap((p) => [...p.bullets, ...(p.tech ?? [])]),
    ].join(' \n ');
    const proven = new Set(dictionaryTermsIn(workText));
    const before = new Set(dictionaryTermsIn(snapshot.summary ?? ''));
    for (const term of dictionaryTermsIn(tailored.summary)) {
      if (!before.has(term) && !proven.has(term)) {
        flags.push({
          code: 'unsupported_keyword', severity: 'critical', where: 'Summary',
          message: `"${term}" was added to the summary, but no project or job shows it.`,
          question: `Where have you used ${term}? Add it there first, or remove it.`,
        });
      }
    }
  }
  return flags;
}


// ---------- headline and job titles ----------

const ROLE_WORDS = ['analyst', 'engineer', 'manager', 'lead', 'architect', 'scientist', 'developer', 'administrator', 'consultant', 'specialist', 'director', 'officer'];

const tokens = (t: string) => (t.toLowerCase().match(/[a-z][a-z+#.]*/g) ?? []);

/**
 * A headline describes who you are, not the job you are applying for. Flags a proposed
 * headline that copies the target role, adds a role the resume does not hold, or is
 * stuffed with tools ("Software Developer · Git, PostgreSQL, Python").
 */
export function checkTitleTruth(
  originalTitle: string | undefined,
  proposedTitle: string,
  heldRoles: string[],
  targetRole?: string,
): TruthFlag[] {
  const flags: TruthFlag[] = [];
  const norm = (t: string) => tokens(t).join(' ');
  if (norm(originalTitle ?? '') === norm(proposedTitle)) return flags;

  const known = new Set([...tokens(originalTitle ?? ''), ...heldRoles.flatMap(tokens)]);

  if (targetRole && norm(proposedTitle).includes(norm(targetRole)) && !norm(originalTitle ?? '').includes(norm(targetRole))) {
    flags.push({
      code: 'title_claim', severity: 'critical', where: 'Headline', quote: proposedTitle,
      message: `The headline says "${proposedTitle}", which is the job you are applying for, not a role you have held.`,
      question: 'Keep your real headline. If you want to signal interest, say so in a separate line such as "Seeking junior security roles".',
    });
  } else {
    const added = tokens(proposedTitle).filter((w) => ROLE_WORDS.includes(w) && !known.has(w));
    if (added.length > 0) {
      flags.push({
        code: 'title_claim', severity: 'warning', where: 'Headline', quote: proposedTitle,
        message: `The headline adds the role word "${added[0]}", which is not in your current headline or your jobs.`,
        question: 'Can you honestly describe yourself this way? If not, keep your original headline.',
      });
    }
  }

  const toolCount = dictionaryTermsIn(proposedTitle).length;
  if (toolCount >= 2 || /[·|]\s*[A-Za-z+#.]+\s*,/.test(proposedTitle)) {
    flags.push({
      code: 'title_stuffing', severity: 'warning', where: 'Headline', quote: proposedTitle,
      message: 'The headline lists tools. That reads as keyword stuffing.',
      question: 'Keep the headline to one short role description. Tools belong in Skills.',
    });
  }
  return flags;
}

export type HeadlineTier = 'safe' | 'bridge' | 'blocked';

export interface HeadlineEvaluation {
  tier: HeadlineTier;
  missingDomains: string[];
  warnings: string[];
  suggestedBridge: string;
}

const PROTECTED_HEADLINE_DOMAINS: Array<{
  keyword: string;
  label: string;
  proofPattern: RegExp;
}> = [
  {
    keyword: 'cybersecurity',
    label: 'cybersecurity',
    proofPattern: /\b(wireshark|nmap|burp\s+suite|splunk|wazuh|owasp|siem|penetration\s+testing|vulnerability\s+management)\b/i,
  },
  {
    keyword: 'security analyst',
    label: 'security analyst',
    proofPattern: /\b(wireshark|nmap|burp\s+suite|splunk|wazuh|owasp|siem|incident\s+response|soc\b)\b/i,
  },
  {
    keyword: 'devops',
    label: 'devops',
    proofPattern: /\b(docker|kubernetes|k8s|ci\/cd|jenkins|github\s+actions|terraform|ansible)\b/i,
  },
  {
    keyword: 'sre',
    label: 'SRE',
    proofPattern: /\b(kubernetes|k8s|prometheus|grafana|incident\s+response|on-call|slo\b|sli\b)\b/i,
  },
  {
    keyword: 'cloud',
    label: 'cloud',
    proofPattern: /\b(aws|ec2|s3|iam|google\s+cloud|gcp|azure|docker|kubernetes|k8s|terraform)\b/i,
  },
  {
    keyword: 'mlops',
    label: 'MLOps',
    proofPattern: /\b(mlflow|kubeflow|sagemaker|model\s+serving|docker|kubernetes)\b/i,
  },
];

const SENIOR_WORDS = ['senior', 'lead', 'staff', 'principal', 'architect'];

/**
 * Deterministic, score-independent headline gate.
 * Whether a headline is honest depends ONLY on proven bullet evidence — never on JD match score.
 * Bridge headlines stay role-only (never stuffed with tool lists).
 */
export function suggestBridgeHeadline(
  originalTitle: string | undefined,
  resume: ResumeLike,
): string {
  const base = originalTitle?.trim() || 'Software Developer';
  const bulletText = [
    ...resume.experience.flatMap((e) => e.bullets),
    ...resume.projects.flatMap((p) => p.bullets),
  ].join(' \n ');

  const hasBackend = /\b(api|apis|rest|backend|postgresql|mysql|mongodb|database|supabase|server|node\.?js|python)\b/i.test(bulletText);
  const hasFrontend = /\b(react|next\.?js|ui|interface|front[- ]?end|responsive|tailwind|css)\b/i.test(bulletText);
  const hasAi = /\b(llm|gemini|ollama|ai[- ]powered|ai[- ]first|prompt|rag|evaluation)\b/i.test(bulletText);

  if (hasFrontend && hasBackend && hasAi) return 'Full-Stack & AI Developer';
  if (hasFrontend && hasBackend) return 'Full-Stack & Backend Developer';
  if (hasBackend) return 'Backend Software Developer';
  if (hasFrontend) return 'Frontend Software Developer';
  return base;
}

export function evaluateHeadline(
  proposedTitle: string,
  resume: ResumeLike,
  originalTitle?: string,
): HeadlineEvaluation {
  const bulletText = [
    ...resume.experience.flatMap((e) => e.bullets),
    ...resume.projects.flatMap((p) => p.bullets),
  ].join(' \n ');
  const lower = proposedTitle.toLowerCase();

  const missingDomains = PROTECTED_HEADLINE_DOMAINS
    .filter((rule) => lower.includes(rule.keyword))
    .filter((rule) => !rule.proofPattern.test(bulletText))
    .map((rule) => rule.label);

  const warnings: string[] = [];
  const knownSenior = new Set([
    ...tokens(originalTitle ?? ''),
    ...resume.experience.flatMap((e) => tokens(e.role ?? '')),
  ]);
  const addedSenior = tokens(proposedTitle).filter(
    (w) => SENIOR_WORDS.includes(w) && !knownSenior.has(w),
  );
  if (addedSenior.length > 0) {
    warnings.push(`Headline adds seniority word "${addedSenior[0]}" not shown in your previous roles.`);
  }

  const toolCount = dictionaryTermsIn(proposedTitle).length;
  if (toolCount >= 2 || /[·|]\s*[A-Za-z+#.]+\s*,/.test(proposedTitle)) {
    warnings.push('Headline lists tools — keep tools in Skills, not in your headline.');
  }

  const suggestedBridge = suggestBridgeHeadline(originalTitle, resume);

  if (missingDomains.length > 0) {
    return { tier: 'blocked', missingDomains, warnings, suggestedBridge };
  }
  const sameAsOriginal = tokens(originalTitle ?? '').join(' ') === tokens(proposedTitle).join(' ');
  if (sameAsOriginal || warnings.length === 0) {
    return { tier: 'safe', missingDomains: [], warnings, suggestedBridge };
  }
  return { tier: 'bridge', missingDomains: [], warnings, suggestedBridge };
}

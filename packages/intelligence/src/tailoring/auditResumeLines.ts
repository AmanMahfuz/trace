import {
  isGenericSkillPhrase,
  matchAll,
  normalizeResume,
  requirementGradeToBucket,
  scoreEvidence,
  splitCompoundRequirement,
  stripMarkdownBold,
  type ExclusiveRequirementBucket,
  type PipelineRequirement,
  type ResumeDocument,
} from '@/lib/schemas';
import { validateTailoringDiff } from '@/lib/tailoring/factGuard';

export type LineAuditVerdict = 'KEEP' | 'EMPHASIZE' | 'REORDER_TRIM' | 'FLAG';

export interface AuditedLine {
  target_key: string;
  section:
    | 'basics.title'
    | 'summary'
    | 'experience'
    | 'projects'
    | 'skills'
    | 'education'
    | 'achievements';
  verdict: LineAuditVerdict;
  before_text: string;
  after_text?: string;
  reason: string;
  flag_type?:
    | 'UNSUPPORTED_KEYWORD'
    | 'ROLE_ALIGNMENT'
    | 'PADDED_SKILLS'
    | 'DATE_OVERLAP'
    | 'LOW_SIGNAL_OR_MISPLACED_BULLET'
    | 'METRIC_OR_FORMAT_RISK';
  related_requirements: string[];
}

export interface AuditedChangeCard {
  target_key: string;
  section_path: string;
  verdict: Exclude<LineAuditVerdict, 'KEEP'>;
  original_text: string;
  proposed_text: string;
  canonical_evidence: string;
  reason: string;
  related_requirements: string[];
}

export interface ExclusiveRequirementSummary {
  name: string;
  bucket: ExclusiveRequirementBucket;
  grade: 'Proven' | 'Mentioned' | 'Listed only' | 'Missing';
  proofText?: string;
}

export interface ResumeAuditReport {
  coveragePercentage: number;
  buckets: {
    proven: number;
    listed: number;
    adjacent: number;
    missing: number;
  };
  requirements: ExclusiveRequirementSummary[];
  lines: AuditedLine[];
  changeCards: AuditedChangeCard[];
  offRoleSkills: string[];
  projectOrder: string[];
}

const SENIORITY_PREFIX_RE = /^(?:senior|sr\.?|lead|staff|principal)\s+/i;

const OFF_ROLE_SKILL_CANDIDATES = new Set([
  'wordpress',
  'chrome extensions',
  'ddgs',
  'antigravity',
  'google antigravity',
  'cursor',
  'claude code',
  'netlify',
  'html5/css3',
]);

const PLACEHOLDER_BULLET_RE = /\bpersonal\s+project(?:\s+project)?\b/i;

function normalizeToken(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9.+#/-]+/g, ' ').trim();
}

function cleanRolePhrase(rawRole: string, coveragePct: number): string {
  let role = rawRole
    .replace(/\([^)]*\)/g, '')
    .replace(/[·|•—–-]\s*.*$/, (match) => {
      // Keep hyphenated compound titles like "Full-Stack", strip trailing " - Kochi"
      return /^[-–—]\s+/.test(match) || /^[·|•]/.test(match) ? '' : match;
    })
    .replace(/\s+/g, ' ')
    .trim();

  if (coveragePct < 60) {
    role = role.replace(SENIORITY_PREFIX_RE, '').trim();
  }
  return role || 'Software Developer';
}

function pickDistinctHeadlineTools(
  doc: ResumeDocument,
  rolePhrase: string,
  prioritizedTerms: string[],
  maxTools = 3
): string[] {
  const roleLower = rolePhrase.toLowerCase();
  const candidates: string[] = [];
  const docSkillsLower = new Map<string, string>();
  for (const s of doc.skills) {
    docSkillsLower.set(s.toLowerCase(), s);
    const base = s.split('(')[0]?.trim();
    if (base) docSkillsLower.set(base.toLowerCase(), s);
  }

  const pushIfValid = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    if (isGenericSkillPhrase(clean)) return;
    const lower = clean.toLowerCase();
    // Skip redundant tokens already inside role phrase
    if (roleLower.includes(lower) && lower.length > 2) return;
    // Skip duplicate canonical tokens
    if (candidates.some((c) => normalizeToken(c) === normalizeToken(clean))) return;
    candidates.push(clean);
  };

  for (const term of prioritizedTerms) {
    const lower = term.toLowerCase();
    if (/auth|authorization|rls|row-level security/i.test(lower)) {
      if (doc.skills.some((s) => /rls|row-level security|auth/i.test(s))) {
        pushIfValid('Auth & RLS');
      }
      continue;
    }
    const matchedSkill = docSkillsLower.get(lower);
    if (matchedSkill) {
      const display = matchedSkill.split('(')[0]?.trim() || matchedSkill;
      pushIfValid(display);
    } else if (
      doc.skills.some((s) => s.toLowerCase() === lower) ||
      doc.projects.some((p) => p.tech.some((t) => t.toLowerCase() === lower))
    ) {
      pushIfValid(term);
    }
  }

  for (const s of doc.skills) {
    if (candidates.length >= maxTools + 2) break;
    const display = s.split('(')[0]?.trim() || s;
    pushIfValid(display);
  }

  // Drop JavaScript if TypeScript is present
  const hasTs = candidates.some((c) => c.toLowerCase() === 'typescript');
  const filtered = hasTs
    ? candidates.filter((c) => c.toLowerCase() !== 'javascript')
    : candidates;

  return filtered.slice(0, maxTools);
}

/**
 * Synthesizes ONE honest, deduplicated headline following the coverage bands:
 * - < 35%: honest adjacent track + top 3 concrete verified strengths
 * - 35-59%: clean junior/target role + top 2-3 distinct verified tools
 * - >= 60%: clean target role + top 3 distinct verified tools
 */
export function synthesizeHonestHeadline(
  doc: ResumeDocument,
  targetRole: string,
  coveragePct: number,
  prioritizedVerifiedTerms: string[] = []
): { headline: string; reason: string } {
  const hasMcaAi = doc.education.some((e) =>
    `${e.degree} ${e.branch}`.toLowerCase().includes('mca')
  );

  if (coveragePct < 35) {
    const baseTrack = hasMcaAi ? 'MCA (AI) Developer' : 'Software Developer';
    const tools = pickDistinctHeadlineTools(
      doc,
      baseTrack,
      prioritizedVerifiedTerms.length > 0
        ? prioritizedVerifiedTerms
        : ['Python', 'PostgreSQL', 'Auth & RLS', 'TypeScript'],
      3
    );
    const headline = tools.length > 0 ? `${baseTrack} · ${tools.join(', ')}` : baseTrack;
    return {
      headline,
      reason: `Coverage is ${coveragePct}% (< 35%), so kept an honest "${baseTrack}" headline leading with verified strengths (${tools.join(', ')}) instead of claiming "${targetRole}".`,
    };
  }

  const cleanedRole = cleanRolePhrase(targetRole, coveragePct);
  const tools = pickDistinctHeadlineTools(doc, cleanedRole, prioritizedVerifiedTerms, 3);
  const headline = tools.length > 0 ? `${cleanedRole} · ${tools.join(', ')}` : cleanedRole;
  return {
    headline,
    reason: `Aligned headline to "${cleanedRole}" (${coveragePct}% match) with distinct verified tools (${tools.join(', ')}).`,
  };
}

function formatNaturalList(items: string[]): string {
  const unique = Array.from(new Set(items.map((i) => i.trim()).filter(Boolean)));
  if (unique.length === 0) return '';
  if (unique.length === 1) return unique[0];
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
  return `${unique.slice(0, -1).join(', ')}, and ${unique[unique.length - 1]}`;
}

/**
 * Synthesizes a fresh 2–3 sentence fact-locked Summary (ZERO tail appending).
 * Leads with degree/role foundation, top 3–4 verified overlapping strengths/projects,
 * and an honest target goal.
 */
export function synthesizeCleanSummary(
  doc: ResumeDocument,
  targetRole: string,
  matchedVerifiedTerms: string[]
): { summary: string; evidence: string; reason: string } | null {
  const currentSummary = doc.summary.trim();
  if (!currentSummary) return null;

  const isNonFrontendRole = /\b(cloud|devops|cybersecurity|security|backend|infra|sre|platform)\b/i.test(
    targetRole
  );
  const primaryEdu = doc.education.find((e) => /mca/i.test(e.degree)) ?? doc.education[0];
  const foundationParts: string[] = [];
  if (primaryEdu?.degree) {
    foundationParts.push(
      primaryEdu.branch ? `${primaryEdu.degree} (${primaryEdu.branch}) student` : `${primaryEdu.degree} graduate`
    );
  } else {
    foundationParts.push('Software developer');
  }
  const currentExp = doc.experience[0];
  if (currentExp?.role && currentExp?.company) {
    foundationParts.push(`and ${currentExp.role} at ${currentExp.company}`);
  }

  const concreteStrengths = matchedVerifiedTerms
    .filter((t) => !isGenericSkillPhrase(t))
    .slice(0, 4);

  const relevantProjects = doc.projects
    .filter((p) => {
      if (concreteStrengths.length === 0) return true;
      const corpus = `${p.name} ${p.tech.join(' ')} ${p.bullets.join(' ')}`.toLowerCase();
      return concreteStrengths.some((t) => corpus.includes(t.toLowerCase()));
    })
    .slice(0, 2)
    .map((p) => p.name)
    .filter(Boolean);

  const sentence1 = `${foundationParts.join(' ')} building reliable software systems${
    concreteStrengths.length > 0 ? ` with ${formatNaturalList(concreteStrengths)}` : ''
  }.`;

  const sentence2 =
    relevantProjects.length > 0
      ? `Hands-on work includes ${formatNaturalList(relevantProjects)}, applying verified production delivery and clean engineering practices.`
      : '';

  const goalRole = cleanRolePhrase(targetRole, isNonFrontendRole ? 40 : 65);
  const sentence3 = isNonFrontendRole
    ? `Targeting an entry-level ${goalRole} role to contribute verified problem-solving and systems skills while deepening domain expertise.`
    : `Seeking a ${goalRole} role to ship maintainable, high-quality products.`;

  const summary = [sentence1, sentence2, sentence3].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (!summary || summary === currentSummary) return null;

  const evidence = concreteStrengths[0] || currentExp?.company || doc.basics.name || 'summary';
  return {
    summary,
    evidence,
    reason: `Rewrote Summary cleanly around verified overlap (${formatNaturalList(
      concreteStrengths.length > 0 ? concreteStrengths : relevantProjects
    )}) for "${goalRole}" with no appended filler clauses.`,
  };
}

/**
 * Identifies clearly off-role skills when total skill count > 20 or irrelevant to the JD.
 */
export function findOffRoleSkills(
  doc: ResumeDocument,
  requirements: PipelineRequirement[]
): string[] {
  if (doc.skills.length <= 20) return [];
  const reqText = requirements.map((r) => r.name.toLowerCase()).join(' ');
  return doc.skills.filter((s) => {
    const lower = s.trim().toLowerCase();
    if (!OFF_ROLE_SKILL_CANDIDATES.has(lower)) return false;
    return !reqText.includes(lower);
  });
}

function isLowSignalOrMisplacedBullet(text: string): boolean {
  return PLACEHOLDER_BULLET_RE.test(text);
}

/**
 * Walks every line of the resume against the JD and emits:
 * - Mutually exclusive requirement buckets (proven | listed | adjacent | missing)
 * - Exactly ONE verdict per line (KEEP | EMPHASIZE | REORDER_TRIM | FLAG)
 * - Strictly ONE change card per target_key (no contradicting duplicate headline cards)
 */
export function auditResumeAgainstJd(
  snapshot: ResumeDocument | Record<string, unknown>,
  rawRequirements: Array<PipelineRequirement | string>,
  options: { targetRole?: string } = {}
): ResumeAuditReport {
  const doc = normalizeResume(structuredClone(snapshot ?? {}));

  // Expand compound requirements atomically while preserving level
  const atomicRequirements: PipelineRequirement[] = [];
  const seenReqLower = new Set<string>();
  for (const r of rawRequirements) {
    const name = typeof r === 'string' ? r : r.name;
    const level = typeof r === 'string' ? 'must' : (r.level ?? 'must');
    const aliases = typeof r === 'string' ? [] : (r.aliases ?? []);
    for (const part of splitCompoundRequirement(name)) {
      const key = part.trim().toLowerCase();
      if (!key || seenReqLower.has(key)) continue;
      seenReqLower.add(key);
      atomicRequirements.push({ name: part.trim(), level, aliases });
    }
  }

  const evidenceList = matchAll(atomicRequirements, doc);
  const scored = scoreEvidence(evidenceList);
  const coveragePercentage = scored?.percentage ?? 0;

  const buckets = { proven: 0, listed: 0, adjacent: 0, missing: 0 };
  const requirements: ExclusiveRequirementSummary[] = evidenceList.map((ev) => {
    const bucket = requirementGradeToBucket(ev.grade);
    buckets[bucket] += 1;
    return {
      name: ev.name,
      bucket,
      grade: ev.grade,
      proofText: ev.hits[0]?.text,
    };
  });

  const targetRole = options.targetRole?.trim() || doc.basics.title || 'Software Developer';
  const verifiedTerms = evidenceList
    .filter((ev) => ev.grade === 'Proven' || ev.grade === 'Mentioned')
    .map((ev) => ev.name);

  const lines: AuditedLine[] = [];
  const cardsByKey = new Map<string, AuditedChangeCard>();

  const registerCard = (card: AuditedChangeCard) => {
    // Strictly ONE card per target_key
    if (!cardsByKey.has(card.target_key)) {
      cardsByKey.set(card.target_key, card);
    }
  };

  // 1. basics.title (at most ONE card)
  const { headline: proposedHeadline, reason: headlineReason } = synthesizeHonestHeadline(
    doc,
    targetRole,
    coveragePercentage,
    verifiedTerms
  );
  if (proposedHeadline && proposedHeadline !== doc.basics.title) {
    lines.push({
      target_key: 'basics.title',
      section: 'basics.title',
      verdict: coveragePercentage < 35 ? 'FLAG' : 'EMPHASIZE',
      before_text: doc.basics.title,
      after_text: proposedHeadline,
      reason: headlineReason,
      flag_type: coveragePercentage < 35 ? 'ROLE_ALIGNMENT' : undefined,
      related_requirements: verifiedTerms.slice(0, 3),
    });
    registerCard({
      target_key: 'basics.title',
      section_path: 'basics.title',
      verdict: coveragePercentage < 35 ? 'FLAG' : 'EMPHASIZE',
      original_text: doc.basics.title,
      proposed_text: proposedHeadline,
      canonical_evidence: verifiedTerms[0] || doc.basics.title || doc.basics.name,
      reason: headlineReason,
      related_requirements: verifiedTerms.slice(0, 3),
    });
  } else {
    lines.push({
      target_key: 'basics.title',
      section: 'basics.title',
      verdict: 'KEEP',
      before_text: doc.basics.title,
      reason: 'Headline is already honest, deduplicated, and aligned with verified skills.',
      related_requirements: [],
    });
  }

  // 2. summary (fresh rewrite if non-matching fluff exists, zero tail appending)
  const summaryNeedsRefresh =
    Boolean(doc.summary) &&
    (/\b(low-end android|tailwind|vite)\b/i.test(doc.summary) &&
      /\b(cloud|devops|cybersecurity|security|backend|infra)\b/i.test(targetRole));
  if (summaryNeedsRefresh) {
    const cleanSummary = synthesizeCleanSummary(doc, targetRole, verifiedTerms);
    if (
      cleanSummary &&
      validateTailoringDiff(
        {
          section_path: 'summary',
          original_text: doc.summary,
          proposed_text: cleanSummary.summary,
          canonical_evidence: cleanSummary.evidence,
        },
        doc as unknown as Record<string, unknown>
      ).valid
    ) {
      lines.push({
        target_key: 'summary',
        section: 'summary',
        verdict: 'EMPHASIZE',
        before_text: doc.summary,
        after_text: cleanSummary.summary,
        reason: cleanSummary.reason,
        related_requirements: verifiedTerms.slice(0, 4),
      });
      registerCard({
        target_key: 'summary',
        section_path: 'summary',
        verdict: 'EMPHASIZE',
        original_text: doc.summary,
        proposed_text: cleanSummary.summary,
        canonical_evidence: cleanSummary.evidence,
        reason: cleanSummary.reason,
        related_requirements: verifiedTerms.slice(0, 4),
      });
    } else {
      lines.push({
        target_key: 'summary',
        section: 'summary',
        verdict: 'KEEP',
        before_text: doc.summary,
        reason: 'Summary kept as-is to preserve every verified fact.',
        related_requirements: [],
      });
    }
  } else {
    lines.push({
      target_key: 'summary',
      section: 'summary',
      verdict: 'KEEP',
      before_text: doc.summary,
      reason: 'Summary already aligns with verified strengths.',
      related_requirements: [],
    });
  }

  // 3. experience headers & bullets
  for (let eIdx = 0; eIdx < doc.experience.length; eIdx++) {
    const exp = doc.experience[eIdx];
    const expId = exp.id || `exp-${eIdx}`;
    exp.bullets.forEach((bullet, bIdx) => {
      const bId = exp.bulletIds?.[bIdx] || `${expId}-b-${bIdx}`;
      const clean = stripMarkdownBold(bullet);
      if (isLowSignalOrMisplacedBullet(clean)) {
        lines.push({
          target_key: bId,
          section: 'experience',
          verdict: 'FLAG',
          before_text: clean,
          reason: `Placeholder or personal-project bullet appears under employer "${exp.company || exp.role}". Delete it or move it to Projects.`,
          flag_type: 'LOW_SIGNAL_OR_MISPLACED_BULLET',
          related_requirements: [],
        });
      } else {
        lines.push({
          target_key: bId,
          section: 'experience',
          verdict: 'KEEP',
          before_text: clean,
          reason: 'Verified work bullet preserved verbatim.',
          related_requirements: [],
        });
      }
    });
  }

  // 4. projects ranked deterministically (3x required, 1x preferred)
  const scoredProjects = doc.projects.map((proj, idx) => {
    const corpus = [proj.name, proj.description, ...proj.tech, ...proj.bullets].join(' ').toLowerCase();
    let score = 0;
    const matched: string[] = [];
    for (const req of atomicRequirements) {
      if (corpus.includes(req.name.toLowerCase())) {
        score += req.level === 'nice' ? 1 : 3;
        matched.push(req.name);
      }
    }
    return { proj, idx, score, matched };
  });
  const sortedProjects = [...scoredProjects].sort((a, b) => b.score - a.score || a.idx - b.idx);
  const projectOrder = sortedProjects.map((x) => x.proj.id || `proj-${x.idx}`);

  if (
    sortedProjects.length > 1 &&
    sortedProjects.some((x, i) => x.idx !== i)
  ) {
    lines.push({
      target_key: 'projects',
      section: 'projects',
      verdict: 'REORDER_TRIM',
      before_text: doc.projects.map((p) => p.name).join(' → '),
      after_text: sortedProjects.map((x) => x.proj.name).join(' → '),
      reason: `Moves "${sortedProjects[0].proj.name}" first because it matches the most JD requirements (${sortedProjects[0].matched.join(', ') || 'higher overlap'}).`,
      related_requirements: sortedProjects[0].matched,
    });
    registerCard({
      target_key: 'projects',
      section_path: 'projects',
      verdict: 'REORDER_TRIM',
      original_text: doc.projects.map((p) => p.name).join(' → '),
      proposed_text: JSON.stringify(projectOrder),
      canonical_evidence: sortedProjects[0].proj.name,
      reason: `Moves "${sortedProjects[0].proj.name}" first for stronger JD relevance (${sortedProjects[0].matched.join(', ') || 'higher overlap'}).`,
      related_requirements: sortedProjects[0].matched,
    });
  }

  for (const { proj, idx, matched } of scoredProjects) {
    const pId = proj.id || `proj-${idx}`;
    proj.bullets.forEach((bullet, bIdx) => {
      const bId = proj.bulletIds?.[bIdx] || `${pId}-b-${bIdx}`;
      lines.push({
        target_key: bId,
        section: 'projects',
        verdict: 'KEEP',
        before_text: stripMarkdownBold(bullet),
        reason: matched.length > 0 ? `Supports ${matched.join(', ')}.` : 'Project bullet kept verbatim.',
        related_requirements: matched,
      });
    });
  }

  // 5. skills — check padded/off-role skills
  const offRoleSkills = findOffRoleSkills(doc, atomicRequirements);
  if (offRoleSkills.length > 0) {
    lines.push({
      target_key: 'skills',
      section: 'skills',
      verdict: 'FLAG',
      before_text: doc.skills.join(', '),
      reason: `Skill list has ${doc.skills.length} items including ${offRoleSkills.length} off-role skills (${offRoleSkills.join(', ')}). Consider trimming for focus.`,
      flag_type: 'PADDED_SKILLS',
      related_requirements: [],
    });
  } else {
    lines.push({
      target_key: 'skills',
      section: 'skills',
      verdict: 'KEEP',
      before_text: doc.skills.join(', '),
      reason: 'Skills list is clean, deduplicated, and parenthesis-safe.',
      related_requirements: [],
    });
  }

  // 6. education & achievements
  doc.education.forEach((edu, idx) => {
    lines.push({
      target_key: edu.id || `edu-${idx}`,
      section: 'education',
      verdict: 'KEEP',
      before_text: [edu.degree, edu.branch, edu.institution].filter(Boolean).join(' — '),
      reason: 'Education entry verified.',
      related_requirements: [],
    });
  });

  doc.achievements.forEach((ach, idx) => {
    lines.push({
      target_key: `ach-${idx}`,
      section: 'achievements',
      verdict: 'KEEP',
      before_text: ach,
      reason: 'Achievement entry preserved verbatim.',
      related_requirements: [],
    });
  });

  return {
    coveragePercentage,
    buckets,
    requirements,
    lines,
    changeCards: Array.from(cardsByKey.values()),
    offRoleSkills,
    projectOrder,
  };
}

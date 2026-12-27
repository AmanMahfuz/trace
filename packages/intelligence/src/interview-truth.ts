import {
  checkResumeTruth,
  checkTitleTruth,
  matchAll as coreMatchAll,
  type TruthFlag,
} from '@trace/match-core';
import {
  applyAcceptedTailoring,
  extractMatchCoreRequirements,
  normalizeResume,
  toResumeLike,
  type ResumeDocument,
  type SavedDiffCoverageInput,
} from '@trace/shared';

export interface VerifiedGapProbe {
  skill: string;
  bulletText: string;
  where: string;
}

export interface TruthAgendaItem {
  tag: string;
  tone: 'primary' | 'warning';
  text: string;
}

export interface InterviewTruthPromptContext {
  verifiedGapClaims: VerifiedGapProbe[];
  metricsToDefend: Array<{ where: string; quote: string; question: string }>;
  listedOnlySkills: string[];
  credibilityWarnings: Array<{ code: string; where: string; quote?: string; question: string }>;
}

export interface InterviewStageDefinition {
  index: number;
  label: string;
  focus: string;
}

export const INTERVIEW_STAGES: readonly InterviewStageDefinition[] = [
  {
    index: 0,
    label: '1. Resume Deep Dive',
    focus: 'Drill into the concrete implementation details of the candidate\'s opening project or verified claim.',
  },
  {
    index: 1,
    label: '2. Technical Depth',
    focus: 'Challenge underlying architecture, data model, or mechanism trade-offs mentioned in their last answer.',
  },
  {
    index: 2,
    label: '3. Edge Cases & Failures',
    focus: 'Probe failure modes, concurrency, error handling, or how they tested/validated their work.',
  },
  {
    index: 3,
    label: '4. JD Gap Check',
    focus: 'Test first-principles reasoning on an unresolved JD gap or listed-only skill without assuming production experience.',
  },
  {
    index: 4,
    label: '5. Trade-offs & Ownership',
    focus: 'Ask what specific part they personally owned, what they would change today, and how they measured impact.',
  },
  {
    index: 5,
    label: '6. Closing',
    focus: 'Wrap up crisply with zero flattery and no new technical question.',
  },
] as const;

export interface InterviewProbe {
  probe_id: string;
  kind: 'verified_gap' | 'metric' | 'listed_skill' | 'true_gap' | 'claim';
  target: string;
  where: string;
}

export interface VerifiedProbeVerdict {
  probe_id: string;
  kind: InterviewProbe['kind'];
  target: string;
  where: string;
  verdict: 'defended' | 'partial' | 'failed' | 'not_asked';
  candidate_quote: string;
  reason: string;
}

export interface ScoredProbeVerdictsResult {
  probe_verdicts: VerifiedProbeVerdict[];
  claim_defense_score: number | null;
  gap_handling_score: number | null;
  overall_score: number | null;
  claims_defended_count: number;
  claims_evaluated_count: number;
  answered_turns: number;
  is_early_read: boolean;
}

function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministically validates evaluator probe verdicts against the candidate's
 * persisted answers only. Any non-not_asked verdict without a verbatim quote
 * present in the candidate transcript is downgraded to `not_asked`.
 */
export function verifyAndScoreProbeVerdicts(
  probes: InterviewProbe[],
  rawVerdicts: Array<{
    probe_id: string;
    verdict: 'defended' | 'partial' | 'failed' | 'not_asked';
    candidate_quote?: string;
    reason?: string;
  }>,
  candidateTurns: string[]
): ScoredProbeVerdictsResult {
  const probeMap = new Map(probes.map((p) => [p.probe_id, p]));
  const normalizedCorpus = normalizeForQuoteMatch(candidateTurns.join(' '));
  const rawById = new Map(rawVerdicts.map((v) => [v.probe_id, v]));

  const verified: VerifiedProbeVerdict[] = [];
  let claimPoints = 0;
  let claimCount = 0;
  let claimsDefended = 0;
  let gapPoints = 0;
  let gapCount = 0;

  for (const probe of probes) {
    const raw = rawById.get(probe.probe_id);
    if (!raw || raw.verdict === 'not_asked' || !probeMap.has(probe.probe_id)) {
      verified.push({
        ...probe,
        verdict: 'not_asked',
        candidate_quote: '',
        reason: raw?.reason?.trim() || 'Not covered in this round.',
      });
      continue;
    }

    const quote = (raw.candidate_quote ?? '').trim();
    const normQuote = normalizeForQuoteMatch(quote);
    const quoteVerified =
      normQuote.length >= 6 && normalizedCorpus.includes(normQuote);

    if (!quoteVerified) {
      verified.push({
        ...probe,
        verdict: 'not_asked',
        candidate_quote: '',
        reason: 'No verbatim candidate quote verified in transcript.',
      });
      continue;
    }

    const points = raw.verdict === 'defended' ? 1 : raw.verdict === 'partial' ? 0.5 : 0;
    if (probe.kind === 'true_gap') {
      gapPoints += points;
      gapCount += 1;
    } else {
      claimPoints += points;
      claimCount += 1;
      if (raw.verdict === 'defended') {
        claimsDefended += 1;
      }
    }

    verified.push({
      ...probe,
      verdict: raw.verdict,
      candidate_quote: quote,
      reason: (raw.reason ?? '').trim(),
    });
  }

  const totalCount = claimCount + gapCount;
  const claimScore = claimCount > 0 ? Math.round((claimPoints / claimCount) * 100) : null;
  const gapScore = gapCount > 0 ? Math.round((gapPoints / gapCount) * 100) : null;
  const overallScore =
    totalCount > 0 ? Math.round(((claimPoints + gapPoints) / totalCount) * 100) : null;
  const answeredTurns = candidateTurns.length;

  return {
    probe_verdicts: verified,
    claim_defense_score: claimScore,
    gap_handling_score: gapScore,
    overall_score: overallScore,
    claims_defended_count: claimsDefended,
    claims_evaluated_count: claimCount,
    answered_turns: answeredTurns,
    is_early_read: answeredTurns < 4 || totalCount < 2,
  };
}

export interface InterviewTruthAgenda {
  tailoredResume: ResumeDocument;
  matchedSkills: string[];
  unresolvedGaps: string[];
  truthFlags: TruthFlag[];
  truthContext: InterviewTruthPromptContext;
  agendaItems: TruthAgendaItem[];
  probes: InterviewProbe[];
  openingQuestion: string;
  topProjectName?: string;
}

/**
 * Safely fetches `resume_diffs` for an application under owner-scoped RLS.
 * Returns `[]` cleanly if the table mock or query builder does not implement chaining.
 */
export async function fetchApplicationDiffsSafe(
  supabase: unknown,
  applicationId: string,
  userId: string
): Promise<SavedDiffCoverageInput[]> {
  try {
    const client = supabase as {
      from?: (table: string) => {
        select?: (cols: string) => {
          eq?: (col: string, val: string) => {
            eq?: (col2: string, val2: string) => {
              order?: (
                col3: string,
                opts: { ascending: boolean }
              ) => Promise<{ data?: unknown[] | null; error?: unknown }>;
            };
          };
        };
      };
    };
    const query = client
      ?.from?.('resume_diffs')
      ?.select?.('id, section_path, original_text, proposed_text, reasoning, approval_status')
      ?.eq?.('application_id', applicationId)
      ?.eq?.('user_id', userId)
      ?.order?.('created_at', { ascending: true });

    if (!query || typeof query.then !== 'function') {
      return [];
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) {
      return [];
    }
    return data as SavedDiffCoverageInput[];
  } catch {
    return [];
  }
}

function resolveDiffLocation(sectionPath: string | undefined, tailored: ResumeDocument): string {
  const path = (sectionPath ?? '').trim();
  const projMatch = path.match(/^projects\[(\d+)\]/);
  if (projMatch) {
    const p = tailored.projects[Number(projMatch[1])];
    if (p?.name) return `Project: ${p.name}`;
  }
  const expMatch = path.match(/^experience\[(\d+)\]/);
  if (expMatch) {
    const e = tailored.experience[Number(expMatch[1])];
    const label = [e?.role, e?.company].filter(Boolean).join(', ');
    if (label) return `Experience: ${label}`;
  }
  if (tailored.projects[0]?.name) {
    const matchedProj = tailored.projects.find((p) => p.id && path.startsWith(p.id));
    if (matchedProj?.name) return `Project: ${matchedProj.name}`;
  }
  const matchedExp = tailored.experience.find((e) => e.id && path.startsWith(e.id));
  if (matchedExp) {
    const label = [matchedExp.role, matchedExp.company].filter(Boolean).join(', ');
    if (label) return `Experience: ${label}`;
  }
  return path || 'your resume';
}

function parseListedOnlySkills(truthFlags: TruthFlag[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const flag of truthFlags) {
    if (flag.code !== 'listed_only_skills') continue;
    const colonIdx = flag.message.indexOf(':');
    if (colonIdx === -1) continue;
    const rawList = flag.message
      .slice(colonIdx + 1)
      .replace(/\.$/, '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const skill of rawList) {
      const key = skill.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(skill);
      if (out.length >= 6) return out;
    }
  }
  return out;
}

/**
 * Deterministic, AI-free Truth & JD agenda builder for the Interview Arena.
 * Rebuilds the tailored resume with accepted diffs/verified gaps, runs match-core
 * Truth checks, and produces concrete probing agenda items and opening question.
 */
export function buildInterviewTruthAgenda(input: {
  lockedResumeSnapshot: unknown;
  acceptedDiffs?: SavedDiffCoverageInput[];
  parsedJd?: Record<string, unknown> | null;
  gapAnalysis?: Record<string, unknown> | null;
  roleTitle?: string;
  companyName?: string;
}): InterviewTruthAgenda {
  const gap = (input.gapAnalysis ?? {}) as {
    hidden_skills?: string[];
    matched_required?: string[];
    matched_skills?: string[];
    true_gaps?: string[];
    missing_skills?: string[];
  };
  const hiddenSkills = Array.isArray(gap.hidden_skills) ? gap.hidden_skills : [];
  const acceptedDiffs = Array.isArray(input.acceptedDiffs) ? input.acceptedDiffs : [];

  const baseDoc = normalizeResume(input.lockedResumeSnapshot ?? {});
  const tailoredResume = applyAcceptedTailoring(
    baseDoc,
    acceptedDiffs,
    null,
    hiddenSkills
  ).tailored;

  const tailoredLike = toResumeLike(tailoredResume);
  const coreReqs = extractMatchCoreRequirements(input.parsedJd, input.gapAnalysis);

  let matchedSkills: string[] = [];
  let unresolvedGaps: string[] = [];

  if (coreReqs.length > 0) {
    const evidence = coreMatchAll(tailoredLike, coreReqs);
    for (const req of coreReqs) {
      const ev = evidence.find((e) => e.requirementId === req.id);
      if (!ev || ev.grade === 'missing') {
        unresolvedGaps.push(req.name);
      } else if (ev.grade === 'proven' || ev.grade === 'mentioned') {
        matchedSkills.push(req.name);
      }
    }
  } else {
    matchedSkills = Array.isArray(gap.matched_required)
      ? gap.matched_required
      : Array.isArray(gap.matched_skills)
        ? gap.matched_skills
        : [];
    unresolvedGaps = Array.isArray(gap.true_gaps)
      ? gap.true_gaps
      : Array.isArray(gap.missing_skills)
        ? gap.missing_skills
        : [];
  }

  const resumeFlags = checkResumeTruth(tailoredLike);
  const titleFlags = checkTitleTruth(
    baseDoc.basics.title,
    tailoredResume.basics.title || '',
    baseDoc.experience.map((e) => e.role).filter(Boolean),
    input.roleTitle
  );
  const truthFlags = [...titleFlags, ...resumeFlags];

  // Extract candidate-verified gap bullets that were accepted/edited
  const verifiedGapClaims: VerifiedGapProbe[] = [];
  for (const d of acceptedDiffs) {
    const status = d.approval_status ?? d.status;
    if (status !== 'accepted' && status !== 'edited') continue;
    const reasoning = d.reasoning ?? d.rationale ?? '';
    const isGapBullet =
      d.diff_type === 'missing_skill' ||
      d.original_text === '(New verified bullet)' ||
      /^Candidate-verified evidence for\s+(.+)$/i.test(reasoning);
    if (!isGapBullet) continue;
    const bulletText = (d.proposed_text ?? d.suggested_text ?? '').trim();
    if (!bulletText) continue;
    const skill =
      reasoning.match(/^Candidate-verified evidence for\s+(.+?)\.?$/i)?.[1]?.trim() ||
      'verified skill';
    verifiedGapClaims.push({
      skill,
      bulletText,
      where: resolveDiffLocation(d.section_path ?? undefined, tailoredResume),
    });
  }

  const metricsToDefend = truthFlags
    .filter((f) => f.code === 'metric_to_defend' && f.quote)
    .slice(0, 4)
    .map((f) => ({
      where: f.where,
      quote: f.quote!,
      question: f.question ?? 'How did you measure this result?',
    }));

  const listedOnlySkills = parseListedOnlySkills(truthFlags);

  const credibilityWarnings = truthFlags
    .filter(
      (f) =>
        (f.severity === 'critical' || f.severity === 'warning') && f.code !== 'padded_skills'
    )
    .slice(0, 4)
    .map((f) => ({
      code: f.code,
      where: f.where,
      ...(f.quote ? { quote: f.quote } : {}),
      question: f.question ?? 'Can you clarify the scope and ownership of this claim?',
    }));

  const topProject = tailoredResume.projects[0];
  const topExp = tailoredResume.experience[0];
  const topProjectName = topProject?.name || undefined;
  const topWorkLabel =
    topProjectName ||
    [topExp?.role, topExp?.company].filter(Boolean).join(' at ') ||
    'your primary project';

  // Build dynamic agenda items (3-4 items)
  const agendaItems: TruthAgendaItem[] = [];
  let usedMetricAsFirst = false;

  if (verifiedGapClaims[0]) {
    const v = verifiedGapClaims[0];
    agendaItems.push({
      tag: 'Verify Gap Claim',
      tone: 'primary',
      text: `Defend your newly verified ${v.skill} claim (${v.where})`,
    });
  } else if (metricsToDefend[0]) {
    usedMetricAsFirst = true;
    const m = metricsToDefend[0];
    agendaItems.push({
      tag: 'Defend Metric',
      tone: 'primary',
      text: `Explain how you measured your ${m.where} result`,
    });
  } else {
    agendaItems.push({
      tag: 'Verify Claim',
      tone: 'primary',
      text: `Implementation trade-offs on ${topWorkLabel}`,
    });
  }

  if (!usedMetricAsFirst && metricsToDefend[0]) {
    agendaItems.push({
      tag: 'Defend Metric',
      tone: 'primary',
      text: `Back up the numbers cited in ${metricsToDefend[0].where}`,
    });
  } else if (credibilityWarnings[0]) {
    const w = credibilityWarnings[0];
    agendaItems.push({
      tag: 'Truth Check',
      tone: 'warning',
      text: `Clarify ${w.where} (${w.code.replace(/_/g, ' ')})`,
    });
  } else {
    agendaItems.push({
      tag: 'Deep Dive',
      tone: 'primary',
      text: `Design decisions, edge cases, and failure handling in ${topWorkLabel}`,
    });
  }

  if (listedOnlySkills.length > 0) {
    agendaItems.push({
      tag: 'Listed-Only Skill',
      tone: 'warning',
      text: `Show real usage behind listed skills: ${listedOnlySkills.slice(0, 3).join(', ')}`,
    });
    if (unresolvedGaps.length > 0) {
      agendaItems.push({
        tag: 'True Gap Probe',
        tone: 'warning',
        text: `First-principles reasoning on missing JD skills: ${unresolvedGaps.slice(0, 3).join(', ')}`,
      });
    }
  } else if (unresolvedGaps.length > 0) {
    agendaItems.push({
      tag: 'True Gap Probe',
      tone: 'warning',
      text: `First-principles reasoning on missing JD skills: ${unresolvedGaps.slice(0, 3).join(', ')}`,
    });
  }

  const role = input.roleTitle || 'this role';
  const company = input.companyName || 'this company';
  const anchorTitle = topProject?.name
    ? `your ${topProject.name} project`
    : topExp?.company
      ? `your work at ${topExp.company}`
      : 'your most recent technical project';
  const anchorBullet = topProject?.bullets[0] || topExp?.bullets[0] || '';

  let openingQuestion: string;
  if (verifiedGapClaims[0]) {
    const v = verifiedGapClaims[0];
    openingQuestion = `For ${role} at ${company}, you added a verified bullet for ${v.skill} on ${v.where}: "${v.bulletText}". Walk me through the exact steps you took and one failure case you ran into.`;
  } else if (metricsToDefend[0]) {
    const m = metricsToDefend[0];
    openingQuestion = `For ${role} at ${company}, on ${m.where} you wrote "${m.quote}". How did you measure that result, and what baseline did you compare against?`;
  } else if (anchorBullet) {
    openingQuestion = `For ${role} at ${company}, let's start with ${anchorTitle}: you noted "${anchorBullet}". Walk me through the key technical decisions you made and one real trade-off or failure case you hit.`;
  } else {
    openingQuestion = `For ${role} at ${company}, walk me through ${anchorTitle}—why you chose the stack you did, and one trade-off you would revisit today.`;
  }

  const probes: InterviewProbe[] = [];
  verifiedGapClaims.slice(0, 4).forEach((v, idx) => {
    probes.push({
      probe_id: `gap_${idx}`,
      kind: 'verified_gap',
      target: v.skill,
      where: v.where,
    });
  });
  metricsToDefend.slice(0, 4).forEach((m, idx) => {
    probes.push({
      probe_id: `metric_${idx}`,
      kind: 'metric',
      target: m.quote,
      where: m.where,
    });
  });
  listedOnlySkills.slice(0, 3).forEach((skill, idx) => {
    probes.push({
      probe_id: `listed_${idx}`,
      kind: 'listed_skill',
      target: skill,
      where: 'Skills list',
    });
  });
  unresolvedGaps.slice(0, 4).forEach((gapSkill, idx) => {
    probes.push({
      probe_id: `jd_gap_${idx}`,
      kind: 'true_gap',
      target: gapSkill,
      where: 'Job description gap',
    });
  });
  if (probes.filter((p) => p.kind !== 'true_gap').length === 0) {
    probes.unshift({
      probe_id: 'claim_0',
      kind: 'claim',
      target: topWorkLabel,
      where: anchorTitle,
    });
  }

  return {
    tailoredResume,
    matchedSkills,
    unresolvedGaps,
    truthFlags,
    truthContext: {
      verifiedGapClaims,
      metricsToDefend,
      listedOnlySkills,
      credibilityWarnings,
    },
    agendaItems,
    probes,
    openingQuestion,
    topProjectName,
  };
}

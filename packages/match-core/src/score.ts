import { matchAll } from './match.ts';
import type { Evidence, Grade, Requirement, ResumeLike, ScoreResult } from './types.ts';

export const CREDIT: Record<Grade, number> = {
  proven: 1,
  mentioned: 0.7,
  listed: 0.4,
  missing: 0,
};

export function weightOf(req: Requirement): number {
  return req.weight ?? (req.level === 'must' ? 2 : 1);
}

/** score = credit earned x weight / total weight. Same inputs always give the same score. */
export function scoreEvidence(requirements: Requirement[], evidence: Evidence[]): ScoreResult {
  const byId = new Map(evidence.map((e) => [e.requirementId, e]));
  let earned = 0;
  let possible = 0;
  const rows: ScoreResult['rows'] = [];

  for (const req of requirements) {
    const grade: Grade = byId.get(req.id)?.grade ?? 'missing';
    const weight = weightOf(req);
    const credit = CREDIT[grade];
    earned += weight * credit;
    possible += weight;
    rows.push({ requirementId: req.id, weight, credit, grade });
  }

  const score = possible === 0 ? 0 : Math.round((earned / possible) * 100);
  return { score, earned, possible, rows };
}

export function scoreResume(resume: ResumeLike, requirements: Requirement[]): ScoreResult {
  return scoreEvidence(requirements, matchAll(resume, requirements));
}

export interface ChangeSummary {
  scoreBefore: number;
  scoreAfter: number;
  delta: number;
  /** requirements that went from missing/listed/mentioned to a better grade */
  upgraded: { requirementId: string; from: Grade; to: Grade }[];
  newlyProven: string[];
}

export function summarizeChange(
  before: ResumeLike,
  after: ResumeLike,
  requirements: Requirement[],
): ChangeSummary {
  const a = matchAll(before, requirements);
  const b = matchAll(after, requirements);
  const sa = scoreEvidence(requirements, a);
  const sb = scoreEvidence(requirements, b);
  const gradeA = new Map(a.map((e) => [e.requirementId, e.grade]));
  const upgraded: ChangeSummary['upgraded'] = [];

  for (const e of b) {
    const from = gradeA.get(e.requirementId) ?? 'missing';
    if (CREDIT[e.grade] > CREDIT[from]) upgraded.push({ requirementId: e.requirementId, from, to: e.grade });
  }

  return {
    scoreBefore: sa.score,
    scoreAfter: sb.score,
    delta: sb.score - sa.score,
    upgraded,
    newlyProven: upgraded.filter((u) => u.to === 'proven').map((u) => u.requirementId),
  };
}

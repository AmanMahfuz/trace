import { dictionaryTermsIn, findGroup } from './aliases.ts';
import { applySuggestions } from './apply.ts';
import { hash, indexResume } from './core.ts';
import { isSoftSkillRequirement } from './gaps.ts';
import { checkSuggestionFacts } from './guard.ts';
import { makeChecker, matchAll, matchRequirement } from './match.ts';
import { CREDIT, scoreEvidence, summarizeChange, weightOf } from './score.ts';
import { checkTailoringTruth, termsProvenInItem } from './truth.ts';
import type { Requirement, ResumeLike, Suggestion } from './types.ts';

export interface PlanOptions {
  maxSuggestions?: number;
  /** terms the user confirmed for an item: { [itemId]: ["Docker"] } */
  confirmed?: Record<string, string[]>;
}

export interface TailoringPlan {
  suggestions: Suggestion[];
  /** words worth emphasising per bullet id (only direct matches) */
  emphasis: Record<string, string[]>;
  /** proven facts to feed a summary rewrite (an AI may only use these) */
  summaryFacts: string[];
  /** lines that matter least for this job, in case the page overflows */
  trimCandidates: { bulletId: string; text: string }[];
}

const sid = (type: string, key: unknown) => `plan_${type}_${hash(JSON.stringify(key))}`;

/**
 * Read every line of the resume against the job and propose only changes that are
 * honest and useful. Everything here is deterministic.
 *
 *  - reorder bullets inside a job or project so the most relevant line comes first
 *  - reorder projects (never jobs: those stay newest first)
 *  - put the skills the job asks for first
 *  - surface a keyword in a bullet ONLY when that same project or job already lists it
 *  - NEVER change the headline, the job titles, or add a tool no item shows
 */
export function planTailoring(
  resume: ResumeLike,
  requirements: Requirement[],
  options: PlanOptions = {},
): TailoringPlan {
  const max = options.maxSuggestions ?? 8;
  const core = indexResume(resume);
  const checkers = requirements.map((req) => ({ req, check: makeChecker(req), weight: weightOf(req) }));

  const scoreText = (text: string) => {
    let score = 0;
    const terms: string[] = [];
    for (const c of checkers) {
      const m = c.check(text);
      if (!m.hit) continue;
      score += c.weight * (m.weak ? 0.5 : 1);
      // emphasise the exact words that show the requirement, including related wording
      terms.push(...(m.matched ?? []));
    }
    return { score, terms: [...new Set(terms)] };
  };

  // ---- score every line ----
  const emphasis: Record<string, string[]> = {};
  const bulletScore = new Map<string, number>();
  type ItemInfo = { id: string; kind: 'experience' | 'projects'; ref: number; head: number; total: number; bullets: { id: string; text: string }[] };
  const items: ItemInfo[] = [];

  const addItem = (kind: 'experience' | 'projects', item: { id: string; ref: number; bullets: { id: string; text: string }[] }) => {
    let head = 0;
    if (kind === 'projects') {
      const p = resume.projects[item.ref]!;
      head = scoreText([p.name ?? '', p.description ?? '', ...(p.tech ?? [])].join(' \n ')).score;
    }
    let total = head;
    for (const b of item.bullets) {
      const s = scoreText(b.text);
      bulletScore.set(b.id, s.score);
      if (s.terms.length > 0) emphasis[b.id] = s.terms;
      total += s.score;
    }
    items.push({ id: item.id, kind, ref: item.ref, head, total, bullets: item.bullets });
  };
  core.experience.forEach((i) => addItem('experience', i));
  core.projects.forEach((i) => addItem('projects', i));

  const candidates: { suggestion: Suggestion; delta: number }[] = [];
  const impactOf = (s: Suggestion) => {
    const res = applySuggestions(resume, [{ ...s, status: 'accepted' }]);
    return summarizeChange(resume, res.resume, requirements).delta;
  };

  // ---- 1. surface a keyword the item already lists but its bullets never say ----
  const usedBullets = new Set<string>();
  for (const item of items) {
    const proven = new Set(termsProvenInItem(resume, item.id));
    const itemTexts =
      item.kind === 'projects'
        ? (() => {
            const p = resume.projects[item.ref]!;
            return [p.name ?? '', p.description ?? '', ...(p.tech ?? [])];
          })()
        : [];
    if (itemTexts.length === 0 || item.bullets.length === 0) continue;

    const wanted: string[] = [];
    for (const c of checkers) {
      const headHit = itemTexts.map((t) => c.check(t)).find((m) => m.hit && !m.weak);
      if (!headHit) continue;
      if (item.bullets.some((b) => c.check(b.text).hit)) continue; // a bullet already shows it
      const term = headHit.via && headHit.via !== 'related' ? headHit.via : c.req.name;
      const canonical = findGroup(term)?.canonical ?? term;
      if (!proven.has(canonical)) continue;
      if (!wanted.includes(canonical)) wanted.push(canonical);
    }
    if (wanted.length === 0) continue;

    const target = [...item.bullets].sort((a, b) => (bulletScore.get(b.id) ?? 0) - (bulletScore.get(a.id) ?? 0))[0]!;
    if (usedBullets.has(target.id)) continue;
    const bulletLower = target.text.toLowerCase();
    const bulletDict = new Set(dictionaryTermsIn(target.text).map((x) => x.toLowerCase()));
    const terms = wanted
      .filter((t) => {
        const tl = t.toLowerCase();
        if (bulletDict.has(tl)) return false;
        const escaped = tl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return !new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(bulletLower);
      })
      .slice(0, 2);
    if (terms.length === 0) continue;

    const afterText = `${target.text.replace(/[.\s]+$/, '')}, using ${terms.join(' and ')}.`;
    const guard = checkSuggestionFacts({ before: target.text, after: afterText, allowedTerms: terms, maxRatio: 1.4 });
    if (!guard.ok) continue;
    usedBullets.add(target.id);
    const s: Suggestion = {
      id: sid('surface', [target.id, terms]),
      type: 'rewrite_bullet',
      bulletId: target.id,
      beforeText: target.text,
      afterText,
      keywords: terms,
      reason: `The project already lists ${terms.join(' and ')}, but no line says what you used it for. This makes the line show it.`,
      status: 'pending',
    };
    candidates.push({ suggestion: s, delta: impactOf(s) });
  }
  candidates.sort((a, b) => b.delta - a.delta);

  // ---- 2. most relevant line first, inside each job or project ----
  const reorders: Suggestion[] = [];
  for (const item of items) {
    if (item.bullets.length < 2) continue;
    const idx = item.bullets.map((b, i) => ({ b, i }));
    const sorted = [...idx].sort((x, y) => (bulletScore.get(y.b.id) ?? 0) - (bulletScore.get(x.b.id) ?? 0) || x.i - y.i);
    const first = item.bullets[0]!;
    const best = sorted[0]!.b;
    const bestScore = bulletScore.get(best.id) ?? 0;
    const firstScore = bulletScore.get(first.id) ?? 0;
    // only when the better line is a real match (a must-have's worth) and clearly ahead,
    // so a weak, related hit never pushes a strong opening line down
    if (best.id !== first.id && bestScore >= 2 && bestScore - firstScore >= 1.5) {
      reorders.push({
        id: sid('bullets', item.id),
        type: 'reorder_bullets',
        itemId: item.id,
        order: sorted.map((x) => x.b.id),
        reason: 'Puts the line that best matches the job first. No wording changes.',
        status: 'pending',
      });
    }
  }

  // ---- 3. projects (never jobs) most relevant first ----
  const projectItems = items.filter((i) => i.kind === 'projects');
  const sortedProjects = [...projectItems.map((p, i) => ({ p, i }))].sort((x, y) => y.p.total - x.p.total || x.i - y.i);
  if (sortedProjects.some((x, pos) => x.p.id !== projectItems[pos]!.id) && projectItems.length > 1) {
    reorders.push({
      id: sid('projects', projectItems.map((p) => p.id)),
      type: 'reorder_items',
      section: 'projects',
      order: sortedProjects.map((x) => x.p.id),
      reason: 'Puts the projects closest to this job first. Jobs stay newest first.',
      status: 'pending',
    });
  }

  // ---- 4. skills the job asks for first ----
  const skillScores = resume.skills.map((sk, i) => ({ sk, i, score: scoreText(sk).score }));
  const orderedSkills = [...skillScores].sort((a, b) => b.score - a.score || a.i - b.i);
  if (orderedSkills.some((x, pos) => x.sk !== resume.skills[pos])) {
    reorders.push({
      id: sid('skills', resume.skills),
      type: 'reorder_skills',
      order: orderedSkills.map((x) => x.sk),
      reason: 'Puts the skills this job asks for first. Nothing is added or removed.',
      status: 'pending',
    });
  }

  const suggestions = [...candidates.map((c) => c.suggestion), ...reorders].slice(0, max);

  // ---- facts for a summary: only lines that really show a requirement ----
  const summaryFacts: string[] = [];
  for (const req of requirements) {
    const ev = matchRequirement(resume, req);
    const hit = ev.hits.find((h) => h.where === 'bullet');
    if (hit && summaryFacts.length < 8) summaryFacts.push(`${req.name}: ${hit.text}`);
  }

  // ---- lines that matter least for this job ----
  const trimCandidates = items
    .flatMap((i) => i.bullets.slice(1).map((b) => ({ bulletId: b.id, text: b.text, score: bulletScore.get(b.id) ?? 0 })))
    .filter((x) => x.score === 0)
    .sort((a, b) => b.text.length - a.text.length)
    .slice(0, 5)
    .map(({ bulletId, text }) => ({ bulletId, text }));

  return { suggestions, emphasis, summaryFacts, trimCandidates };
}

// ---------- which suggestions are safe to apply all at once ----------

export type Verdict = 'safe' | 'review' | 'reject';

export interface TriageEntry {
  suggestion: Suggestion;
  verdict: Verdict;
  reasons: string[];
}

/**
 * Sort suggestions into safe, needs review, or reject. A suggestion is safe only if the
 * fact guard passes AND the tailored result raises no critical truth flag. "Apply all safe"
 * must apply only the safe ones. Gaps and anything uncertain stay out.
 */
export function triageSuggestions(
  snapshot: ResumeLike,
  suggestions: Suggestion[],
  confirmed: Record<string, string[]> = {},
): TriageEntry[] {
  const core = indexResume(snapshot);
  const itemOfBullet = new Map<string, string>();
  for (const item of [...core.experience, ...core.projects]) for (const b of item.bullets) itemOfBullet.set(b.id, item.id);

  return suggestions.map((s) => {
    const reasons: string[] = [];
    let verdict: Verdict = 'safe';

    if (s.type === 'rewrite_bullet' || s.type === 'rewrite_summary') {
      const itemId = s.type === 'rewrite_bullet' ? itemOfBullet.get(s.bulletId) : undefined;
      const allowed = itemId ? [...termsProvenInItem(snapshot, itemId), ...(confirmed[itemId] ?? [])] : [];
      const after = s.status === 'edited' && s.editedText ? s.editedText : s.afterText;
      const g = checkSuggestionFacts({ before: s.beforeText, after, allowedTerms: allowed, maxRatio: 1.4 });
      if (!g.ok) {
        const hard = g.reasons.some((r) => ['new_number', 'new_tool', 'stronger_ownership', 'markdown', 'empty', 'no_change'].includes(r));
        verdict = hard ? 'reject' : 'review';
        reasons.push(...g.details);
      }
    } else if (s.type === 'append_bullet') {
      const need = dictionaryTermsIn(s.text);
      const ok = new Set([...termsProvenInItem(snapshot, s.itemId), ...(confirmed[s.itemId] ?? [])]);
      const missing = need.filter((t) => !ok.has(t));
      if (missing.length > 0) {
        verdict = 'review';
        reasons.push(`Needs your confirmation that you used ${missing.join(', ')} here.`);
      }
    } else if (s.type === 'add_skill') {
      verdict = 'review';
      reasons.push('Only add a skill you can discuss. Confirm where you used it.');
    }

    if (verdict === 'safe') {
      const tailored = applySuggestions(snapshot, [{ ...s, status: 'accepted' }]).resume;
      const critical = checkTailoringTruth(snapshot, tailored, confirmed).filter((f) => f.severity === 'critical');
      if (critical.length > 0) {
        verdict = 'review';
        reasons.push(...critical.map((f) => f.message));
      }
    }
    return { suggestion: s, verdict, reasons };
  });
}

// ---------- honest fit ----------

export type FitBand = 'strong' | 'partial' | 'weak';

export interface FitSummary {
  band: FitBand;
  score: number;
  /** share of must-have weight the resume shows */
  mustCoverage: number;
  headline: string;
  strengths: string[];
  missingMustHaves: string[];
  advice: string[];
}

/**
 * Say plainly how well the resume fits the job. Tailoring can reorder and surface what is
 * true; it cannot create experience. A weak fit is reported as weak.
 */
export function describeFit(resume: ResumeLike, requirements: Requirement[]): FitSummary {
  const evidence = matchAll(resume, requirements);
  const score = scoreEvidence(requirements, evidence).score;
  const byId = new Map(evidence.map((e) => [e.requirementId, e]));

  let mustTotal = 0;
  let mustEarned = 0;
  const strengths: string[] = [];
  const missingMustHaves: string[] = [];
  for (const r of requirements) {
    const e = byId.get(r.id);
    const credit = e ? CREDIT[e.grade] : 0;
    if (r.level === 'must') {
      mustTotal += weightOf(r);
      mustEarned += weightOf(r) * credit;
      if (credit === 0 && !isSoftSkillRequirement(r.name)) missingMustHaves.push(r.name);
    }
    if (e && (e.grade === 'proven' || e.grade === 'mentioned')) strengths.push(r.name);
  }
  const mustCoverage = mustTotal === 0 ? 0 : Math.round((mustEarned / mustTotal) * 100);
  const band: FitBand = mustCoverage >= 70 ? 'strong' : mustCoverage >= 40 ? 'partial' : 'weak';

  const headline =
    band === 'strong'
      ? 'Strong fit. Your resume already shows most of what this job asks for.'
      : band === 'partial'
        ? 'Partial fit. Some must-haves are shown; the rest need an honest answer from you.'
        : 'Weak fit. This job asks for skills your resume does not show. Tailoring can reorder and sharpen what is true, but it cannot create experience.';

  const advice: string[] = [];
  if (band === 'weak') {
    advice.push('Answer the gaps only where you really have the experience.');
    advice.push('Consider jobs closer to what your resume shows.');
    advice.push('Add the missing skills to a learn-next list.');
  } else if (missingMustHaves.length > 0) {
    advice.push(`Answer the gaps you can honestly fill: ${missingMustHaves.slice(0, 3).join(', ')}.`);
  }
  return { band, score, mustCoverage, headline, strengths, missingMustHaves, advice };
}

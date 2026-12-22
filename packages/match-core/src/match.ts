import { canonicalKey, categoryMembers, findGroup, termsFor } from './aliases.ts';
import { conceptFor } from './concepts.ts';
import { indexResume } from './core.ts';
import type { Evidence, Grade, Hit, Requirement, ResumeLike } from './types.ts';

const RANK: Record<Grade, number> = { proven: 3, mentioned: 2, listed: 1, missing: 0 };
const WHERE_ORDER: Record<Hit['where'], number> = { bullet: 0, project_text: 1, summary: 2, skills: 3 };

function gradeOf(h: Hit): Grade {
  const g: Grade = h.where === 'bullet' ? 'proven' : h.where === 'skills' ? 'listed' : 'mentioned';
  // a loose or related match is never "proven"
  return h.weak && g === 'proven' ? 'mentioned' : g;
}

function bestGrade(hits: Hit[]): Grade {
  let best: Grade = 'missing';
  for (const h of hits) {
    const g = gradeOf(h);
    if (RANK[g] > RANK[best]) best = g;
  }
  return best;
}

// ---------- every piece of text in the resume ----------

export interface TextRef {
  where: Hit['where'];
  text: string;
  itemId?: string;
  bulletId?: string;
}

export function collectTexts(resume: ResumeLike): TextRef[] {
  const core = indexResume(resume);
  const out: TextRef[] = [];
  if (resume.summary) out.push({ where: 'summary', text: resume.summary });
  for (const skill of resume.skills) out.push({ where: 'skills', text: skill });
  for (const item of core.experience) {
    for (const b of item.bullets) out.push({ where: 'bullet', text: b.text, itemId: item.id, bulletId: b.id });
  }
  for (const item of core.projects) {
    const p = resume.projects[item.ref];
    if (p) {
      for (const t of [p.name ?? '', p.description ?? '', ...(p.tech ?? [])].filter(Boolean)) {
        out.push({ where: 'project_text', text: t, itemId: item.id });
      }
    }
    for (const b of item.bullets) out.push({ where: 'bullet', text: b.text, itemId: item.id, bulletId: b.id });
  }
  return out;
}

// ---------- "Python or Bash scripting" ----------

const GENERIC_TAIL = /\s+(?:scripting|skills?|tools?|knowledge|experience|programming|languages?)$/i;

/** The alternatives of an any-of requirement, or undefined when it is a single requirement. */
export function alternativesOf(req: Requirement): string[] | undefined {
  if (req.anyOf && req.anyOf.length >= 2) return req.anyOf;
  if (findGroup(req.name)) return undefined;
  if (!/\bor\b/i.test(req.name)) return undefined;
  const parts = req.name
    .split(/\s*,\s*(?:or\s+)?|\s+or\s+/i)
    .map((p) => p.replace(GENERIC_TAIL, '').trim())
    .filter(Boolean);
  return parts.length >= 2 ? parts : undefined;
}

// ---------- one test per requirement ----------

export interface TextMatch {
  hit: boolean;
  weak: boolean;
  via?: string;
  /** true when satisfied indirectly by a concrete tool (e.g. PostgreSQL -> SQL), excluded from skills-only hits */
  implied?: boolean;
  /** the exact words in the text that matched (used to emphasise them) */
  matched?: string[];
}

const IMPLIED_ENGINES: Record<string, string[]> = {
  sql: ['PostgreSQL', 'MySQL', 'SQLite'],
};

function matchedWords(regexes: RegExp[], text: string): string[] {
  const out: string[] = [];
  for (const r of regexes) {
    const m = text.match(r);
    if (m && m[0] && !out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

/**
 * Build the test for one requirement. It understands any-of lists, generic labels
 * ("Databases"), aliases, and related wording for ideas such as authorization.
 */
export function makeChecker(req: Requirement): (text: string) => TextMatch {
  const alternatives = alternativesOf(req);
  if (alternatives) {
    const subs = alternatives.map((a) => ({ name: a, regexes: termsFor(a).regexes }));
    return (text) => {
      const m = subs.find((s) => s.regexes.some((r) => r.test(text)));
      return m ? { hit: true, weak: false, via: m.name, matched: matchedWords(m.regexes, text) } : { hit: false, weak: false };
    };
  }

  const members = findGroup(req.name) ? undefined : categoryMembers(req.name);
  if (members) {
    const subs = members.map((m) => ({ name: m, regexes: termsFor(m).regexes }));
    return (text) => {
      const m = subs.find((s) => s.regexes.some((r) => r.test(text)));
      return m ? { hit: true, weak: false, via: m.name, matched: matchedWords(m.regexes, text) } : { hit: false, weak: false };
    };
  }

  const own = termsFor(req.name).regexes;
  const all = termsFor(req.name, req.aliases).regexes;
  const isPhrase = !findGroup(req.name);
  const concept = isPhrase ? conceptFor(req.name) : undefined;
  const impliedList = IMPLIED_ENGINES[canonicalKey(req.name)]?.map((engine) => ({
    name: engine,
    regexes: termsFor(engine).regexes,
  }));

  return (text) => {
    if (own.some((r) => r.test(text))) return { hit: true, weak: false, matched: matchedWords(own, text) };
    if (all.some((r) => r.test(text))) return { hit: true, weak: isPhrase, matched: matchedWords(all, text) };
    if (impliedList) {
      const eng = impliedList.find((e) => e.regexes.some((r) => r.test(text)));
      if (eng) {
        return {
          hit: true,
          weak: true,
          via: eng.name,
          implied: true,
          matched: matchedWords(eng.regexes, text),
        };
      }
    }
    if (concept && concept.patterns.some((p) => p.test(text))) {
      return { hit: true, weak: true, via: 'related', matched: matchedWords(concept.patterns, text) };
    }
    return { hit: false, weak: false };
  };
}

/**
 * Find every place a requirement appears and grade it:
 *   proven    used in an experience or project bullet
 *   mentioned in a project's name, description or tech list, in the summary, or only
 *             through related wording
 *   listed    only in the skills section
 *   missing   nowhere
 * Hits are sorted strongest first, so the first hit is the best proof to show.
 */
export function matchRequirement(resume: ResumeLike, req: Requirement): Evidence {
  const check = makeChecker(req);
  const hits: Hit[] = [];
  for (const t of collectTexts(resume)) {
    const m = check(t.text);
    if (!m.hit || (m.implied && t.where === 'skills')) continue;
    hits.push({
      where: t.where,
      text: t.text,
      ...(t.itemId ? { itemId: t.itemId } : {}),
      ...(t.bulletId ? { bulletId: t.bulletId } : {}),
      ...(m.weak ? { weak: true } : {}),
      ...(m.via ? { via: m.via } : {}),
      ...(m.matched && m.matched.length > 0 ? { matched: m.matched } : {}),
    });
  }
  hits.sort((a, b) => {
    const wa = a.weak ? 1 : 0;
    const wb = b.weak ? 1 : 0;
    return (
      wa - wb ||
      WHERE_ORDER[a.where] - WHERE_ORDER[b.where] ||
      (b.matched?.length ?? 0) - (a.matched?.length ?? 0)
    );
  });
  return { requirementId: req.id, grade: bestGrade(hits), hits };
}

export function matchAll(resume: ResumeLike, requirements: Requirement[]): Evidence[] {
  return requirements.map((r) => matchRequirement(resume, r));
}

/**
 * Merge duplicate requirements. Two requirements are the same when their name or
 * any alias maps to the same canonical key. Keeps the first one, upgrades it to "must"
 * if any duplicate is "must", and merges aliases and weight.
 */
export function dedupeRequirements(requirements: Requirement[]): Requirement[] {
  const groups: { keys: Set<string>; req: Requirement }[] = [];

  for (const r of requirements) {
    const keys = new Set([canonicalKey(r.name), ...(r.aliases ?? []).map(canonicalKey)]);
    const found = groups.find((g) => [...keys].some((k) => g.keys.has(k)));
    if (!found) {
      groups.push({ keys, req: { ...r, aliases: [...(r.aliases ?? [])] } });
      continue;
    }
    for (const k of keys) found.keys.add(k);
    const target = found.req;
    if (r.level === 'must') target.level = 'must';
    if (r.weight !== undefined) target.weight = Math.max(target.weight ?? 0, r.weight);
    const aliases = new Set([...(target.aliases ?? []), ...(r.aliases ?? [])]);
    if (r.name !== target.name) aliases.add(r.name);
    target.aliases = [...aliases];
  }
  return groups.map((g) => g.req);
}

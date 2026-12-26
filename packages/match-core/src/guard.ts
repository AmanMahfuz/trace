import { dictionaryTermsIn } from './aliases.ts';

export type GuardReason =
  | 'no_change'
  | 'markdown'
  | 'new_number'
  | 'new_tool'
  | 'stronger_ownership'
  | 'too_many_keywords'
  | 'length_out_of_range'
  | 'empty'
  | 'weak_opener'
  | 'ungrounded';

export interface GuardInput {
  before: string;
  after: string;
  /**
   * Terms this rewrite may surface. They must be shown by THIS item already (use
   * termsProvenInItem(resume, itemId)) or confirmed by the user for this item.
   * Never pass terms that are only proven in a different project or in the skills list.
   */
  allowedTerms?: string[];
  /** Facts the user confirmed in a gap answer; numbers and tools inside are allowed. */
  extraFacts?: string[];
  maxNewKeywords?: number;
  /** after.length / before.length must stay inside [minRatio, maxRatio] (default 0.8 to 1.3) */
  minRatio?: number;
  maxRatio?: number;
}

export interface GuardResult {
  ok: boolean;
  reasons: GuardReason[];
  details: string[];
}

const STRONG_OWNERSHIP = [
  'led', 'owned', 'owning', 'architected', 'spearheaded', 'managed', 'directed',
  'founded', 'headed', 'drove', 'pioneered',
];
const WEAK_OWNERSHIP = ['helped', 'assisted', 'supported', 'contributed', 'participated', 'worked'];

function numbersIn(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?%?\+?/g) ?? []).map((n) => n.replace(/,/g, ''));
}

function wordsIn(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/[a-z]+/g) ?? []));
}

/**
 * Checks one rewrite. Returns every violation, never throws.
 * A rewrite may only rearrange and tighten what is already known.
 */
export function checkSuggestionFacts(input: GuardInput): GuardResult {
  const {
    before,
    after,
    allowedTerms = [],
    extraFacts = [],
    maxNewKeywords = 2,
    minRatio = 0.8,
    maxRatio = 1.3,
  } = input;
  const reasons: GuardReason[] = [];
  const details: string[] = [];
  const add = (r: GuardReason, d: string) => {
    if (!reasons.includes(r)) reasons.push(r);
    details.push(d);
  };

  if (!after.trim()) {
    add('empty', 'rewrite is empty');
    return { ok: false, reasons, details };
  }

  // identical once markdown marks and spacing are ignored
  const plain = (t: string) => t.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
  if (plain(after) === plain(before)) add('no_change', 'rewrite is identical to the original');

  if (/\*\*|__|`|^#{1,6}\s/m.test(after)) add('markdown', 'rewrite contains markdown symbols');

  const known = [before, ...extraFacts].join(' \n ');

  // numbers must already exist in the original or in confirmed facts
  const knownNumbers = new Set(numbersIn(known));
  for (const n of numbersIn(after)) {
    if (!knownNumbers.has(n)) add('new_number', `number "${n}" is not in the original`);
  }

  // tools and technologies
  const beforeTerms = new Set(dictionaryTermsIn(known));
  const allowed = new Set(allowedTerms.flatMap((t) => dictionaryTermsIn(t)));
  for (const t of allowedTerms) allowed.add(t);
  const newTerms = dictionaryTermsIn(after).filter((t) => !beforeTerms.has(t));
  const unproven = newTerms.filter((t) => !allowed.has(t));
  for (const t of unproven) add('new_tool', `"${t}" is not proven for this item`);
  const surfaced = newTerms.filter((t) => allowed.has(t));
  if (surfaced.length > maxNewKeywords) {
    add('too_many_keywords', `${surfaced.length} new keywords (limit ${maxNewKeywords})`);
  }

  // ownership must not grow ("helped" -> "led")
  const wb = wordsIn(before);
  const wa = wordsIn(after);
  const hadWeak = WEAK_OWNERSHIP.some((w) => wb.has(w));
  for (const w of STRONG_OWNERSHIP) {
    if (wa.has(w) && !wb.has(w) && (hadWeak || !STRONG_OWNERSHIP.some((s) => wb.has(s)))) {
      add('stronger_ownership', `"${w}" claims more ownership than the original`);
    }
  }

  if (before.trim().length > 0) {
    const ratio = after.length / before.length;
    if (ratio < minRatio || ratio > maxRatio) {
      add('length_out_of_range', `length ratio ${ratio.toFixed(2)} is outside ${minRatio} to ${maxRatio}`);
    }
  }

  return { ok: reasons.length === 0, reasons, details };
}

export interface EnrichmentGuardInput {
  candidateLine: string;
  /** User's own raw words (project description, result, and/or tap-question answers). */
  sourceWords: string;
  /** Tools explicitly provided by the user for this project/role. */
  allowedTools?: string[];
  /** Optional original bullet when strengthening an existing line. */
  originalBullet?: string;
  /** Maximum allowed line length (default 220). */
  maxChars?: number;
}

const WEAK_OPENER_RE = /^(worked on|responsible for|helped with|assisted in)\b/i;

const GROUNDING_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'using', 'built', 'developed', 'created',
  'designed', 'implemented', 'engineered', 'made', 'app', 'project', 'system',
  'that', 'this', 'from', 'into', 'our', 'your', 'was', 'were', 'are', 'have',
  'has', 'had', 'can', 'will', 'all', 'not', 'but', 'out', 'use', 'used',
  'work', 'team', 'code',
]);

function meaningfulWords(text: string): Set<string> {
  const tokens = text.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  const out = new Set<string>();
  for (const t of tokens) {
    if (!GROUNDING_STOPWORDS.has(t)) out.add(t);
  }
  return out;
}

/**
 * Deterministic fact guard for Studio enrichment ("Describe it in your own words"
 * and "Make stronger"). Ensures every number, tool, ownership claim, and topic
 * comes strictly from the user's own words, allowed tools, or original bullet.
 */
export function checkEnrichmentFacts(input: EnrichmentGuardInput): GuardResult {
  const {
    candidateLine,
    sourceWords,
    allowedTools = [],
    originalBullet,
    maxChars = 220,
  } = input;

  const reasons: GuardReason[] = [];
  const details: string[] = [];
  const add = (r: GuardReason, d: string) => {
    if (!reasons.includes(r)) reasons.push(r);
    details.push(d);
  };

  const trimmed = candidateLine.trim();
  if (!trimmed) {
    add('empty', 'line is empty');
    return { ok: false, reasons, details };
  }

  if (/\*\*|__|`|^#{1,6}\s/m.test(trimmed)) {
    add('markdown', 'line contains markdown symbols');
  }

  if (trimmed.length > maxChars) {
    add('length_out_of_range', `length ${trimmed.length} exceeds ${maxChars} characters`);
  }

  if (WEAK_OPENER_RE.test(trimmed)) {
    add('weak_opener', 'line starts with a weak opener (e.g. Worked on / Responsible for)');
  }

  const plain = (t: string) => t.replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
  if (originalBullet && plain(trimmed) === plain(originalBullet)) {
    add('no_change', 'line is identical to the original');
  }

  const known = [sourceWords, originalBullet ?? ''].filter(Boolean).join(' \n ');

  const knownNumbers = new Set(numbersIn(known));
  for (const n of numbersIn(trimmed)) {
    if (!knownNumbers.has(n)) {
      add('new_number', `number "${n}" is not in your own words`);
    }
  }

  const knownTerms = new Set(dictionaryTermsIn(known));
  const allowed = new Set(allowedTools.flatMap((t) => dictionaryTermsIn(t)));
  for (const t of allowedTools) {
    const clean = t.trim().toLowerCase();
    if (clean) allowed.add(clean);
  }
  const newTerms = dictionaryTermsIn(trimmed).filter((t) => !knownTerms.has(t));
  for (const t of newTerms) {
    if (!allowed.has(t) && !allowed.has(t.toLowerCase())) {
      add('new_tool', `"${t}" was not mentioned in your words or tools list`);
    }
  }

  const wk = wordsIn(known);
  const wc = wordsIn(trimmed);
  const hadWeak = WEAK_OWNERSHIP.some((w) => wk.has(w));
  const hadStrong = STRONG_OWNERSHIP.some((w) => wk.has(w));
  for (const w of STRONG_OWNERSHIP) {
    if (wc.has(w) && !wk.has(w) && (hadWeak || !hadStrong)) {
      add('stronger_ownership', `"${w}" claims more ownership than your words`);
    }
  }

  // Grounding overlap: reject off-topic lines that share almost no real words with user input
  const knownMeaningful = meaningfulWords([known, ...allowedTools].join(' '));
  if (knownMeaningful.size > 0) {
    const candidateMeaningful = meaningfulWords(trimmed);
    let overlap = 0;
    for (const word of candidateMeaningful) {
      if (knownMeaningful.has(word)) overlap += 1;
    }
    const minOverlap = knownMeaningful.size <= 3 ? 1 : 2;
    if (overlap < minOverlap) {
      add('ungrounded', 'line is not grounded in what you wrote');
    }
  }

  return { ok: reasons.length === 0, reasons, details };
}

/** Alias matching Trace's enrichment guard naming. */
export const checkEnriched = checkEnrichmentFacts;

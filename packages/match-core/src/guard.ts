import { dictionaryTermsIn } from './aliases.ts';

export type GuardReason =
  | 'no_change'
  | 'markdown'
  | 'new_number'
  | 'new_tool'
  | 'stronger_ownership'
  | 'too_many_keywords'
  | 'length_out_of_range'
  | 'empty';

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

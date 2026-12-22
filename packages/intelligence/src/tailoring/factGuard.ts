export type FactGuardReason =
  | 'empty_evidence'
  | 'cross_entry_evidence'
  | 'invented_number'
  | 'invented_entity_or_tool'
  | 'no_change'
  | 'ownership_inflation'
  | 'metric_erosion'
  | 'malformed_text';

function hasUnbalancedParens(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(' || text[i] === '[' || text[i] === '{') depth++;
    else if (text[i] === ')' || text[i] === ']' || text[i] === '}') depth--;
    if (depth < 0) return true;
  }
  return depth !== 0;
}

function checkTextIntegrity(originalText: unknown, proposedText: unknown): FactGuardReason[] {
  const reasons: FactGuardReason[] = [];
  const origStr = typeof originalText === 'string' ? originalText : '';
  const propStr = typeof proposedText === 'string' ? proposedText : '';
  const origClean = origStr.replace(/\*\*/g, '');
  const propClean = propStr.replace(/\*\*/g, '');

  // Preserve verified numeric metrics (e.g. "15+", "40%", "8GB")
  const origMetrics = origClean.match(/\b\d+(?:\.\d+)?[%+]?(?:x|gb|mb|ms|k|m)?\b/gi) ?? [];
  for (const m of origMetrics) {
    const escaped = m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(propClean)) {
      reasons.push('metric_erosion');
      break;
    }
  }

  // Reject unbalanced parens, duplicate adjacent words ("project project"), double "with ... with",
  // or vague placeholders like "Personal Project"
  if (
    hasUnbalancedParens(propClean) ||
    /\b([a-z]{3,})\s+\1\b/i.test(propClean) ||
    /,\s+with\b[^.]{0,40}\bwith\b/i.test(propClean) ||
    /\bpersonal\s+project\b/i.test(propClean)
  ) {
    reasons.push('malformed_text');
  }

  return reasons;
}

export interface FactGuardResult {
  valid: boolean;
  reasons: FactGuardReason[];
}

const COMMON_SENTENCE_STARTERS = new Set([
  'achieved',
  'architected',
  'automated',
  'built',
  'collaborated',
  'created',
  'delivered',
  'designed',
  'developed',
  'drove',
  'engineered',
  'established',
  'improved',
  'implemented',
  'led',
  'managed',
  'optimized',
  'reduced',
  'refactored',
  'scaled',
  'shipped',
  'streamlined',
]);

const KNOWN_LOWERCASE_TECH_TOOLS = new Set([
  'docker',
  'kubernetes',
  'k8s',
  'redis',
  'python',
  'java',
  'golang',
  'typescript',
  'javascript',
  'react',
  'nextjs',
  'postgresql',
  'postgres',
  'mongodb',
  'mysql',
  'aws',
  'gcp',
  'azure',
  'graphql',
  'kafka',
  'terraform',
  'ansible',
  'jenkins',
  'linux',
  'nginx',
]);

function extractNumbers(text: string): string[] {
  return text.match(/\b\d+(?:\.\d+)?%?\b/g) ?? [];
}

function extractCandidateEntitiesAndTools(text: string): string[] {
  const tokens = text.match(/\b[A-Za-z][A-Za-z0-9.+#/-]*\b/g) ?? [];
  const flagged: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const lower = token.toLowerCase();
    if (i === 0 && COMMON_SENTENCE_STARTERS.has(lower)) {
      continue;
    }
    // Check capitalized words (proper nouns, titles, companies, tools) or punctuation-containing tech names
    const startsUpper = /^[A-Z]/.test(token);
    const hasTechPunct = /[+#./]/.test(token) && /[A-Za-z]/.test(token);
    const isKnownTech = KNOWN_LOWERCASE_TECH_TOOLS.has(lower);
    if (startsUpper || hasTechPunct || isKnownTech) {
      flagged.push(lower);
    }
  }

  return flagged;
}

function resolveEntryScopeText(
  sectionPath: string,
  canonicalProfile: Record<string, unknown>
): string {
  const match = sectionPath.match(/^([a-zA-Z0-9_]+)\[(\d+)\]/);
  if (match) {
    const [, sectionKey, indexStr] = match;
    const sectionVal = canonicalProfile[sectionKey];
    if (Array.isArray(sectionVal)) {
      const entry = sectionVal[Number(indexStr)];
      if (entry !== undefined) {
        return JSON.stringify(entry);
      }
      return '';
    }
  }
  return JSON.stringify(canonicalProfile);
}

function checkNumbersAndEntities(
  proposedText: string,
  allowedSourceText: string
): FactGuardReason[] {
  const reasons: FactGuardReason[] = [];
  const cleanProposed = proposedText.replace(/\*\*/g, '');
  const lowerSource = allowedSourceText.toLowerCase();

  const sourceNumbers = new Set(extractNumbers(allowedSourceText));
  for (const num of extractNumbers(cleanProposed)) {
    if (!sourceNumbers.has(num) && !lowerSource.includes(num.toLowerCase())) {
      reasons.push('invented_number');
      break;
    }
  }

  for (const entity of extractCandidateEntitiesAndTools(cleanProposed)) {
    if (!lowerSource.includes(entity)) {
      reasons.push('invented_entity_or_tool');
      break;
    }
  }

  return reasons;
}

export function validateTailoringDiff(
  diff: {
    section_path: string;
    original_text: string;
    proposed_text: string;
    canonical_evidence: string;
    target_framing_gap?: string;
  },
  canonicalProfile: Record<string, unknown>
): FactGuardResult {
  const reasons: FactGuardReason[] = [];
  const evidence = diff.canonical_evidence.trim();

  if (!evidence) {
    reasons.push('empty_evidence');
    return { valid: false, reasons };
  }

  const entryScopeText = resolveEntryScopeText(diff.section_path, canonicalProfile);
  if (!entryScopeText || !entryScopeText.toLowerCase().includes(evidence.toLowerCase())) {
    reasons.push('cross_entry_evidence');
  }

  const cleanOriginal = diff.original_text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  const cleanProposed = diff.proposed_text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  if (cleanOriginal && cleanProposed && cleanOriginal === cleanProposed) {
    reasons.push('no_change');
  }

  const passiveOriginal = /\b(helped|assisted|participated|contributed)\b/i.test(cleanOriginal);
  const inflatedProposed = /\b(led|owned|spearheaded|directed|managed)\b/i.test(cleanProposed);
  if (
    passiveOriginal &&
    inflatedProposed &&
    !/\b(led|owned|spearheaded|directed|managed)\b/i.test(`${cleanOriginal} ${evidence}`)
  ) {
    reasons.push('ownership_inflation');
  }

  const targetRoleAllowance =
    diff.section_path === 'basics.title' || diff.section_path === 'summary'
      ? ` Software Developer Targeting Seeking Hands-on ${diff.target_framing_gap ?? ''}`
      : '';
  const allowedSource = `${entryScopeText} ${diff.original_text} ${evidence}${targetRoleAllowance}`;
  reasons.push(...checkNumbersAndEntities(diff.proposed_text, allowedSource));
  reasons.push(...checkTextIntegrity(diff.original_text, diff.proposed_text));

  return {
    valid: reasons.length === 0,
    reasons: Array.from(new Set(reasons)),
  };
}

export function validateRefinedOption(
  option: { rewritten_text: string },
  originalText: string,
  techStackContext: string[] = []
): FactGuardResult {
  const allowedSource = `${originalText} ${techStackContext.join(' ')}`;
  const reasons = [
    ...checkNumbersAndEntities(option.rewritten_text, allowedSource),
    ...checkTextIntegrity(originalText, option.rewritten_text),
  ];
  return {
    valid: reasons.length === 0,
    reasons: Array.from(new Set(reasons)),
  };
}

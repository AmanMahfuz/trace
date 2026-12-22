import { z } from 'zod';

export const TranscriptTurnSchema = z.object({
  role: z.enum(['user', 'interviewer']),
  text: z.string().min(1),
  timestamp: z.string().optional(),
});

export type TranscriptTurn = z.infer<typeof TranscriptTurnSchema>;

/**
 * Minimum number of distinct substantive candidate responses required before evaluation.
 * Rationale: One candidate turn cannot demonstrate follow-up defense, tradeoff probing,
 * or gap handling. Requiring >= 2 distinct substantive turns ensures the evaluator has
 * at least an initial answer plus a follow-up/second topic response.
 */
export const MIN_SUBSTANTIVE_CANDIDATE_TURNS = 2;

/**
 * Minimum normalized character length and word count for a candidate turn to be
 * considered substantive rather than a trivial acknowledgment ("yes", "ok", "idk").
 */
export const MIN_CANDIDATE_TURN_CHARS = 20;
export const MIN_CANDIDATE_TURN_WORDS = 4;

const TRIVIAL_PLACEHOLDER_PATTERN =
  /^(?:n\/a|na|none|nothing|skip|pass|idk|i\s*don'?t\s*know|test(?:ing)?|hello|hi|hey|ok(?:ay)?|yes|no|sure|maybe|asdf+|lorem\s+ipsum|[.\-!?\s]+)$/i;

function normalizeTurnText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

export function isSubstantiveCandidateTurn(text: string): boolean {
  const normalized = normalizeTurnText(text);
  if (normalized.length < MIN_CANDIDATE_TURN_CHARS) {
    return false;
  }
  if (TRIVIAL_PLACEHOLDER_PATTERN.test(normalized)) {
    return false;
  }
  const words = normalized
    .split(' ')
    .filter((token) => /[a-z0-9]/i.test(token));
  if (words.length < MIN_CANDIDATE_TURN_WORDS) {
    return false;
  }
  return true;
}

export function parsePersistedTranscript(raw: unknown): TranscriptTurn[] {
  if (!Array.isArray(raw)) return [];
  const valid: TranscriptTurn[] = [];
  for (const item of raw) {
    const parsed = TranscriptTurnSchema.safeParse(item);
    if (parsed.success) {
      valid.push(parsed.data);
    }
  }
  return valid;
}

export interface TranscriptSufficiencyResult {
  sufficient: boolean;
  substantiveCandidateTurns: number;
  totalCandidateTurns: number;
  reason?: string;
}

export function assessTranscriptSufficiency(
  turns: TranscriptTurn[]
): TranscriptSufficiencyResult {
  const candidateTurns = turns.filter((turn) => turn.role === 'user');
  const seenNormalized = new Set<string>();

  for (const turn of candidateTurns) {
    if (!isSubstantiveCandidateTurn(turn.text)) {
      continue;
    }
    const dedupKey = normalizeTurnText(turn.text).toLowerCase();
    seenNormalized.add(dedupKey);
  }

  const substantiveCandidateTurns = seenNormalized.size;
  if (substantiveCandidateTurns < MIN_SUBSTANTIVE_CANDIDATE_TURNS) {
    return {
      sufficient: false,
      substantiveCandidateTurns,
      totalCandidateTurns: candidateTurns.length,
      reason:
        `Insufficient interview evidence: at least ${MIN_SUBSTANTIVE_CANDIDATE_TURNS} distinct substantive candidate responses ` +
        `(>= ${MIN_CANDIDATE_TURN_WORDS} words and >= ${MIN_CANDIDATE_TURN_CHARS} characters each) are required before evaluation.`,
    };
  }

  return {
    sufficient: true,
    substantiveCandidateTurns,
    totalCandidateTurns: candidateTurns.length,
  };
}

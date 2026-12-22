import { bulletIdFor, cloneCore, indexResume, rebuildResume } from './core.ts';
import type {
  ApplyResult,
  Change,
  CoreItem,
  CoreResume,
  ResumeLike,
  SkipReason,
  Suggestion,
  WordOp,
} from './types.ts';

/** Word level diff (longest common subsequence), whitespace kept as its own tokens. */
export function diffWords(before: string, after: string): WordOp[] {
  const a = before.split(/(\s+)/).filter((t) => t.length > 0);
  const b = after.split(/(\s+)/).filter((t) => t.length > 0);
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }

  const ops: WordOp[] = [];
  const push = (op: WordOp['op'], text: string) => {
    const last = ops[ops.length - 1];
    if (last && last.op === op) last.text += text;
    else ops.push({ op, text });
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push('same', a[i]!);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      push('del', a[i]!);
      i++;
    } else {
      push('add', b[j]!);
      j++;
    }
  }
  while (i < n) push('del', a[i++]!);
  while (j < m) push('add', b[j++]!);
  return ops;
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x)) && new Set(b).size === b.length;
}

function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function findItem(core: CoreResume, id: string): CoreItem | undefined {
  return core.experience.find((i) => i.id === id) ?? core.projects.find((i) => i.id === id);
}

function textFor(s: Suggestion): string | undefined {
  if (s.type !== 'rewrite_bullet' && s.type !== 'rewrite_summary') return undefined;
  return s.status === 'edited' && s.editedText ? s.editedText : s.afterText;
}

/**
 * Apply accepted (and edited) suggestions to a locked snapshot.
 *
 * - Pure: the snapshot and the suggestions are never mutated.
 * - IDs are computed once from the snapshot, so a rewrite never invalidates a reorder.
 * - A suggestion whose "before" no longer matches is skipped as stale, never forced.
 * - Applying the same suggestion twice changes nothing (reported as already_applied).
 * - Pending and rejected suggestions are ignored.
 */
export function applySuggestions<R extends ResumeLike>(
  snapshot: R,
  suggestions: Suggestion[],
): ApplyResult<R> {
  const core = cloneCore(indexResume(snapshot));
  const applied: string[] = [];
  const skipped: { id: string; reason: SkipReason }[] = [];
  const changes: Change[] = [];
  const skip = (id: string, reason: SkipReason) => skipped.push({ id, reason });

  // rewrites first, then reorders (ids come from the snapshot), then additions at the end
  const phase = (t: Suggestion['type']) => (t.startsWith('rewrite') ? 0 : t.startsWith('reorder') ? 1 : 2);
  const ordered = [...suggestions].sort((x, y) => phase(x.type) - phase(y.type));

  for (const s of ordered) {
    if (s.status !== 'accepted' && s.status !== 'edited') {
      skip(s.id, 'not_accepted');
      continue;
    }

    if (s.type === 'append_bullet') {
      const text = (s.status === 'edited' && s.editedText ? s.editedText : s.text).trim();
      const item = findItem(core, s.itemId);
      if (!item || !text) {
        skip(s.id, 'unknown_target');
        continue;
      }
      const key = text.toLowerCase().replace(/\s+/g, ' ');
      if (item.bullets.some((b) => b.text.toLowerCase().replace(/\s+/g, ' ').trim() === key)) {
        skip(s.id, 'already_applied');
        continue;
      }
      const bulletId = bulletIdFor(item.id, text);
      item.bullets.push({ id: bulletId, text });
      applied.push(s.id);
      changes.push({ suggestionId: s.id, type: 'append_bullet', itemId: item.id, bulletId, text });
    } else if (s.type === 'add_skill') {
      const skill = s.skill.trim();
      if (!skill) {
        skip(s.id, 'unknown_target');
        continue;
      }
      if (core.skills.some((x) => x.toLowerCase() === skill.toLowerCase())) {
        skip(s.id, 'already_applied');
        continue;
      }
      core.skills = [...core.skills, skill];
      applied.push(s.id);
      changes.push({ suggestionId: s.id, type: 'add_skill', skill });
    } else if (s.type === 'rewrite_bullet') {
      const after = textFor(s) as string;
      let target: { text: string } | undefined;
      for (const item of [...core.experience, ...core.projects]) {
        target = item.bullets.find((b) => b.id === s.bulletId) ?? target;
      }
      if (!target) {
        // ids come from content, so a bullet that was already rewritten has a new id:
        // treat "the result text is already in the resume" as already applied
        const present = [...core.experience, ...core.projects].some((item) =>
          item.bullets.some((b) => b.text === after),
        );
        skip(s.id, present ? 'already_applied' : 'unknown_target');
        continue;
      }
      if (target.text === after) {
        skip(s.id, 'already_applied');
        continue;
      }
      if (target.text !== s.beforeText) {
        skip(s.id, 'stale');
        continue;
      }
      const before = target.text;
      target.text = after;
      applied.push(s.id);
      changes.push({
        suggestionId: s.id,
        type: 'rewrite_bullet',
        bulletId: s.bulletId,
        before,
        after,
        words: diffWords(before, after),
      });
    } else if (s.type === 'rewrite_summary') {
      const after = textFor(s) as string;
      if (core.summary === after) {
        skip(s.id, 'already_applied');
        continue;
      }
      if (core.summary !== s.beforeText) {
        skip(s.id, 'stale');
        continue;
      }
      const before = core.summary;
      core.summary = after;
      applied.push(s.id);
      changes.push({
        suggestionId: s.id,
        type: 'rewrite_summary',
        before,
        after,
        words: diffWords(before, after),
      });
    } else if (s.type === 'reorder_bullets') {
      const item = findItem(core, s.itemId);
      if (!item) {
        skip(s.id, 'unknown_target');
        continue;
      }
      const current = item.bullets.map((b) => b.id);
      if (!sameSet(current, s.order)) {
        skip(s.id, 'stale');
        continue;
      }
      if (sameOrder(current, s.order)) {
        skip(s.id, 'already_applied');
        continue;
      }
      const byId = new Map(item.bullets.map((b) => [b.id, b]));
      item.bullets = s.order.map((id) => byId.get(id)!);
      applied.push(s.id);
      changes.push({ suggestionId: s.id, type: 'reorder_bullets', itemId: s.itemId, from: current, to: s.order });
    } else if (s.type === 'reorder_items') {
      const list = s.section === 'experience' ? core.experience : core.projects;
      const current = list.map((i) => i.id);
      if (!sameSet(current, s.order)) {
        skip(s.id, 'stale');
        continue;
      }
      if (sameOrder(current, s.order)) {
        skip(s.id, 'already_applied');
        continue;
      }
      const byId = new Map(list.map((i) => [i.id, i]));
      const next = s.order.map((id) => byId.get(id)!);
      if (s.section === 'experience') core.experience = next;
      else core.projects = next;
      applied.push(s.id);
      changes.push({ suggestionId: s.id, type: 'reorder_items', section: s.section, from: current, to: s.order });
    } else if (s.type === 'reorder_skills') {
      const current = core.skills;
      if (!sameSet(current, s.order)) {
        skip(s.id, 'stale');
        continue;
      }
      if (sameOrder(current, s.order)) {
        skip(s.id, 'already_applied');
        continue;
      }
      core.skills = [...s.order];
      applied.push(s.id);
      changes.push({ suggestionId: s.id, type: 'reorder_skills', from: current, to: s.order });
    }
  }

  return { resume: rebuildResume(snapshot, core), applied, skipped, changes };
}

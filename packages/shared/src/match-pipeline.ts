import {
  describeFit,
  indexResume as indexCoreResume,
  isSoftSkillRequirement,
  matchAll as coreMatchAll,
  planTailoring,
  scoreEvidence as coreScoreEvidence,
  triageSuggestions,
  type FitSummary,
  type Requirement as CoreRequirement,
  type ResumeLike,
  type Suggestion as CoreSuggestion,
} from '@trace/match-core';

type TriagedSuggestion = ReturnType<typeof triageSuggestions>[number];
import {
  normalizeResume,
  stripMarkdownBold,
  type ResumeDocument,
} from './resume-document';
import {
  isGenericSkillPhrase,
  normalizeSkillEntry,
  parseSkillInputText,
  SKILL_CATEGORY_KEYS,
} from './skill-catalog';

import {
  canonicalRequirementKey,
  matchRequirement,
  type RequirementGrade,
  type RequirementHit,
} from './requirement-matcher';

export type SuggestionStatus = 'pending' | 'accepted' | 'rejected' | 'edited' | 'stale';
export type SuggestionType =
  | 'surface_keyword'
  | 'sharpen'
  | 'reorder'
  | 'summary'
  | 'skills_order'
  | 'rewording'
  | 'reordering'
  | 'missing_skill'
  | 'append_bullet'
  | 'remove'
  | 'reorder_bullets'
  | 'reorder_items'
  | 'reorder_skills';

export interface PipelineSuggestion {
  id: string;
  type: SuggestionType | string;
  target: string; // item/bullet ID, entry ID, 'summary', 'skills', or legacy path ('experience[0].bullets[0]')
  beforeText: string;
  afterText: string;
  entryId?: string;
  afterBulletId?: string;
  order?: string[];
  section?: 'experience' | 'projects';
  keywords?: string[];
  reason?: string;
  status: SuggestionStatus;
}

export interface ApplySuggestionsResult {
  tailored: ResumeDocument;
  applied: string[];
  alreadyApplied: string[];
  stale: string[];
  appliedIds: string[];
  alreadyAppliedIds: string[];
  staleIds: string[];
}

function normalizeTextForComparison(text: string): string {
  return stripMarkdownBold(text)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function nextUniqueBulletId(entryId: string, text: string, existingIds: string[]): string {
  const base = `${entryId}.${hashText(normalizeTextForComparison(text).toLowerCase())}`;
  const taken = new Set(existingIds);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

function isPermutation(current: string[], next: string[]): boolean {
  if (current.length !== next.length) return false;
  const counts = new Map<string, number>();
  for (const item of current) {
    counts.set(item, (counts.get(item) ?? 0) + 1);
  }
  for (const item of next) {
    const count = counts.get(item) ?? 0;
    if (count === 0) return false;
    counts.set(item, count - 1);
  }
  return true;
}

function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function findEntryById(
  doc: ResumeDocument,
  rawEntryId: string
): { section: 'experience' | 'projects'; entryIdx: number } | null {
  const clean = rawEntryId.trim();
  if (!clean) return null;

  for (const section of ['experience', 'projects'] as const) {
    const idx = doc[section].findIndex((e) => e.id === clean);
    if (idx >= 0) return { section, entryIdx: idx };
  }

  // Legacy positional fallback: exp-0, proj-0, experience[0], projects[0]
  const synth = clean.match(/^(exp|proj)-(\d+)$/);
  if (synth) {
    const section = synth[1] === 'exp' ? 'experience' : 'projects';
    const idx = Number(synth[2]);
    if (doc[section][idx]) return { section, entryIdx: idx };
  }
  const legacy = clean.match(/^(experience|projects)\[(\d+)\]$/);
  if (legacy) {
    const section = legacy[1] as 'experience' | 'projects';
    const idx = Number(legacy[2]);
    if (doc[section][idx]) return { section, entryIdx: idx };
  }

  return null;
}

function resolveTarget(
  doc: ResumeDocument,
  target: string
):
  | { kind: 'summary' }
  | { kind: 'title' }
  | { kind: 'bullet'; section: 'experience' | 'projects'; entryIdx: number; bulletIdx: number; isAppend: boolean }
  | { kind: 'skills' }
  | null {
  const clean = target.trim();
  if (!clean) return null;
  if (clean === 'summary' || clean === 'basics.summary') return { kind: 'summary' };
  if (clean === 'basics.title' || clean === 'title' || clean === 'headline') return { kind: 'title' };
  if (clean === 'skills' || clean === 'skills[+]' || clean === 'skills.add') {
    return { kind: 'skills' };
  }

  // 1. Match by stable bullet ID (resume-document ID, match-core hash ID, or legacy 'exp-0-b-1' / 'proj-1-b-0')
  const coreIndexed = indexCoreResume(toResumeLike(doc));
  for (const section of ['experience', 'projects'] as const) {
    const entries = doc[section];
    const coreEntries = coreIndexed[section];
    for (let eIdx = 0; eIdx < entries.length; eIdx++) {
      const entry = entries[eIdx];
      const coreEntry = coreEntries[eIdx];
      const entryId = entry.id || `${section === 'experience' ? 'exp' : 'proj'}-${eIdx}`;
      const bulletIds = entry.bulletIds ?? [];
      const exactIdx = bulletIds.indexOf(clean);
      if (exactIdx >= 0) {
        return { kind: 'bullet', section, entryIdx: eIdx, bulletIdx: exactIdx, isAppend: false };
      }
      if (coreEntry) {
        const coreIdx = coreEntry.bullets.findIndex((b) => b.id === clean);
        if (coreIdx >= 0) {
          return { kind: 'bullet', section, entryIdx: eIdx, bulletIdx: coreIdx, isAppend: false };
        }
      }
      const syntheticMatch = clean.match(
        new RegExp(`^${entryId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-b-(\\d+)$`)
      );
      if (syntheticMatch) {
        const bIdx = Number(syntheticMatch[1]);
        if (bIdx >= 0 && bIdx <= entry.bullets.length) {
          return {
            kind: 'bullet',
            section,
            entryIdx: eIdx,
            bulletIdx: bIdx,
            isAppend: bIdx === entry.bullets.length,
          };
        }
      }
    }
  }

  // 2. Legacy index path ('experience[0].bullets[1]' or 'projects[0].bullets[2]')
  const legacyMatch = clean.match(/^(experience|projects)\[(\d+)\]\.bullets\[(\d+)\]$/);
  if (legacyMatch) {
    const section = legacyMatch[1] as 'experience' | 'projects';
    const eIdx = Number(legacyMatch[2]);
    const bIdx = Number(legacyMatch[3]);
    const entry = doc[section][eIdx];
    if (entry && bIdx >= 0 && bIdx <= entry.bullets.length) {
      return {
        kind: 'bullet',
        section,
        entryIdx: eIdx,
        bulletIdx: bIdx,
        isAppend: bIdx === entry.bullets.length,
      };
    }
  }

  return null;
}

/**
 * Applies accepted/edited suggestions onto a normalized snapshot by item & bullet ID.
 * If a suggestion's beforeText no longer matches the target text, it is marked stale and skipped.
 * Pure, idempotent, never mutates snapshot, never throws.
 */
export function applySuggestions(
  snapshot: ResumeDocument | Record<string, unknown>,
  suggestions: PipelineSuggestion[] = []
): ApplySuggestionsResult {
  const doc = normalizeResume(structuredClone(snapshot ?? {}));
  const applied: string[] = [];
  const alreadyApplied: string[] = [];
  const stale: string[] = [];
  const seenIds = new Set<string>();

  for (const s of suggestions) {
    if (!s || (s.status !== 'accepted' && s.status !== 'edited')) continue;
    if (seenIds.has(s.id)) {
      if (applied.includes(s.id)) {
        alreadyApplied.push(s.id);
      }
      continue;
    }
    seenIds.add(s.id);

    // Handle explicit reorder types first (they do not use beforeText/afterText)
    if (s.type === 'reorder_bullets') {
      const entryLoc = findEntryById(doc, s.entryId ?? s.target);
      const order = Array.isArray(s.order) ? s.order : [];
      if (!entryLoc || order.length === 0) {
        stale.push(s.id);
        continue;
      }
      const entry = doc[entryLoc.section][entryLoc.entryIdx];
      const currentIds = entry.bulletIds ?? [];
      if (!isPermutation(currentIds, order)) {
        stale.push(s.id);
        continue;
      }
      if (sameOrder(currentIds, order)) {
        alreadyApplied.push(s.id);
        continue;
      }
      const bulletById = new Map<string, string>();
      currentIds.forEach((id, idx) => {
        bulletById.set(id, entry.bullets[idx] ?? '');
      });
      entry.bulletIds = [...order];
      entry.bullets = order.map((id) => bulletById.get(id) ?? '');
      applied.push(s.id);
      continue;
    }

    if (s.type === 'reorder_items') {
      let order = Array.isArray(s.order) ? s.order : [];
      if (order.length === 0 && typeof s.afterText === 'string' && s.afterText.trim().startsWith('[')) {
        try {
          const parsedOrder = JSON.parse(s.afterText);
          if (Array.isArray(parsedOrder)) order = parsedOrder.map(String);
        } catch {
          // ignore malformed JSON
        }
      }
      let section: 'experience' | 'projects' | undefined = s.section;
      const coreIndexed = indexCoreResume(toResumeLike(doc));
      if (!section) {
        if (s.target === 'experience' || s.target === 'projects') {
          section = s.target;
        } else if (order.length > 0) {
          const expIds = new Set([
            ...doc.experience.map((e) => e.id),
            ...coreIndexed.experience.map((e) => e.id),
          ]);
          if (order.every((id) => expIds.has(id))) section = 'experience';
          else section = 'projects';
        }
      }
      if (!section || order.length === 0) {
        stale.push(s.id);
        continue;
      }
      const list = doc[section];
      const docIds = list.map((item) => item.id ?? '');
      const coreIds = coreIndexed[section].map((item) => item.id);
      const useCoreIds = !isPermutation(docIds, order) && isPermutation(coreIds, order);
      const currentIds = useCoreIds ? coreIds : docIds;
      if (!isPermutation(currentIds, order)) {
        stale.push(s.id);
        continue;
      }
      if (sameOrder(currentIds, order)) {
        alreadyApplied.push(s.id);
        continue;
      }
      if (section === 'experience') {
        const byId = new Map(
          doc.experience.map((item, idx) => [useCoreIds ? coreIds[idx] : (item.id ?? ''), item])
        );
        doc.experience = order.map((id) => byId.get(id)!);
      } else {
        const byId = new Map(
          doc.projects.map((item, idx) => [useCoreIds ? coreIds[idx] : (item.id ?? ''), item])
        );
        doc.projects = order.map((id) => byId.get(id)!);
      }
      applied.push(s.id);
      continue;
    }

    if (s.type === 'reorder_skills') {
      let order = Array.isArray(s.order) ? s.order : [];
      if (order.length === 0 && typeof s.afterText === 'string' && s.afterText.trim().startsWith('[')) {
        try {
          const parsedOrder = JSON.parse(s.afterText);
          if (Array.isArray(parsedOrder)) order = parsedOrder.map(String);
        } catch {
          // ignore malformed JSON
        }
      }
      if (order.length === 0 || !isPermutation(doc.skills, order)) {
        stale.push(s.id);
        continue;
      }
      if (sameOrder(doc.skills, order)) {
        alreadyApplied.push(s.id);
        continue;
      }
      doc.skills = [...order];
      applied.push(s.id);
      continue;
    }

    const isRemove = s.type === 'remove' || s.type === 'remove_bullet' || s.type === 'delete';
    const afterClean = stripMarkdownBold(s.afterText ?? '');
    if (!afterClean && !isRemove) {
      stale.push(s.id);
      continue;
    }

    // Explicit append_bullet: empty beforeText is allowed; appends at the end each time.
    if (s.type === 'append_bullet') {
      const entryLoc = findEntryById(doc, s.entryId ?? s.target);
      if (!entryLoc) {
        stale.push(s.id);
        continue;
      }
      const entry = doc[entryLoc.section][entryLoc.entryIdx];
      const entryId =
        entry.id || `${entryLoc.section === 'experience' ? 'exp' : 'proj'}-${entryLoc.entryIdx}`;
      const existingIds = entry.bulletIds ?? entry.bullets.map((_, i) => `${entryId}-b-${i}`);
      const newId = nextUniqueBulletId(entryId, afterClean, existingIds);
      entry.bullets.push(afterClean);
      entry.bulletIds = [...existingIds, newId];
      applied.push(s.id);
      continue;
    }

    // Explicit skills addition: parenthesis-aware and never admits generic JD category labels
    if (s.target === 'skills') {
      const additions = parseSkillInputText(afterClean).filter(
        (x) => !isGenericSkillPhrase(x)
      );
      const existingLower = new Set(doc.skills.map((x) => x.toLowerCase()));
      let changed = false;
      for (const skill of additions) {
        if (!existingLower.has(skill.toLowerCase())) {
          doc.skills.push(skill);
          existingLower.add(skill.toLowerCase());
          changed = true;
        }
      }
      if (changed) {
        applied.push(s.id);
      } else {
        alreadyApplied.push(s.id);
      }
      continue;
    }

    // Never overwrite when beforeText is empty (allowed for append_bullet above, and empty title/summary)
    const beforeNorm = normalizeTextForComparison(s.beforeText ?? '');
    const resolved = resolveTarget(doc, s.target);
    if (!resolved) {
      stale.push(s.id);
      continue;
    }
    if (!beforeNorm && resolved.kind !== 'title' && resolved.kind !== 'summary') {
      stale.push(s.id);
      continue;
    }

    const isLegacyNewBullet = beforeNorm === '(New verified bullet)' || beforeNorm === 'NEW';

    if (resolved.kind === 'summary') {
      const currentNorm = normalizeTextForComparison(doc.summary);
      if (currentNorm === normalizeTextForComparison(afterClean)) {
        alreadyApplied.push(s.id);
        continue;
      }
      if (currentNorm !== beforeNorm && !(currentNorm === '' && beforeNorm === '')) {
        stale.push(s.id);
        continue;
      }
      doc.summary = isRemove ? '' : afterClean;
      applied.push(s.id);
      continue;
    }

    if (resolved.kind === 'title') {
      const currentNorm = normalizeTextForComparison(doc.basics.title);
      if (currentNorm === normalizeTextForComparison(afterClean)) {
        alreadyApplied.push(s.id);
        continue;
      }
      const beforeLower = beforeNorm.toLowerCase();
      const isPlaceholderBefore =
        beforeLower === 'add headline' || beforeLower === 'untitled' || beforeLower === '';
      if (currentNorm !== beforeNorm && !(currentNorm === '' && isPlaceholderBefore)) {
        stale.push(s.id);
        continue;
      }
      doc.basics.title = isRemove ? '' : afterClean;
      applied.push(s.id);
      continue;
    }

    if (resolved.kind === 'skills') {
      const incoming = parseSkillInputText(afterClean);
      let changed = false;
      for (const skill of incoming) {
        const skillCanon = normalizeSkillEntry(skill).skill.toLowerCase();
        if (
          !doc.skills.some(
            (existing) => normalizeSkillEntry(existing).skill.toLowerCase() === skillCanon
          )
        ) {
          doc.skills.push(skill);
          changed = true;
        }
      }
      if (changed) {
        applied.push(s.id);
      } else {
        alreadyApplied.push(s.id);
      }
      continue;
    }

    if (resolved.kind === 'bullet') {
      const entry = doc[resolved.section][resolved.entryIdx];
      if (!entry) {
        stale.push(s.id);
        continue;
      }
      if (resolved.isAppend) {
        const entryId =
          entry.id || `${resolved.section === 'experience' ? 'exp' : 'proj'}-${resolved.entryIdx}`;
        const existingIds = entry.bulletIds ?? entry.bullets.map((_, i) => `${entryId}-b-${i}`);
        if (
          entry.bullets.some(
            (b) => normalizeTextForComparison(b) === normalizeTextForComparison(afterClean)
          )
        ) {
          alreadyApplied.push(s.id);
        } else {
          entry.bullets.push(afterClean);
          entry.bulletIds = [...existingIds, nextUniqueBulletId(entryId, afterClean, existingIds)];
          applied.push(s.id);
        }
        continue;
      }

      const currentBullet = entry.bullets[resolved.bulletIdx] ?? '';
      const currentNorm = normalizeTextForComparison(currentBullet);
      if (currentNorm === normalizeTextForComparison(afterClean)) {
        alreadyApplied.push(s.id);
        continue;
      }
      if (!isLegacyNewBullet && currentNorm !== beforeNorm) {
        stale.push(s.id);
        continue;
      }
      if (isRemove) {
        entry.bullets.splice(resolved.bulletIdx, 1);
        if (Array.isArray(entry.bulletIds)) {
          entry.bulletIds.splice(resolved.bulletIdx, 1);
        }
      } else {
        entry.bullets[resolved.bulletIdx] = afterClean;
      }
      applied.push(s.id);
    }
  }

  return {
    tailored: normalizeResume(doc),
    applied,
    alreadyApplied,
    stale,
    appliedIds: applied,
    alreadyAppliedIds: alreadyApplied,
    staleIds: stale,
  };
}

export interface PipelineRequirement {
  name: string;
  level?: 'must' | 'nice';
  weight?: number;
  type?: string;
  aliases?: string[];
}

export interface RequirementEvidence {
  name: string;
  level: 'must' | 'nice';
  weight: number;
  grade: RequirementGrade;
  hits: RequirementHit[];
  matchedVariants: string[];
}

/**
 * Evaluates every unique requirement against a resume using matchRequirement().
 * Merges requirements whose name or any alias maps to the same canonical key
 * and passes aliases to matchRequirement().
 */
export function matchAll(
  requirements: Array<PipelineRequirement | string>,
  resume: ResumeDocument | Record<string, unknown>
): RequirementEvidence[] {
  const doc = normalizeResume(resume);
  const groups: Array<{ keys: Set<string>; req: PipelineRequirement }> = [];

  for (const item of requirements) {
    const raw: PipelineRequirement =
      typeof item === 'string' ? { name: item, level: 'must' } : item;
    const cleanName = raw.name.trim();
    if (!cleanName) continue;

    const itemAliases = (raw.aliases ?? []).map((a) => a.trim()).filter(Boolean);
    const keys = new Set(
      [canonicalRequirementKey(cleanName), ...itemAliases.map(canonicalRequirementKey)].filter(
        Boolean
      )
    );

    const found = groups.find((g) => [...keys].some((k) => g.keys.has(k)));
    if (!found) {
      groups.push({
        keys,
        req: {
          name: cleanName,
          level: raw.level ?? 'must',
          weight: raw.weight ?? (raw.level === 'nice' ? 1 : 2),
          type: raw.type,
          aliases: itemAliases,
        },
      });
      continue;
    }

    for (const k of keys) found.keys.add(k);
    const target = found.req;
    if (raw.level === 'must' && target.level !== 'must') {
      target.level = 'must';
      target.weight = Math.max(target.weight ?? 1, raw.weight ?? 2);
    } else if (raw.weight !== undefined) {
      target.weight = Math.max(target.weight ?? 0, raw.weight);
    }
    const mergedAliases = new Set([...(target.aliases ?? []), ...itemAliases]);
    if (cleanName.toLowerCase() !== target.name.toLowerCase()) {
      mergedAliases.add(cleanName);
    }
    target.aliases = Array.from(mergedAliases);
  }

  const results: RequirementEvidence[] = [];
  for (const { req } of groups) {
    const match = matchRequirement(doc, req.name, req.aliases ?? []);
    results.push({
      name: req.name,
      level: req.level ?? 'must',
      weight: req.weight ?? (req.level === 'nice' ? 1 : 2),
      grade: match.grade,
      hits: match.hits,
      matchedVariants: match.matchedVariants,
    });
  }
  return results;
}

const GRADE_CREDIT: Record<RequirementGrade, number> = {
  Proven: 1.0,
  Mentioned: 0.7,
  'Listed only': 0.4,
  Missing: 0.0,
};

export interface EvidenceScoreBreakdown {
  percentage: number;
  earnedWeight: number;
  totalWeight: number;
  counts: Record<RequirementGrade, number>;
}

export function scoreEvidence(evidence: RequirementEvidence[]): EvidenceScoreBreakdown | null {
  if (evidence.length === 0) return null;

  const counts: Record<RequirementGrade, number> = {
    Proven: 0,
    Mentioned: 0,
    'Listed only': 0,
    Missing: 0,
  };

  let earnedWeight = 0;
  let totalWeight = 0;

  for (const item of evidence) {
    counts[item.grade] += 1;
    const w = item.weight > 0 ? item.weight : item.level === 'nice' ? 1 : 2;
    totalWeight += w;
    earnedWeight += w * GRADE_CREDIT[item.grade];
  }

  if (totalWeight <= 0) return null;

  const percentage = Math.round((earnedWeight / totalWeight) * 100);
  return {
    percentage,
    earnedWeight: Number(earnedWeight.toFixed(2)),
    totalWeight: Number(totalWeight.toFixed(2)),
    counts,
  };
}

export interface WordDiffSegment {
  text: string;
  kind: 'unchanged' | 'removed' | 'added';
}

export function computeWordDiff(before: string, after: string): WordDiffSegment[] {
  const aWords = before.trim().split(/\s+/).filter(Boolean);
  const bWords = after.trim().split(/\s+/).filter(Boolean);
  if (aWords.length === 0 && bWords.length === 0) return [];
  if (aWords.length === 0) return [{ text: bWords.join(' '), kind: 'added' }];
  if (bWords.length === 0) return [{ text: aWords.join(' '), kind: 'removed' }];

  const m = aWords.length;
  const n = bWords.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        aWords[i] === bWords[j]
          ? 1 + dp[i + 1][j + 1]
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const raw: WordDiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aWords[i] === bWords[j]) {
      raw.push({ text: aWords[i], kind: 'unchanged' });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ text: aWords[i], kind: 'removed' });
      i++;
    } else {
      raw.push({ text: bWords[j], kind: 'added' });
      j++;
    }
  }
  while (i < m) raw.push({ text: aWords[i++], kind: 'removed' });
  while (j < n) raw.push({ text: bWords[j++], kind: 'added' });

  // Merge adjacent segments of same kind
  const merged: WordDiffSegment[] = [];
  for (const seg of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === seg.kind) {
      prev.text = `${prev.text} ${seg.text}`;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

export interface ResumeDiffChange {
  targetId: string;
  section: string;
  before: string;
  after: string;
  wordDiff: WordDiffSegment[];
}

export interface ResumeDiffReport {
  changes: ResumeDiffChange[];
  newlyProven: string[];
  reorderedSections: string[];
  summaryText: string;
}

function hasSharedOrderChanged(idsA: string[], idsB: string[]): boolean {
  const setB = new Set(idsB);
  const sharedA = idsA.filter((id) => setB.has(id));
  const setA = new Set(idsA);
  const sharedB = idsB.filter((id) => setA.has(id));
  if (sharedA.length !== sharedB.length) return false;
  return sharedA.some((id, idx) => id !== sharedB[idx]);
}

export function diffResumes(
  aInput: ResumeDocument | Record<string, unknown>,
  bInput: ResumeDocument | Record<string, unknown>,
  requirements: Array<PipelineRequirement | string> = []
): ResumeDiffReport {
  const a = normalizeResume(aInput);
  const b = normalizeResume(bInput);
  const changes: ResumeDiffChange[] = [];
  const reorderedSections: string[] = [];

  if (normalizeTextForComparison(a.summary) !== normalizeTextForComparison(b.summary)) {
    changes.push({
      targetId: 'summary',
      section: 'Summary',
      before: a.summary,
      after: b.summary,
      wordDiff: computeWordDiff(a.summary, b.summary),
    });
  }

  let bulletsReordered = false;

  const diffSectionEntries = (
    sectionName: 'Experience' | 'Projects',
    listA: Array<{ id: string; bulletIds: string[]; bullets: string[]; label: string }>,
    listB: Array<{ id: string; bulletIds: string[]; bullets: string[]; label: string }>
  ) => {
    const idsA = listA.map((e) => e.id);
    const idsB = listB.map((e) => e.id);
    if (hasSharedOrderChanged(idsA, idsB)) {
      reorderedSections.push(sectionName);
    }

    const mapA = new Map(listA.map((e) => [e.id, e]));
    const mapB = new Map(listB.map((e) => [e.id, e]));
    const allEntryIds = Array.from(new Set([...idsA, ...idsB]));

    for (const entryId of allEntryIds) {
      const entryA = mapA.get(entryId);
      const entryB = mapB.get(entryId);
      const label = entryB?.label || entryA?.label || sectionName;

      const bIdsA = entryA?.bulletIds ?? [];
      const bIdsB = entryB?.bulletIds ?? [];
      if (entryA && entryB && hasSharedOrderChanged(bIdsA, bIdsB)) {
        bulletsReordered = true;
      }

      const bMapA = new Map<string, string>();
      bIdsA.forEach((id, idx) => bMapA.set(id, entryA?.bullets[idx] ?? ''));
      const bMapB = new Map<string, string>();
      bIdsB.forEach((id, idx) => bMapB.set(id, entryB?.bullets[idx] ?? ''));

      const allBulletIds = Array.from(new Set([...bIdsA, ...bIdsB]));
      for (const bId of allBulletIds) {
        const txtA = bMapA.get(bId) ?? '';
        const txtB = bMapB.get(bId) ?? '';
        if (normalizeTextForComparison(txtA) !== normalizeTextForComparison(txtB)) {
          changes.push({
            targetId: bId,
            section: label,
            before: txtA,
            after: txtB,
            wordDiff: computeWordDiff(txtA, txtB),
          });
        }
      }
    }
  };

  diffSectionEntries(
    'Experience',
    a.experience.map((e, idx) => {
      const id = e.id || `exp-${idx}`;
      return {
        id,
        bulletIds: e.bulletIds ?? e.bullets.map((_, bIdx) => `${id}-b-${bIdx}`),
        bullets: e.bullets,
        label: [e.role, e.company].filter(Boolean).join(' — ') || 'Experience',
      };
    }),
    b.experience.map((e, idx) => {
      const id = e.id || `exp-${idx}`;
      return {
        id,
        bulletIds: e.bulletIds ?? e.bullets.map((_, bIdx) => `${id}-b-${bIdx}`),
        bullets: e.bullets,
        label: [e.role, e.company].filter(Boolean).join(' — ') || 'Experience',
      };
    })
  );

  diffSectionEntries(
    'Projects',
    a.projects.map((p, idx) => {
      const id = p.id || `proj-${idx}`;
      return {
        id,
        bulletIds: p.bulletIds ?? p.bullets.map((_, bIdx) => `${id}-b-${bIdx}`),
        bullets: p.bullets,
        label: p.name || 'Project',
      };
    }),
    b.projects.map((p, idx) => {
      const id = p.id || `proj-${idx}`;
      return {
        id,
        bulletIds: p.bulletIds ?? p.bullets.map((_, bIdx) => `${id}-b-${bIdx}`),
        bullets: p.bullets,
        label: p.name || 'Project',
      };
    })
  );

  if (bulletsReordered) {
    reorderedSections.push('Bullets');
  }
  if (a.skills.join('|') !== b.skills.join('|')) {
    reorderedSections.push('Skills');
  }

  let newlyProven: string[] = [];
  if (requirements.length > 0) {
    const evA = matchAll(requirements, a);
    const evB = matchAll(requirements, b);
    const gradeA = new Map(evA.map((e) => [e.name.toLowerCase(), e.grade]));
    newlyProven = evB
      .filter((e) => e.grade === 'Proven' && gradeA.get(e.name.toLowerCase()) !== 'Proven')
      .map((e) => e.name);
  }

  const parts: string[] = [];
  if (changes.length > 0) {
    parts.push(`${changes.length} ${changes.length === 1 ? 'line' : 'lines'} updated`);
  }
  if (newlyProven.length > 0) {
    parts.push(`${newlyProven.length} keyword${newlyProven.length === 1 ? '' : 's'} now proven`);
  }
  if (reorderedSections.length > 0) {
    parts.push(`${reorderedSections.join(', ')} updated`);
  }

  return {
    changes,
    newlyProven,
    reorderedSections,
    summaryText: parts.join(', ') || 'No differences',
  };
}

export interface GapAnalysisCoverageShape {
  matched_required?: string[];
  matched_preferred?: string[];
  matched_skills?: string[];
  framing_gaps?: string[];
  weak_skills?: string[];
  true_gaps?: string[];
  missing_skills?: string[];
  unaddressable_true_gaps?: string[];
}

export interface SavedDiffCoverageInput {
  id: string;
  section_path?: string | null;
  diff_type?: string | null;
  original_text?: string | null;
  proposed_text?: string | null;
  suggested_text?: string | null;
  reasoning?: string | null;
  rationale?: string | null;
  approval_status?: string | null;
  status?: string | null;
  hallucination_flag?: boolean | null;
}

export interface ApplicationCoverageResult {
  baselineCoverage: number | null;
  currentCoverage: number | null;
  requirements: string[];
  tailoredResume: ResumeDocument;
}

export function extractCoverageRequirements(
  gapAnalysis?: GapAnalysisCoverageShape | Record<string, unknown> | null,
  parsedJd?: { required_skills?: string[]; preferred_skills?: string[] } | Record<string, unknown> | null
): string[] {
  const gap = (gapAnalysis ?? {}) as GapAnalysisCoverageShape;
  const matched = Array.isArray(gap.matched_required)
    ? gap.matched_required
    : Array.isArray(gap.matched_skills)
      ? gap.matched_skills
      : [];
  const weak = Array.isArray(gap.framing_gaps)
    ? gap.framing_gaps
    : Array.isArray(gap.weak_skills)
      ? gap.weak_skills
      : [];
  const missing = Array.isArray(gap.true_gaps)
    ? gap.true_gaps
    : Array.isArray(gap.missing_skills)
      ? gap.missing_skills
      : [];

  const combined = Array.from(
    new Set([...matched, ...weak, ...missing].filter((s) => Boolean(s) && !isSoftSkillRequirement(String(s))))
  );
  if (combined.length > 0) return combined;

  const jd = (parsedJd ?? {}) as { required_skills?: string[]; preferred_skills?: string[] };
  return Array.from(
    new Set(
      [...(jd.required_skills ?? []), ...(jd.preferred_skills ?? [])].filter(
        (s) => Boolean(s) && !isSoftSkillRequirement(String(s))
      )
    )
  );
}

/**
 * Single source of truth for application keyword coverage.
 * Computes both baseline (from locked snapshot) and current (after accepted suggestions)
 * using matchAll() + scoreEvidence().
 */
export function toResumeLike(doc: ResumeDocument): ResumeLike {
  return {
    summary: doc.summary,
    skills: doc.skills,
    experience: doc.experience.map((e) => ({
      role: e.role,
      company: e.company,
      dates: e.dates,
      bullets: e.bullets,
    })),
    projects: doc.projects.map((p) => ({
      name: p.name,
      description: p.description,
      tech: p.tech,
      dates: p.dates,
      bullets: p.bullets,
    })),
  };
}

/**
 * Split comma + "and" compound skill lists (e.g. "Next.js, TypeScript, and Git")
 * into atomic requirements while preserving "or" alternatives ("Python or Bash")
 * and parenthetical qualifiers ("Supabase (Auth, RLS)").
 */
const BARE_MODIFIER_RE =
  /^(?:(?:strong|clear|effective|excellent|good)\s+)?(?:written|verbal|oral|spoken|strong|clear|effective|excellent|good|interpersonal|cross[- ]functional|analytical|critical)$/i;

function splitCompoundRequirement(raw: string): string[] {
  const clean = raw.trim().replace(/[.;]+$/, '');
  if (!clean) return [];
  // Filter whole soft-skill phrases BEFORE splitting on "and" (prevents "written and verbal communication" -> "written")
  if (isSoftSkillRequirement(clean)) return [];
  // Keep "or" alternatives intact unless there's also a clear comma+and list
  if (/\s+or\s+/i.test(clean) && !/,\s*and\s+/i.test(clean)) return [clean];
  // Keep parenthesized groups intact
  if (/[()]/.test(clean)) return [clean];
  if (!clean.includes(',') && !/\s+and\s+/i.test(clean)) return [clean];

  const parts = clean
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
    .map((p) => p.replace(/^(and|or)\s+/i, '').trim())
    .filter((p) => p.length > 0 && p.length <= 48);

  // Only split when every piece looks like a short atomic skill (never split bare adjective modifiers like "written")
  if (
    parts.length < 2 ||
    parts.some((p) => p.split(/\s+/).length > 5 || BARE_MODIFIER_RE.test(p))
  ) {
    return isSoftSkillRequirement(clean) ? [] : [clean];
  }
  return parts.filter((p) => !isSoftSkillRequirement(p));
}

export function extractMatchCoreRequirements(
  parsedJd?: Record<string, unknown> | null,
  gapAnalysis?: GapAnalysisCoverageShape | Record<string, unknown> | null
): CoreRequirement[] {
  const jd = (parsedJd ?? {}) as {
    requirements?: Array<{
      id?: string;
      name?: string;
      level?: 'must' | 'nice';
      aliases?: string[];
    }>;
    required_skills?: string[];
    preferred_skills?: string[];
  };

  if (Array.isArray(jd.requirements) && jd.requirements.length > 0) {
    const out: CoreRequirement[] = [];
    const seen = new Set<string>();
    for (let idx = 0; idx < jd.requirements.length; idx++) {
      const r = jd.requirements[idx];
      if (!r?.name?.trim()) continue;
      const pieces = splitCompoundRequirement(r.name);
      for (const piece of pieces) {
        if (isSoftSkillRequirement(piece)) continue;
        const key = piece.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: pieces.length === 1 && r.id?.trim() ? r.id.trim() : `req_${out.length}`,
          name: piece,
          level: r.level === 'nice' ? 'nice' : 'must',
          ...(pieces.length === 1 && Array.isArray(r.aliases) && r.aliases.length > 0
            ? { aliases: r.aliases }
            : {}),
        });
      }
    }
    return out;
  }

  const reqSkills = Array.isArray(jd.required_skills) ? jd.required_skills : [];
  const prefSkills = Array.isArray(jd.preferred_skills) ? jd.preferred_skills : [];
  if (reqSkills.length > 0 || prefSkills.length > 0) {
    const out: CoreRequirement[] = [];
    const seen = new Set<string>();
    for (const s of reqSkills) {
      for (const piece of splitCompoundRequirement(s)) {
        const key = piece.toLowerCase();
        if (!piece || isSoftSkillRequirement(piece) || seen.has(key)) continue;
        seen.add(key);
        out.push({ id: `req_${out.length}`, name: piece, level: 'must' });
      }
    }
    for (const s of prefSkills) {
      for (const piece of splitCompoundRequirement(s)) {
        const key = piece.toLowerCase();
        if (!piece || isSoftSkillRequirement(piece) || seen.has(key)) continue;
        seen.add(key);
        out.push({ id: `req_${out.length}`, name: piece, level: 'nice' });
      }
    }
    return out;
  }

  return extractCoverageRequirements(gapAnalysis, parsedJd).map((name, idx) => ({
    id: `req_${idx}`,
    name,
    level: 'must' as const,
  }));
}

export interface PlannedApplicationTailoring {
  requirements: CoreRequirement[];
  score: number;
  fit: FitSummary;
  suggestions: TriagedSuggestion[];
  emphasis: Record<string, string[]>;
  summaryFacts: string[];
  trimCandidates: { bulletId: string; text: string }[];
  dbDiffs: Array<{
    section_path: string;
    original_text: string;
    proposed_text: string;
    reasoning: string;
    hallucination_flag: boolean;
    approval_status: 'pending';
  }>;
}

function mapCoreSuggestionToDbDiff(t: TriagedSuggestion): {
  section_path: string;
  original_text: string;
  proposed_text: string;
  reasoning: string;
  hallucination_flag: boolean;
  approval_status: 'pending';
} {
  const s: CoreSuggestion = t.suggestion;
  const verdictTag = `[${t.verdict}]`;
  const reason = s.reason ? `${verdictTag} ${s.reason}` : verdictTag;
  const hallucinationFlag = t.verdict === 'reject';

  if (s.type === 'rewrite_bullet') {
    return {
      section_path: s.bulletId,
      original_text: s.beforeText,
      proposed_text: s.afterText,
      reasoning: reason,
      hallucination_flag: hallucinationFlag,
      approval_status: 'pending',
    };
  }
  if (s.type === 'reorder_items') {
    return {
      section_path: s.section,
      original_text: `Original ${s.section} order`,
      proposed_text: JSON.stringify(s.order),
      reasoning: `${reason} (reorder_${s.section})`,
      hallucination_flag: hallucinationFlag,
      approval_status: 'pending',
    };
  }
  if (s.type === 'reorder_skills') {
    return {
      section_path: 'skills',
      original_text: 'Original skill order',
      proposed_text: JSON.stringify(s.order),
      reasoning: `${reason} (reorder_skills)`,
      hallucination_flag: hallucinationFlag,
      approval_status: 'pending',
    };
  }
  if (s.type === 'reorder_bullets') {
    return {
      section_path: s.itemId,
      original_text: 'Original bullet order',
      proposed_text: JSON.stringify(s.order),
      reasoning: `${reason} (reorder_bullets)`,
      hallucination_flag: hallucinationFlag,
      approval_status: 'pending',
    };
  }
  return {
    section_path: s.id,
    original_text: '',
    proposed_text: JSON.stringify(s),
    reasoning: reason,
    hallucination_flag: hallucinationFlag,
    approval_status: 'pending',
  };
}

/**
 * Deterministic match-core planner for Step 2:
 * Computes requirements, score, fit, triaged suggestions, emphasis, summaryFacts, and trimCandidates.
 */
export function planApplicationTailoring(
  snapshot: unknown,
  parsedJd?: Record<string, unknown> | null,
  gapAnalysis?: GapAnalysisCoverageShape | Record<string, unknown> | null
): PlannedApplicationTailoring {
  const doc = normalizeResume(snapshot ?? {});
  const resumeLike = toResumeLike(doc);
  const requirements = extractMatchCoreRequirements(parsedJd, gapAnalysis);
  const evidence = coreMatchAll(resumeLike, requirements);
  const scoreRes = coreScoreEvidence(requirements, evidence);
  const fit = describeFit(resumeLike, requirements);
  const plan = planTailoring(resumeLike, requirements);
  const triaged = triageSuggestions(resumeLike, plan.suggestions);
  const dbDiffs = triaged
    .filter((t) => t.verdict !== 'reject')
    .map(mapCoreSuggestionToDbDiff);

  return {
    requirements,
    score: scoreRes.score,
    fit,
    suggestions: triaged,
    emphasis: plan.emphasis,
    summaryFacts: plan.summaryFacts,
    trimCandidates: plan.trimCandidates,
    dbDiffs,
  };
}

/**
 * Single source of truth for application keyword coverage.
 * Uses @trace/match-core when structured JD requirements are present, and
 * falls back to matchAll() + scoreEvidence() for legacy snapshots.
 */
export function computeApplicationCoverage(input: {
  snapshot: unknown;
  gapAnalysis?: GapAnalysisCoverageShape | Record<string, unknown> | null;
  parsedJd?: { required_skills?: string[]; preferred_skills?: string[] } | Record<string, unknown> | null;
  suggestions?: SavedDiffCoverageInput[] | null;
}): ApplicationCoverageResult {
  const baseResume = normalizeResume(input.snapshot ?? {});
  const requirements = extractCoverageRequirements(input.gapAnalysis, input.parsedJd);

  const pipelineSuggestions: PipelineSuggestion[] = (input.suggestions ?? [])
    .filter((d) => !d.hallucination_flag)
    .map((d) => {
      const rawStatus = d.approval_status ?? d.status;
      const status: SuggestionStatus =
        rawStatus === 'accepted' || rawStatus === 'rejected' || rawStatus === 'edited'
          ? rawStatus
          : 'pending';
      const reasoning = d.reasoning ?? d.rationale ?? undefined;
      const isMissingSkill =
        d.diff_type === 'missing_skill' ||
        d.original_text === '(New verified bullet)' ||
        Boolean(reasoning?.startsWith('Candidate-verified evidence for '));
      const isRemove =
        (d.proposed_text ?? d.suggested_text ?? '') === '' && Boolean(d.original_text);
      const isReorderSkills =
        d.section_path === 'skills' || Boolean(reasoning?.includes('reorder_skills'));
      const isReorderItems =
        d.section_path === 'projects' ||
        d.section_path === 'experience' ||
        Boolean(reasoning?.includes('reorder_projects')) ||
        Boolean(reasoning?.includes('reorder_experience'));
      return {
        id: d.id,
        type: isRemove
          ? 'remove'
          : isMissingSkill
            ? 'missing_skill'
            : isReorderSkills
              ? 'reorder_skills'
              : isReorderItems
                ? 'reorder_items'
                : (d.diff_type as SuggestionType) || 'rewording',
        target: d.section_path ?? 'experience[0].bullets[0]',
        beforeText: d.original_text ?? '',
        afterText: d.proposed_text ?? d.suggested_text ?? '',
        reason: reasoning,
        status,
      };
    });

  const tailoredResume = applyAcceptedTailoring(baseResume, pipelineSuggestions).tailored;

  const coreReqs = extractMatchCoreRequirements(input.parsedJd, input.gapAnalysis);
  if (coreReqs.length > 0) {
    const baseScore = coreScoreEvidence(coreReqs, coreMatchAll(toResumeLike(baseResume), coreReqs)).score;
    const currScore = coreScoreEvidence(coreReqs, coreMatchAll(toResumeLike(tailoredResume), coreReqs)).score;
    return {
      baselineCoverage: baseScore,
      currentCoverage: currScore,
      requirements: coreReqs.map((r) => r.name),
      tailoredResume,
    };
  }

  const baseline = scoreEvidence(matchAll(requirements, baseResume));
  const current = scoreEvidence(matchAll(requirements, tailoredResume));

  return {
    baselineCoverage: baseline?.percentage ?? null,
    currentCoverage: current?.percentage ?? baseline?.percentage ?? null,
    requirements,
    tailoredResume,
  };
}

export interface ReorderPlan {
  experience?: string[];
  projects?: string[];
  skills?: string[];
  bullets?: Record<string, string[]>;
}

/**
 * Normalizes a saved DB `resume_diffs` row into a `PipelineSuggestion` so preview,
 * save-resume, and PDF export all interpret diff types identically.
 */
export function mapSavedDiffToPipelineSuggestion(
  d: SavedDiffCoverageInput
): PipelineSuggestion {
  const rawStatus = d.approval_status ?? d.status;
  const status: SuggestionStatus =
    rawStatus === 'accepted' || rawStatus === 'rejected' || rawStatus === 'edited'
      ? rawStatus
      : 'pending';
  const reasoning = d.reasoning ?? d.rationale ?? undefined;
  const sectionPath = (d.section_path ?? '').trim();
  const afterText = d.proposed_text ?? d.suggested_text ?? '';
  const beforeText = d.original_text ?? '';

  const isMissingSkill =
    d.diff_type === 'missing_skill' ||
    beforeText === '(New verified bullet)' ||
    Boolean(reasoning?.startsWith('Candidate-verified evidence for '));
  const isRemove = afterText === '' && Boolean(beforeText);
  const isReorderSkills =
    sectionPath === 'skills' &&
    (afterText.trim().startsWith('[') || Boolean(reasoning?.includes('reorder_skills')));
  const isReorderItems =
    (sectionPath === 'projects' || sectionPath === 'experience') &&
    (afterText.trim().startsWith('[') ||
      Boolean(reasoning?.includes('reorder_projects')) ||
      Boolean(reasoning?.includes('reorder_experience')));
  const isReorderBullets = Boolean(reasoning?.includes('reorder_bullets')) && afterText.trim().startsWith('[');
  const isAppendBullet = d.diff_type === 'append_bullet';
  const isTitle = sectionPath === 'basics.title' || sectionPath === 'title' || sectionPath === 'headline';
  const isSummary = sectionPath === 'summary' || sectionPath === 'basics.summary';

  const type: SuggestionType | string = isRemove
    ? 'remove'
    : isAppendBullet
      ? 'append_bullet'
      : isMissingSkill
        ? 'missing_skill'
        : isReorderSkills
          ? 'reorder_skills'
          : isReorderItems
            ? 'reorder_items'
            : isReorderBullets
              ? 'reorder_bullets'
              : isTitle
                ? 'headline'
                : isSummary
                  ? 'summary'
                  : (d.diff_type as SuggestionType) || 'rewording';

  let order: string[] | undefined;
  if ((isReorderSkills || isReorderItems || isReorderBullets) && afterText.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(afterText);
      if (Array.isArray(parsed)) order = parsed.map(String);
    } catch {
      // ignore malformed JSON
    }
  }

  return {
    id: d.id,
    type,
    target: sectionPath || 'experience[0].bullets[0]',
    beforeText,
    afterText,
    ...(order ? { order } : {}),
    ...(isReorderItems && (sectionPath === 'projects' || sectionPath === 'experience')
      ? { section: sectionPath }
      : {}),
    ...(isReorderBullets ? { entryId: sectionPath } : {}),
    reason: reasoning,
    status,
  };
}

/**
 * Single canonical tailoring applier used by:
 * 1. /prep/[id] live A4 preview (PrepReviewClient.tsx)
 * 2. POST /api/applications/[id]/save-resume
 * 3. GET /api/export/[applicationId]
 *
 * Pure, immutable, idempotent, and handles rewrites, headline/summary updates,
 * reorder plans, and application-scoped hidden/trimmed skills.
 */
export function applyAcceptedTailoring(
  snapshot: ResumeDocument | Record<string, unknown>,
  acceptedDiffs: Array<SavedDiffCoverageInput | PipelineSuggestion> = [],
  reorderPlan?: ReorderPlan | null,
  hiddenSkillIds: string[] = []
): ApplySuggestionsResult {
  const normalizedSnapshot = normalizeResume(structuredClone(snapshot ?? {}));

  const pipelineSuggestions: PipelineSuggestion[] = acceptedDiffs
    .filter((item) => {
      if ('hallucination_flag' in item && item.hallucination_flag) return false;
      const st =
        'approval_status' in item
          ? item.approval_status ?? item.status
          : item.status;
      return st === 'accepted' || st === 'edited';
    })
    .map((item) => {
      if ('target' in item && 'beforeText' in item && 'afterText' in item) {
        return item as PipelineSuggestion;
      }
      return mapSavedDiffToPipelineSuggestion(item as SavedDiffCoverageInput);
    });

  // Apply content diffs (rewrites, appends, deletes) BEFORE reorders so base-indexed
  // section paths (e.g. projects[1].bullets[1]) always land on the exact right item.
  const isReorderType = (t: PipelineSuggestion['type']) =>
    t === 'reorder_items' || t === 'reorder_bullets' || t === 'reorder_skills';
  const orderedSuggestions = [
    ...pipelineSuggestions.filter((s) => !isReorderType(s.type)),
    ...pipelineSuggestions.filter((s) => isReorderType(s.type)),
  ];

  // Apply explicit accepted diffs first (always against the locked snapshot)
  const result = applySuggestions(normalizedSnapshot, orderedSuggestions);
  const tailored = result.tailored;

  // Apply optional deterministic reorderPlan only when explicit reorder diffs did not override it
  if (reorderPlan) {
    const coreIndexed = indexCoreResume(toResumeLike(tailored));
    if (reorderPlan.projects?.length) {
      const docIds = tailored.projects.map((p) => p.id ?? '');
      const coreIds = coreIndexed.projects.map((p) => p.id);
      if (isPermutation(docIds, reorderPlan.projects)) {
        const byId = new Map(tailored.projects.map((p) => [p.id ?? '', p]));
        tailored.projects = reorderPlan.projects.map((id) => byId.get(id)!);
      } else if (isPermutation(coreIds, reorderPlan.projects)) {
        const byId = new Map(tailored.projects.map((p, idx) => [coreIds[idx], p]));
        tailored.projects = reorderPlan.projects.map((id) => byId.get(id)!);
      }
    }
    if (reorderPlan.experience?.length) {
      const docIds = tailored.experience.map((e) => e.id ?? '');
      const coreIds = coreIndexed.experience.map((e) => e.id);
      if (isPermutation(docIds, reorderPlan.experience)) {
        const byId = new Map(tailored.experience.map((e) => [e.id ?? '', e]));
        tailored.experience = reorderPlan.experience.map((id) => byId.get(id)!);
      } else if (isPermutation(coreIds, reorderPlan.experience)) {
        const byId = new Map(tailored.experience.map((e, idx) => [coreIds[idx], e]));
        tailored.experience = reorderPlan.experience.map((id) => byId.get(id)!);
      }
    }
    if (reorderPlan.skills?.length && isPermutation(tailored.skills, reorderPlan.skills)) {
      tailored.skills = [...reorderPlan.skills];
    }
    if (reorderPlan.bullets) {
      for (const [entryId, order] of Object.entries(reorderPlan.bullets)) {
        const loc = findEntryById(tailored, entryId);
        if (!loc) continue;
        const entry = tailored[loc.section][loc.entryIdx];
        const currentIds = entry.bulletIds ?? [];
        if (isPermutation(currentIds, order)) {
          const byId = new Map(currentIds.map((id, i) => [id, entry.bullets[i] ?? '']));
          entry.bulletIds = [...order];
          entry.bullets = order.map((id) => byId.get(id) ?? '');
        }
      }
    }
  }

  // Merge confirmed gap-evidence skills into tailored.skills and tailored.skillGroups
  // (runs after reorderPlan so permutation checks pass, and before hiddenSkillIds so hides work)
  for (const s of orderedSuggestions) {
    const isGapEvidence =
      s.type === 'missing_skill' ||
      /^Candidate-verified evidence for\s+(.+)$/i.test(s.reason ?? '');
    if (!isGapEvidence) continue;
    const rawConfirmed = (s.reason ?? '')
      .match(/^Candidate-verified evidence for\s+(.+?)\.?$/i)?.[1]
      ?.trim();
    if (!rawConfirmed || isGenericSkillPhrase(rawConfirmed) || isSoftSkillRequirement(rawConfirmed)) {
      continue;
    }
    const { skill: canonicalSkill, category } = normalizeSkillEntry(rawConfirmed);
    const canonLower = canonicalSkill.toLowerCase();
    const alreadyPresent = tailored.skills.some((existing) => {
      const exTrim = existing.trim().toLowerCase();
      if (exTrim === canonLower) return true;
      return normalizeSkillEntry(existing).skill.toLowerCase() === canonLower;
    });
    if (!alreadyPresent) {
      tailored.skills.push(canonicalSkill);
    }
    if (tailored.skillGroups) {
      const bucket = tailored.skillGroups[category] ?? [];
      const inBucket = bucket.some((existing) => {
        const exTrim = existing.trim().toLowerCase();
        if (exTrim === canonLower) return true;
        return normalizeSkillEntry(existing).skill.toLowerCase() === canonLower;
      });
      if (!inBucket) {
        tailored.skillGroups[category] = [...bucket, canonicalSkill];
      }
    }
  }

  // Apply application-scoped hidden/trimmed skills (never mutates MASTER)
  if (hiddenSkillIds.length > 0) {
    const hiddenLower = new Set(hiddenSkillIds.map((s) => s.trim().toLowerCase()).filter(Boolean));
    const keepSkill = (skill: string, idx?: number) => {
      const byName = hiddenLower.has(skill.trim().toLowerCase());
      const byCanon = hiddenLower.has(normalizeSkillEntry(skill).skill.toLowerCase());
      const byId = idx !== undefined && hiddenLower.has(`skill-${idx}`);
      return !byName && !byCanon && !byId;
    };
    const removedNames = new Set<string>();
    tailored.skills = tailored.skills.filter((skill, idx) => {
      const keep = keepSkill(skill, idx);
      if (!keep) removedNames.add(skill.trim().toLowerCase());
      return keep;
    });
    if (tailored.skillGroups) {
      SKILL_CATEGORY_KEYS.forEach((cat) => {
        tailored.skillGroups[cat] = (tailored.skillGroups[cat] ?? []).filter(
          (s) => keepSkill(s) && !removedNames.has(s.trim().toLowerCase())
        );
      });
    }
  }

  return {
    ...result,
    tailored: normalizeResume(tailored),
  };
}

/**
 * Deterministically reorders projects and skills so the highest-overlap items
 * for the target JD appear first, without modifying any facts or bullets.
 */
export function reorderResumeForJd(
  snapshot: ResumeDocument | Record<string, unknown>,
  requirements: Array<PipelineRequirement | string> = []
): ResumeDocument {
  const doc = normalizeResume(structuredClone(snapshot ?? {}));
  if (requirements.length === 0) return doc;

  const normalizedReqs = requirements
    .map((r) =>
      typeof r === 'string'
        ? { name: r.trim(), weight: 3, aliases: [] as string[] }
        : {
            name: r.name.trim(),
            weight: r.level === 'nice' ? 1 : 3,
            aliases: r.aliases ?? [],
          }
    )
    .filter((r) => r.name);

  if (normalizedReqs.length === 0) return doc;

  const matchesReq = (text: string, req: { name: string; aliases: string[] }): boolean => {
    const terms = [req.name, ...req.aliases].filter(Boolean);
    const lower = text.toLowerCase();
    return terms.some((t) => lower.includes(t.toLowerCase()));
  };

  if (doc.projects.length > 1) {
    const scoredProjects = doc.projects.map((proj, idx) => {
      const corpus = [proj.name, proj.role, proj.description, ...proj.tech, ...proj.bullets].join(' ');
      let score = 0;
      for (const req of normalizedReqs) {
        if (matchesReq(corpus, req)) score += req.weight;
      }
      return { proj, idx, score };
    });
    scoredProjects.sort((a, b) => b.score - a.score || a.idx - b.idx);
    doc.projects = scoredProjects.map((x) => x.proj);
  }

  if (doc.skills.length > 1) {
    const scoredSkills = doc.skills.map((skill, idx) => {
      let score = 0;
      for (const req of normalizedReqs) {
        if (matchesReq(skill, req)) score += req.weight;
      }
      return { skill, idx, score };
    });
    scoredSkills.sort((a, b) => b.score - a.score || a.idx - b.idx);
    doc.skills = scoredSkills.map((x) => x.skill);
  }

  return doc;
}

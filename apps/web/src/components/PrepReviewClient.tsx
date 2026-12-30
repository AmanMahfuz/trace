'use client';

import Link from 'next/link';
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';

const emptySubscribe = () => () => {};
import { createClient } from '@/lib/supabase/client';
import { fitResumeToPages } from '@trace/pdf';
import { Field, Select, Textarea, TextInput } from '@/components/ui/FormControls';
import {
  applyAcceptedTailoring,
  buildPlainAtsText,
  buildSaferTruthAlternative,
  computeApplicationCoverage,
  computeWordDiff,
  diffResumes,
  extractMatchCoreRequirements,
  matchAll,
  matchRequirement,
  normalizeResume,
  scoreEvidence,
  type PipelineSuggestion,
  type TruthAlternative,
  type WordDiffSegment,
} from '@/lib/schemas';
import {
  InteractiveA4Preview,
  renderRichTailoredText,
  type PreviewDoubleClickTarget,
} from '@/components/InteractiveA4Preview';
import { TailoredCanvas, type InlinePendingSuggestion } from '@/components/TailoredCanvas';
import { GapDrawer } from '@/components/GapDrawer';
import { RejectionAutopsyModal } from '@/components/RejectionAutopsyModal';
import {
  checkResumeTruth,
  checkSuggestionFacts,
  checkTailoringTruth,
  checkTitleTruth,
  describeFit,
  dictionaryTermsIn,
  gapBulletOptions,
  groupGaps,
  indexResume,
  isSoftSkillRequirement,
  matchAll as coreMatchAll,
  planTailoring,
  shortName,
  suggestPlacements,
  USE_KINDS,
  validateBrainDump,
  type BrainDumpClaim,
  type ResumeLike,
  type UseKind,
} from '@trace/match-core';

function toMatchCoreResume(doc: ReturnType<typeof normalizeResume>): ResumeLike {
  return {
    summary: doc.summary || '',
    skills: doc.skills,
    experience: doc.experience.map((e) => ({
      id: e.id,
      role: e.role,
      company: e.company,
      dates: e.dates,
      bullets: e.bullets,
    })),
    projects: doc.projects.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      tech: p.tech,
      bullets: p.bullets,
    })),
  };
}

export interface DiffRow {
  id: string;
  section_path: string;
  original_text: string;
  suggested_text: string;
  rationale: string | null;
  diff_type: string | null;
  status: 'pending' | 'accepted' | 'rejected';
}

/**
 * Returns IDs of pending diffs eligible for "Apply all" — strictly rewording
 * and reordering diffs backed by the resume, never missing_skill entries.
 */
export function getSafeApplyAllIds(diffs: DiffRow[]): string[] {
  return diffs
    .filter(
      (d) =>
        d.status === 'pending' &&
        !d.rationale?.startsWith('[review]') &&
        !d.rationale?.startsWith('[reject]') &&
        (d.diff_type === 'rewording' ||
          d.diff_type === 'reordering' ||
          d.diff_type === 'reorder_skills' ||
          d.diff_type === 'reorder_items' ||
          !d.diff_type)
    )
    .map((d) => d.id);
}

export interface PrepReviewProps {
  applicationId: string;
  userId: string;
  companyName: string;
  roleTitle: string;
  eligible: boolean;
  matchedSkills: string[];
  missingSkills: string[];
  weakSkills: string[];
  initialDiffs: DiffRow[];
  baseResume?: Record<string, unknown>;
  baseResumeId?: string;
  parsedJd?: Record<string, unknown>;
  initialHiddenSkills?: string[];
  initialSeekingLine?: string;
  initialStatus?: string;
  initialHasAutopsy?: boolean;
}

const PREP_STATUS_OPTIONS = ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'] as const;
type PrepStatusLabel = (typeof PREP_STATUS_OPTIONS)[number];

function normalizePrepStatus(raw?: string): PrepStatusLabel {
  const s = (raw || '').toLowerCase();
  if (s.includes('interview')) return 'Interview';
  if (s.includes('applied')) return 'Applied';
  if (s.includes('offer')) return 'Offer';
  if (s.includes('reject')) return 'Rejected';
  return 'Saved';
}

const PREP_STATUS_CLASS: Record<PrepStatusLabel, string> = {
  Saved: 'bg-[#EBEFED] text-[#3E4947] border-[#BDC9C6]',
  Applied: 'bg-[#E8F3F0] text-[#003733] border-[#005C55]/30',
  Interview: 'bg-[#CCFBF1] text-[#115E59] border-[#0F766E]/30',
  Offer: 'bg-[#D1FAE5] text-[#065F46] border-[#059669]/30',
  Rejected: 'bg-[#FFE4E6] text-[#9F1239] border-[#FECDD3]',
};

type HoverKeyword = { term: string; kind: 'matched' | 'weak' | 'missing' } | null;

function resolveDiffTargetId(sectionPath: string): string {
  const clean = sectionPath.trim();
  if (clean === 'summary' || clean === 'basics.summary') return 'summary';
  const match = clean.match(/^(experience|projects)\[(\d+)\]\.bullets\[(\d+)\]$/);
  if (match) {
    const prefix = match[1] === 'experience' ? 'exp' : 'proj';
    return `${prefix}-${match[2]}-b-${match[3]}`;
  }
  return clean;
}

const WEAK_VERB_RE = /\b(Worked on|Helped|Assisted|Made|Used|Responsible for)\b/gi;

function renderWeakVerbs(text: string, proposedText?: string) {
  const proposedLower = (proposedText ?? '').toLowerCase();
  const parts = text.split(WEAK_VERB_RE);
  return parts.map((part, idx) => {
    if (idx % 2 !== 1) return part;
    const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stillPresent =
      proposedLower.length > 0 && new RegExp(`\\b${escaped}\\b`, 'i').test(proposedLower);
    if (stillPresent) return part;
    return (
      <span key={idx} className="relative inline-block group/verb">
        <mark className="bg-[#FFDADA] text-[#68001A] rounded-sm px-1 line-through cursor-help">
          {part}
        </mark>
        <span className="pointer-events-none opacity-0 group-hover/verb:opacity-100 transition-opacity duration-150 absolute left-0 bottom-full mb-1 z-20 whitespace-nowrap rounded bg-[#181C1C] text-white px-2 py-1 text-[10px] font-mono shadow-md">
          Weak passive verb — replaced with specific ownership
        </span>
      </span>
    );
  });
}

type DiffsAction =
  | { type: 'SET_STATUS'; id: string; status: DiffRow['status'] }
  | { type: 'SET_MANY_STATUS'; ids: string[]; status: DiffRow['status'] }
  | { type: 'ADD_DIFF'; diff: DiffRow }
  | { type: 'UNDO' }
  | { type: 'RESTORE'; diffs: DiffRow[] };

interface DiffsState {
  diffs: DiffRow[];
  past: DiffRow[][];
}

function diffsReducer(state: DiffsState, action: DiffsAction): DiffsState {
  switch (action.type) {
    case 'SET_STATUS':
      return {
        past: [...state.past.slice(-14), state.diffs],
        diffs: state.diffs.map((d) => (d.id === action.id ? { ...d, status: action.status } : d)),
      };
    case 'SET_MANY_STATUS': {
      const idSet = new Set(action.ids);
      return {
        past: [...state.past.slice(-14), state.diffs],
        diffs: state.diffs.map((d) => (idSet.has(d.id) ? { ...d, status: action.status } : d)),
      };
    }
    case 'ADD_DIFF':
      return {
        past: [...state.past.slice(-14), state.diffs],
        diffs: [...state.diffs, action.diff],
      };
    case 'UNDO': {
      if (state.past.length === 0) return state;
      return {
        past: state.past.slice(0, -1),
        diffs: state.past[state.past.length - 1],
      };
    }
    case 'RESTORE':
      return { ...state, diffs: action.diffs };
    default:
      return state;
  }
}

function formatSectionLabel(sectionPath: string, resumeDoc?: ReturnType<typeof normalizeResume>): string {
  const clean = sectionPath.trim();
  if (clean === 'basics.title' || clean === 'title' || clean === 'headline') return 'Headline';
  if (clean === 'basics.name' || clean === 'name') return 'Name';
  if (clean === 'basics.location' || clean === 'location') return 'Location';
  if (clean === 'summary' || clean === 'basics.summary') return 'Summary';
  if (clean === 'skills' || clean.startsWith('skills')) return 'Reorder Skills';
  if (clean === 'projects') return 'Reorder Projects';
  if (clean === 'experience') return 'Reorder Experience';
  const expMatch = clean.match(/^experience\[(\d+)\]\.bullets\[(\d+)\]$/);
  if (expMatch) {
    const eIdx = Number(expMatch[1]);
    const bIdx = Number(expMatch[2]);
    const exp = resumeDoc?.experience[eIdx];
    const label = exp?.company?.trim() || exp?.role?.trim();
    return label ? `${label} · Bullet ${bIdx + 1}` : `Experience ${eIdx + 1} · Bullet ${bIdx + 1}`;
  }
  const projMatch = clean.match(/^projects\[(\d+)\]\.bullets\[(\d+)\]$/);
  if (projMatch) {
    const pIdx = Number(projMatch[1]);
    const bIdx = Number(projMatch[2]);
    const rawName = resumeDoc?.projects[pIdx]?.name?.trim() ?? '';
    const label = rawName ? shortName(rawName) : '';
    return label ? `${label} · Bullet ${bIdx + 1}` : `Project ${pIdx + 1} · Bullet ${bIdx + 1}`;
  }
  if (resumeDoc) {
    const core = indexResume({
      summary: resumeDoc.summary,
      skills: resumeDoc.skills,
      experience: resumeDoc.experience.map((e) => ({ role: e.role, company: e.company, dates: e.dates, bullets: e.bullets })),
      projects: resumeDoc.projects.map((p) => ({ name: p.name, description: p.description, tech: p.tech, dates: p.dates, bullets: p.bullets })),
    });
    for (const [eIdx, e] of resumeDoc.experience.entries()) {
      if (e.id === clean) return e.company ? `Experience · ${e.company}` : `Experience ${eIdx + 1}`;
      const bIdx = (e.bulletIds ?? []).indexOf(clean);
      if (bIdx >= 0) {
        return e.company
          ? `${e.company} · Bullet ${bIdx + 1}`
          : `Experience ${eIdx + 1} · Bullet ${bIdx + 1}`;
      }
    }
    for (const [pIdx, p] of resumeDoc.projects.entries()) {
      if (p.id === clean) return p.name ? `Project · ${p.name}` : `Project ${pIdx + 1}`;
      const bIdx = (p.bulletIds ?? []).indexOf(clean);
      if (bIdx >= 0) {
        return p.name
          ? `${p.name} · Bullet ${bIdx + 1}`
          : `Project ${pIdx + 1} · Bullet ${bIdx + 1}`;
      }
    }
    for (const e of core.experience) {
      if (e.id === clean || e.bullets.some((b) => b.id === clean)) {
        const company = resumeDoc.experience[e.ref]?.company;
        const bPos = e.bullets.findIndex((b) => b.id === clean);
        return company
          ? `${company}${bPos >= 0 ? ` · Bullet ${bPos + 1}` : ''}`
          : 'Experience';
      }
    }
    for (const p of core.projects) {
      if (p.id === clean || p.bullets.some((b) => b.id === clean)) {
        const name = resumeDoc.projects[p.ref]?.name;
        const bPos = p.bullets.findIndex((b) => b.id === clean);
        return name
          ? `${name}${bPos >= 0 ? ` · Bullet ${bPos + 1}` : ''}`
          : 'Project';
      }
    }
  }
  if (/^(exp|proj|bul)_[a-f0-9]+/i.test(clean)) return 'Resume item';
  return clean;
}

function formatDiffPreviewText(diff: DiffRow, resumeDoc: ReturnType<typeof normalizeResume>): string {
  const raw = diff.suggested_text?.trim() ?? '';
  if (!raw.startsWith('[')) {
    return (diff.suggested_text ?? '').replace(/\s+([.,;:!?])/g, '$1');
  }
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return diff.suggested_text;
    if (diff.diff_type === 'reorder_skills' || diff.section_path === 'skills') {
      return `Skills order: ${arr.slice(0, 6).join(', ')}${arr.length > 6 ? `, … (${arr.length} total)` : ''}`;
    }
    if (diff.diff_type === 'reorder_items' || diff.section_path === 'projects') {
      const core = indexResume({
        summary: resumeDoc.summary,
        skills: resumeDoc.skills,
        experience: resumeDoc.experience.map((e) => ({ role: e.role, company: e.company, dates: e.dates, bullets: e.bullets })),
        projects: resumeDoc.projects.map((p) => ({ name: p.name, description: p.description, tech: p.tech, dates: p.dates, bullets: p.bullets })),
      });
      const names = arr.map((id) => {
        const direct = resumeDoc.projects.find((p) => p.id === id);
        if (direct?.name) return direct.name;
        const p = core.projects.find((c) => c.id === id);
        return p ? (resumeDoc.projects[p.ref]?.name || 'Project') : 'Project';
      });
      return `Project order: ${names.join(' → ')}`;
    }
    // Bullet reorder array (e.g. ["exp_16776d22.519c7d1e", ...])
    const bulletById = new Map<string, string>();
    for (const e of resumeDoc.experience) {
      (e.bulletIds ?? []).forEach((id, i) => {
        if (e.bullets[i]) bulletById.set(id, e.bullets[i]);
      });
    }
    for (const p of resumeDoc.projects) {
      (p.bulletIds ?? []).forEach((id, i) => {
        if (p.bullets[i]) bulletById.set(id, p.bullets[i]);
      });
    }
    const labels = arr.map((id, idx) => {
      const text = bulletById.get(String(id));
      if (!text) return `${idx + 1}. Bullet ${idx + 1}`;
      const clean = text.replace(/\*\*/g, '').trim();
      return `${idx + 1}. ${clean.length > 52 ? `${clean.slice(0, 52)}…` : clean}`;
    });
    return `Bullet order: ${labels.join(' · ')}`;
  } catch {
    // fall through
  }
  return (diff.suggested_text ?? '').replace(/\s+([.,;:!?])/g, '$1');
}

function useAnimatedScore(target: number, durationMs = 420): number {
  const [displayed, setDisplayed] = useState(target);
  const previousRef = useRef(target);

  useEffect(() => {
    const start = previousRef.current;
    previousRef.current = target;
    if (start === target) {
      setDisplayed(target);
      return;
    }
    const startTime = performance.now();
    let rafId = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayed(Math.round(start + (target - start) * eased));
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return displayed;
}

export function PrepReviewClient({
  applicationId,
  userId,
  companyName,
  roleTitle,
  eligible,
  matchedSkills,
  missingSkills,
  weakSkills,
  initialDiffs,
  baseResume = {},
  baseResumeId,
  parsedJd,
  initialHiddenSkills = [],
  initialSeekingLine = '',
  initialStatus = 'saved',
  initialHasAutopsy = false,
}: PrepReviewProps) {
  const [appStatus, setAppStatus] = useState<PrepStatusLabel>(() => normalizePrepStatus(initialStatus));
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [autopsyOpen, setAutopsyOpen] = useState(false);
  const [hasAutopsy, setHasAutopsy] = useState(initialHasAutopsy);
  const [{ diffs, past }, dispatch] = useReducer(diffsReducer, {
    diffs: initialDiffs,
    past: [],
  });
  const [leftTab, setLeftTab] = useState<'changes' | 'requirements' | 'gaps' | 'credibility'>('changes');
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [previewMode, setPreviewMode] = useState<'before' | 'changes' | 'after' | 'pdf' | 'raw'>(
    'changes'
  );
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const originalPaneRef = useRef<HTMLElement | null>(null);

  const [evidenceSkill, setEvidenceSkill] = useState(missingSkills[0] ?? '');
  const [whereUsed, setWhereUsed] = useState('');
  const [whatDid, setWhatDid] = useState('');
  const [resultText, setResultText] = useState('');
  const [quickGapSkills, setQuickGapSkills] = useState<string[]>([]);
  const [addingQuickGapSkills, setAddingQuickGapSkills] = useState(false);
  const [gapDecisions, setGapDecisions] = useState<
    Record<string, 'used' | 'learning' | 'not_me' | 'skipped'>
  >(() => {
    if (typeof window === 'undefined') return {};
    try {
      const saved = window.localStorage.getItem(`trace_gap_answers_${applicationId}`);
      const parsed = saved ? (JSON.parse(saved) as { decisions?: Record<string, 'used' | 'learning' | 'not_me' | 'skipped'> }) : null;
      return parsed?.decisions ?? {};
    } catch {
      return {};
    }
  });
  const [reanalyzingAi, setReanalyzingAi] = useState(false);
  const [gapPlacementIdx, setGapPlacementIdx] = useState<number>(-1);
  const [gapUseKind, setGapUseKind] = useState<UseKind>('built');
  const [gapLevel, setGapLevel] = useState<
    'Used at work' | 'Built in a project' | 'Course or tutorial' | 'Basic familiarity'
  >('Built in a project');
  const [gapDetail, setGapDetail] = useState('');
  const [gapMode, setGapMode] = useState<'easy' | 'custom' | 'paragraph'>('easy');
  const [brainDumpText, setBrainDumpText] = useState('');
  const [brainDumpClaims, setBrainDumpClaims] = useState<BrainDumpClaim[]>([]);
  const [gapPolishedBullets, setGapPolishedBullets] = useState<string[]>([]);
  const [polishingGap, setPolishingGap] = useState(false);
  const [savingGapBullet, setSavingGapBullet] = useState(false);
  const hasHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [dismissedTruthIds, setDismissedTruthIds] = useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const saved = window.localStorage.getItem(`trace_truth_decisions_${applicationId}`);
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [truthConfirmed, setTruthConfirmed] = useState(false);
  const [seekingLine, setSeekingLine] = useState<string>(initialSeekingLine);
  const [hiddenSkillIds, setHiddenSkillIds] = useState<string[]>(() => {
    if (initialHiddenSkills.length > 0) return initialHiddenSkills;
    if (typeof window === 'undefined') return [];
    try {
      const saved = window.localStorage.getItem(`trace_hidden_skills_${applicationId}`);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        `trace_hidden_skills_${applicationId}`,
        JSON.stringify(hiddenSkillIds)
      );
    } catch {
      // ignore storage errors
    }
  }, [applicationId, hiddenSkillIds]);

  const persistPreferences = async (patch: { hiddenSkills?: string[]; seekingLine?: string }) => {
    try {
      await fetch(`/api/applications/${applicationId}/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
    } catch {
      // non-fatal; localStorage keeps UI state
    }
  };
  const [studioView, setStudioView] = useState<'studio' | 'fixes'>('studio');
  const [mobilePane, setMobilePane] = useState<'edit' | 'original'>('edit');
  const [baseResumePromptDismissed, setBaseResumePromptDismissed] = useState(false);
  const [gapAnswerLog, setGapAnswerLog] = useState<
    Array<{ skill: string; item: string; level: string; kind: string; date: string }>
  >(() => {
    if (typeof window === 'undefined') return [];
    try {
      const saved = window.localStorage.getItem(`trace_gap_answers_${applicationId}`);
      const parsed = saved ? (JSON.parse(saved) as { log?: Array<{ skill: string; item: string; level: string; kind: string; date: string }> }) : null;
      return Array.isArray(parsed?.log) ? parsed.log : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        `trace_gap_answers_${applicationId}`,
        JSON.stringify({ decisions: gapDecisions, log: gapAnswerLog })
      );
    } catch {
      // ignore storage errors
    }
  }, [applicationId, gapDecisions, gapAnswerLog]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        `trace_truth_decisions_${applicationId}`,
        JSON.stringify(dismissedTruthIds)
      );
    } catch {
      // ignore storage errors
    }
  }, [applicationId, dismissedTruthIds]);

  // Double-tap inline AI rewrite on A4 preview
  const [inlineRewriteTarget, setInlineRewriteTarget] = useState<PreviewDoubleClickTarget | null>(
    null
  );
  const [inlineRewriteTool, setInlineRewriteTool] = useState<
    'edit' | 'shorter' | 'specific' | 'keyword' | 'delete'
  >('edit');
  const [gapDrawerOpen, setGapDrawerOpen] = useState(false);
  const [inlineRewriteMode, setInlineRewriteMode] = useState<
    'jd_align' | 'action_impact' | 'tighten'
  >('jd_align');
  const [inlineRewriteInstruction, setInlineRewriteInstruction] = useState('');
  const [inlineDraftText, setInlineDraftText] = useState('');
  const [inlineRewriteOptions, setInlineRewriteOptions] = useState<string[]>([]);
  const [rewritingInline, setRewritingInline] = useState(false);
  const [applyingInline, setApplyingInline] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);
  const [emphasizeKeywords, setEmphasizeKeywords] = useState(true);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hoveredKeyword, setHoveredKeyword] = useState<HoverKeyword>(null);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [hoveredDiffId, setHoveredDiffId] = useState<string | null>(null);
  const [flashingTargetIds, setFlashingTargetIds] = useState<Record<string, boolean>>({});
  const [savingCopy, setSavingCopy] = useState(false);
  const [savedCopy, setSavedCopy] = useState<{ id: string; title: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastAllowUndo, setToastAllowUndo] = useState(true);
  const [deltaFlash, setDeltaFlash] = useState<string | null>(null);

  // Add bullet with AI state
  const normalizedBase = useMemo(() => normalizeResume(baseResume), [baseResume]);
  const targetEntryOptions = useMemo(() => {
    const opts: Array<{ label: string; sectionType: 'experience' | 'project' }> = [];
    for (const exp of normalizedBase.experience) {
      const label = [exp.role, exp.company].filter(Boolean).join(' — ');
      if (label) opts.push({ label, sectionType: 'experience' });
    }
    for (const proj of normalizedBase.projects) {
      if (proj.name) opts.push({ label: proj.name, sectionType: 'project' });
    }
    return opts;
  }, [normalizedBase]);
  const [addBulletOpen, setAddBulletOpen] = useState(false);
  const [bulletTarget, setBulletTarget] = useState('');
  const [bulletDraft, setBulletDraft] = useState('');
  const [aiBulletOptions, setAiBulletOptions] = useState<string[]>([]);
  const [draftingBullet, setDraftingBullet] = useState(false);
  const [addingBullet, setAddingBullet] = useState(false);

  const showToast = (msg: string, deltaLabel?: string, allowUndo = true) => {
    setToastMsg(msg);
    setToastAllowUndo(allowUndo);
    if (deltaLabel) {
      setDeltaFlash(deltaLabel);
      window.setTimeout(() => setDeltaFlash(null), 1500);
    }
  };

  useEffect(() => {
    if (!toastMsg) return;
    const id = window.setTimeout(() => setToastMsg(null), 5000);
    return () => window.clearTimeout(id);
  }, [toastMsg]);

  const triggerFlash = (sectionPaths: string[]) => {
    const next: Record<string, boolean> = {};
    for (const p of sectionPaths) {
      next[resolveDiffTargetId(p)] = true;
    }
    setFlashingTargetIds(next);
    window.setTimeout(() => setFlashingTargetIds({}), 800);
  };

  const handleSaveToMyResumes = async () => {
    setError(null);
    setSavingCopy(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/save-resume`, {
        method: 'POST',
      });
      const data = (await res.json().catch(() => ({}))) as {
        resumeId?: string;
        title?: string;
        error?: string;
      };
      if (!res.ok || !data.resumeId) {
        setError(data.error || 'Could not save tailored resume copy.');
        return;
      }
      setSavedCopy({ id: data.resumeId, title: data.title || 'Tailored Resume' });
      showToast('Saved tailored copy to My Resumes');
    } catch {
      setError('Network error while saving tailored resume copy.');
    } finally {
      setSavingCopy(false);
    }
  };

  const updateDiffStatus = async (diffId: string, status: 'accepted' | 'rejected' | 'pending') => {
    setError(null);
    setSavingId(diffId);
    setSaveState('saving');
    const prevSnapshot = diffs;
    const target = diffs.find((d) => d.id === diffId);
    dispatch({ type: 'SET_STATUS', id: diffId, status });
    if (status === 'accepted' && target) {
      triggerFlash([target.section_path]);
    }
    try {
      const supabase = createClient();
      const { error: dbErr } = await supabase
        .from('resume_diffs')
        .update({ approval_status: status })
        .eq('id', diffId)
        .eq('user_id', userId);

      if (dbErr) {
        dispatch({ type: 'RESTORE', diffs: prevSnapshot });
        setSaveState('failed');
        setError(dbErr.message);
        return;
      }
      setSaveState('saved');
      if (status === 'accepted') {
        showToast('Accepted change · Live preview updated');
      } else if (status === 'rejected') {
        showToast('Rejected suggestion');
      } else {
        showToast('Restored suggestion to pending');
      }
    } catch {
      dispatch({ type: 'RESTORE', diffs: prevSnapshot });
      setSaveState('failed');
      setError('Could not save your decision. Please try again.');
    } finally {
      setSavingId(null);
    }
  };

  const safeApplyIds = useMemo(() => getSafeApplyAllIds(diffs), [diffs]);

  const approveSafeChanges = async () => {
    setError(null);
    if (safeApplyIds.length === 0 || applyingAll) return;

    setApplyingAll(true);
    setSaveState('saving');
    const prevSnapshot = diffs;
    const appliedPaths = diffs
      .filter((d) => safeApplyIds.includes(d.id))
      .map((d) => d.section_path);
    dispatch({ type: 'SET_MANY_STATUS', ids: safeApplyIds, status: 'accepted' });
    triggerFlash(appliedPaths);

    try {
      const supabase = createClient();
      const { error: dbErr } = await supabase
        .from('resume_diffs')
        .update({ approval_status: 'accepted' })
        .in('id', safeApplyIds)
        .eq('user_id', userId);

      if (dbErr) {
        dispatch({ type: 'RESTORE', diffs: prevSnapshot });
        setSaveState('failed');
        setError(dbErr.message);
        return;
      }
      setSaveState('saved');
      showToast(
        `Applied ${safeApplyIds.length} safe change${safeApplyIds.length === 1 ? '' : 's'}`
      );
    } catch {
      dispatch({ type: 'RESTORE', diffs: prevSnapshot });
      setSaveState('failed');
      setError('Could not approve safe changes.');
    } finally {
      setApplyingAll(false);
    }
  };

  const handleUndo = async () => {
    if (past.length === 0) return;
    const targetSnapshot = past[past.length - 1];
    dispatch({ type: 'UNDO' });
    setToastMsg(null);
    setSaveState('saving');
    try {
      const supabase = createClient();
      await Promise.all(
        targetSnapshot.map((d) =>
          supabase
            .from('resume_diffs')
            .update({ approval_status: d.status })
            .eq('id', d.id)
            .eq('user_id', userId)
        )
      );
      setSaveState('saved');
    } catch {
      setSaveState('failed');
      setError('Could not sync undo to database.');
    }
  };

  const handleDraftBulletWithAi = async () => {
    setError(null);
    if (bulletDraft.trim().length < 5) {
      setError('Enter a short note (at least 5 characters) to draft a bullet with AI.');
      return;
    }
    const chosenTarget = bulletTarget || targetEntryOptions[0]?.label || 'Project';
    const sectionType =
      targetEntryOptions.find((o) => o.label === chosenTarget)?.sectionType ?? 'project';

    setDraftingBullet(true);
    try {
      const res = await fetch('/api/resumes/refine-bullet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: bulletDraft.trim(),
          sectionType,
          mode: 'action_impact',
          techStackContext: matchedSkills.slice(0, 12),
          targetJdKeywords: [...matchedSkills, ...weakSkills].slice(0, 12),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        options?: Array<{ rewritten_text?: string; bolded_markdown?: string }>;
        error?: string;
      };
      if (!res.ok || !data.options?.length) {
        setError(data.error || 'Could not draft bullet with AI.');
        return;
      }
      const texts = data.options
        .map((o) => o.bolded_markdown || o.rewritten_text || '')
        .filter(Boolean);
      setAiBulletOptions(texts);
      if (texts[0]) setBulletDraft(texts[0]);
    } catch {
      setError('Network error while drafting bullet.');
    } finally {
      setDraftingBullet(false);
    }
  };

  const handleAddTailoredBullet = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const chosenTarget = bulletTarget || targetEntryOptions[0]?.label || 'Project';
    const cleanBullet = bulletDraft.trim();
    if (cleanBullet.length < 10) {
      setError('Bullet must be at least 10 characters.');
      return;
    }
    setAddingBullet(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/verify-skill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skill: matchedSkills[0] || 'Engineering',
          whereUsed: chosenTarget,
          whatDid: cleanBullet.replace(/\*\*/g, ''),
          result: 'Tailored for JD',
          customBullet: cleanBullet,
          autoAccept: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { diff?: DiffRow; error?: string };
      if (!res.ok || !data.diff) {
        setError(data.error || 'Could not add bullet to tailored resume.');
        return;
      }
      dispatch({ type: 'ADD_DIFF', diff: data.diff! });
      setBulletDraft('');
      setAiBulletOptions([]);
      setAddBulletOpen(false);
      showToast('Added verified bullet to tailored resume');
    } catch {
      setError('Could not add bullet to tailored resume.');
    } finally {
      setAddingBullet(false);
    }
  };

  const handleVerifyMissingSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const skill = evidenceSkill.trim();
    if (
      !skill ||
      whereUsed.trim().length < 3 ||
      whatDid.trim().length < 10 ||
      resultText.trim().length < 3
    ) {
      setError('Please enter where it was used, what you did, and the result.');
      return;
    }

    try {
      const res = await fetch(`/api/applications/${applicationId}/verify-skill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skill,
          whereUsed: whereUsed.trim(),
          whatDid: whatDid.trim(),
          result: resultText.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { diff?: DiffRow; error?: string };
      if (!res.ok || !data.diff) {
        setError(data.error || 'Could not save verified skill.');
        return;
      }
      dispatch({ type: 'ADD_DIFF', diff: data.diff! });
      setWhereUsed('');
      setWhatDid('');
      setResultText('');
      setLeftTab('changes');
      showToast(`Added ${skill} bullet for review`);
    } catch {
      setError('Could not save verified skill.');
    }
  };

  const acceptedDiffs = useMemo(() => diffs.filter((d) => d.status === 'accepted'), [diffs]);
  const pendingDiffs = useMemo(() => diffs.filter((d) => d.status === 'pending'), [diffs]);
  const needsReviewCount = useMemo(
    () => pendingDiffs.filter((d) => d.diff_type === 'missing_skill').length,
    [pendingDiffs]
  );

  const pendingTargetIds = useMemo(
    () => new Set(pendingDiffs.map((d) => resolveDiffTargetId(d.section_path))),
    [pendingDiffs]
  );

  const pipelineSuggestions: PipelineSuggestion[] = useMemo(
    () =>
      diffs.map((d) => ({
        id: d.id,
        type: d.diff_type || 'rewording',
        target: d.section_path,
        beforeText: d.original_text,
        afterText: d.suggested_text,
        reason: d.rationale ?? undefined,
        status: d.status,
      })),
    [diffs]
  );

  const normalizedFinalResume = useMemo(
    () =>
      applyAcceptedTailoring(normalizedBase, pipelineSuggestions, null, hiddenSkillIds).tailored,
    [normalizedBase, pipelineSuggestions, hiddenSkillIds]
  );

  const hoveredPendingDiff = useMemo(
    () => diffs.find((d) => d.id === hoveredDiffId && d.status === 'pending') ?? null,
    [diffs, hoveredDiffId]
  );

  const previewResume = useMemo(() => {
    if (previewMode === 'before') return normalizedBase;
    if (!hoveredPendingDiff || previewMode === 'after') return normalizedFinalResume;
    return applyAcceptedTailoring(
      normalizedBase,
      [
        ...pipelineSuggestions,
        {
          id: hoveredPendingDiff.id,
          type: hoveredPendingDiff.diff_type || 'rewording',
          target: hoveredPendingDiff.section_path,
          beforeText: hoveredPendingDiff.original_text,
          afterText: hoveredPendingDiff.suggested_text,
          status: 'accepted',
        },
      ],
      null,
      hiddenSkillIds
    ).tailored;
  }, [previewMode, normalizedBase, hoveredPendingDiff, normalizedFinalResume, pipelineSuggestions, hiddenSkillIds]);

  const previewTargetId = hoveredPendingDiff
    ? resolveDiffTargetId(hoveredPendingDiff.section_path)
    : null;

  const allRequirements = useMemo(
    () =>
      Array.from(
        new Set(
          [...matchedSkills, ...weakSkills, ...missingSkills].filter(
            (s) => Boolean(s) && !isSoftSkillRequirement(s)
          )
        )
      ),
    [matchedSkills, weakSkills, missingSkills]
  );
  const liveEvidence = useMemo(
    () => matchAll(allRequirements, normalizedFinalResume),
    [allRequirements, normalizedFinalResume]
  );
  const matchCoreBase = useMemo(() => toMatchCoreResume(normalizedBase), [normalizedBase]);
  const matchCoreFinal = useMemo(() => toMatchCoreResume(normalizedFinalResume), [normalizedFinalResume]);

  const coreRequirements = useMemo(
    () =>
      extractMatchCoreRequirements(parsedJd, {
        matched_required: matchedSkills,
        framing_gaps: weakSkills,
        true_gaps: missingSkills,
      }),
    [parsedJd, matchedSkills, weakSkills, missingSkills]
  );

  const coreFinalEvidence = useMemo(
    () => (coreRequirements.length > 0 ? coreMatchAll(matchCoreFinal, coreRequirements) : []),
    [matchCoreFinal, coreRequirements]
  );

  const liveProvenOrMentioned = useMemo(() => {
    if (coreRequirements.length > 0) {
      const ids = new Set(
        coreFinalEvidence
          .filter((e) => e.grade === 'proven' || e.grade === 'mentioned')
          .map((e) => e.requirementId)
      );
      return coreRequirements
        .filter((r) => ids.has(r.id))
        .map((r) => {
          const ev = coreFinalEvidence.find((e) => e.requirementId === r.id);
          return {
            name: r.name,
            grade: ev?.grade === 'proven' ? ('Proven' as const) : ('Mentioned' as const),
            evidence: ev?.hits[0]?.text ?? '',
          };
        });
    }
    return liveEvidence.filter((e) => e.grade === 'Proven' || e.grade === 'Mentioned');
  }, [coreRequirements, coreFinalEvidence, liveEvidence]);

  const liveListedOnly = useMemo(() => {
    if (coreRequirements.length > 0) {
      const ids = new Set(
        coreFinalEvidence.filter((e) => e.grade === 'listed').map((e) => e.requirementId)
      );
      return coreRequirements
        .filter((r) => ids.has(r.id))
        .map((r) => ({ name: r.name, grade: 'Listed only' as const, evidence: '' }));
    }
    return liveEvidence.filter((e) => e.grade === 'Listed only');
  }, [coreRequirements, coreFinalEvidence, liveEvidence]);

  const fitSummary = useMemo(
    () => describeFit(matchCoreFinal, coreRequirements),
    [matchCoreFinal, coreRequirements]
  );

  const corePlan = useMemo(
    () => planTailoring(matchCoreBase, coreRequirements),
    [matchCoreBase, coreRequirements]
  );

  const hasStructuredJdReqs = Boolean(
    parsedJd && Array.isArray((parsedJd as { requirements?: unknown[] }).requirements) &&
      ((parsedJd as { requirements?: unknown[] }).requirements?.length ?? 0) > 0
  );

  const liveMissing = useMemo(() => {
    if (coreRequirements.length > 0) {
      const missingIds = new Set(
        coreFinalEvidence.filter((e) => e.grade === 'missing').map((e) => e.requirementId)
      );
      return coreRequirements
        .filter((r) => missingIds.has(r.id) && !isSoftSkillRequirement(r.name))
        .map((r) => r.name);
    }
    return liveEvidence
      .filter((e) => e.grade === 'Missing' && !isSoftSkillRequirement(e.name))
      .map((e) => e.name);
  }, [coreRequirements, coreFinalEvidence, liveEvidence]);

  const baselineScore = useMemo(
    () => scoreEvidence(matchAll(allRequirements, normalizedBase)),
    [allRequirements, normalizedBase]
  );
  const tailoredScore = useMemo(() => scoreEvidence(liveEvidence), [liveEvidence]);
  const diffReport = useMemo(
    () => diffResumes(normalizedBase, normalizedFinalResume, allRequirements),
    [normalizedBase, normalizedFinalResume, allRequirements]
  );

  const safeOnlyDiffs = useMemo(
    () =>
      diffs.filter(
        (d) => !d.rationale?.startsWith('[review]') && !d.rationale?.startsWith('[reject]')
      ),
    [diffs]
  );

  const groupedGaps = useMemo(
    () =>
      groupGaps(
        liveMissing.map((name, idx) => ({
          id: `gap-${idx}`,
          name,
          level: 'must' as const,
        }))
      ),
    [liveMissing]
  );

  const activeGapSkill =
    (evidenceSkill && (liveMissing.includes(evidenceSkill) || liveListedOnly.some((e) => e.name === evidenceSkill))
      ? evidenceSkill
      : liveMissing[0]) || '';

  useEffect(() => {
    setGapPolishedBullets([]);
  }, [activeGapSkill]);
  const gapPlacements = useMemo(() => {
    if (!activeGapSkill) return [];
    const ranked = suggestPlacements(matchCoreBase, activeGapSkill);
    if (ranked.length > 0) {
      return [
        ...ranked,
        { itemId: 'opt-course', kind: 'project' as const, name: 'Course', score: 0, reason: 'Coursework line only' },
        { itemId: 'opt-self', kind: 'project' as const, name: 'Self-study', score: 0, reason: 'Personal learning' },
        { itemId: 'opt-other', kind: 'project' as const, name: 'Other', score: 0, reason: 'Specify in detail' },
      ];
    }
    const core = indexResume(matchCoreBase);
    const allItems = [
      ...core.experience.map((e) => ({
        itemId: e.id,
        kind: 'experience' as const,
        name: matchCoreBase.experience[e.ref]?.company || matchCoreBase.experience[e.ref]?.role || 'Experience',
        score: 0,
        reason: 'Your experience',
      })),
      ...core.projects.map((p) => ({
        itemId: p.id,
        kind: 'project' as const,
        name: matchCoreBase.projects[p.ref]?.name || 'Project',
        score: 0,
        reason: 'Your project',
      })),
      { itemId: 'opt-course', kind: 'project' as const, name: 'Course', score: 0, reason: 'Coursework line only' },
      { itemId: 'opt-self', kind: 'project' as const, name: 'Self-study', score: 0, reason: 'Personal learning' },
      { itemId: 'opt-other', kind: 'project' as const, name: 'Other', score: 0, reason: 'Specify in detail' },
    ];
    return allItems;
  }, [matchCoreBase, activeGapSkill]);
  const selectedPlacement = gapPlacementIdx >= 0 ? (gapPlacements[gapPlacementIdx] ?? null) : null;

  const startingGapBullets = useMemo(() => {
    if (!activeGapSkill) return [];
    return gapBulletOptions({
      skill: activeGapSkill,
      itemName: selectedPlacement?.name || 'my project',
      itemKind: selectedPlacement?.kind || 'project',
      use: gapUseKind,
      detail: gapDetail,
    });
  }, [activeGapSkill, selectedPlacement, gapUseKind, gapDetail]);

  const confirmedSkillsByItem = useMemo(() => {
    const core = indexResume(matchCoreBase);
    const map: Record<string, string[]> = {};
    for (const d of diffs) {
      if (d.status !== 'accepted' || d.diff_type !== 'missing_skill') continue;
      const expMatch = d.section_path.match(/^experience\[(\d+)\]/);
      const projMatch = d.section_path.match(/^projects\[(\d+)\]/);
      const itemId = expMatch
        ? core.experience[Number(expMatch[1])]?.id
        : projMatch
          ? core.projects[Number(projMatch[1])]?.id
          : undefined;
      if (!itemId) continue;
      const fromRationale = d.rationale?.match(/^Candidate-verified evidence for\s+(.+)$/i)?.[1]?.trim();
      const terms = [
        ...(fromRationale ? [fromRationale] : []),
        ...dictionaryTermsIn(d.suggested_text),
      ];
      if (terms.length > 0) {
        map[itemId] = Array.from(new Set([...(map[itemId] ?? []), ...terms]));
      }
    }
    return map;
  }, [matchCoreBase, diffs]);

  const activeDismissedTruthIds = useMemo(
    () => (hasHydrated ? dismissedTruthIds : {}),
    [hasHydrated, dismissedTruthIds]
  );

  const truthFlags = useMemo(() => {
    const resumeFlags = checkResumeTruth(matchCoreFinal);
    const tailoringFlags = checkTailoringTruth(matchCoreBase, matchCoreFinal, confirmedSkillsByItem);
    const titleFlags = checkTitleTruth(
      normalizedBase.basics.title,
      normalizedFinalResume.basics.title || '',
      normalizedBase.experience.map((e) => e.role).filter(Boolean),
      roleTitle
    );

    return [...titleFlags, ...tailoringFlags, ...resumeFlags]
      .map((f, idx) => ({
        ...f,
        displayCode:
          f.where === 'Headline' ? 'role alignment' : f.code.replace(/_/g, ' '),
        flagKey: `${f.code}-${f.itemId ?? 'global'}-${f.quote}-${idx}`,
      }))
      .filter((f) => !activeDismissedTruthIds[f.flagKey]);
  }, [
    matchCoreBase,
    matchCoreFinal,
    confirmedSkillsByItem,
    normalizedBase.basics.title,
    normalizedBase.experience,
    normalizedFinalResume.basics.title,
    roleTitle,
    activeDismissedTruthIds,
  ]);

  const criticalTruthCount = truthFlags.filter((f) => f.severity === 'critical').length;
  const warningTruthCount = truthFlags.filter((f) => f.severity === 'warning').length;
  const downloadBlocked = criticalTruthCount > 0 || (warningTruthCount > 0 && !truthConfirmed);

  const handleGenerateInlineRewrite = async () => {
    if (!inlineRewriteTarget || rewritingInline) return;
    setError(null);
    setRewritingInline(true);
    try {
      const promptText = inlineRewriteInstruction.trim()
        ? `${inlineRewriteTarget.text} (Instruction: ${inlineRewriteInstruction.trim()})`
        : inlineRewriteTarget.text;
      const res = await fetch('/api/resumes/refine-bullet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: promptText.slice(0, 1200),
          sectionType: inlineRewriteTarget.sectionType,
          mode: inlineRewriteMode,
          techStackContext: matchedSkills.slice(0, 15),
          targetJdKeywords: [...matchedSkills, ...weakSkills].slice(0, 15),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        options?: Array<{ rewritten_text?: string }>;
        error?: string;
      };
      if (!res.ok || !data.options?.length) {
        setError(data.error || 'Could not generate AI rewrite options.');
        return;
      }
      const allowedForGuard =
        allowedKeywordsForTarget.length > 0
          ? allowedKeywordsForTarget
          : inlineRewriteTarget.text
            ? dictionaryTermsIn(inlineRewriteTarget.text)
            : [];
      const safe = data.options
        .map((o) => o.rewritten_text || '')
        .filter((candidate) => {
          if (!candidate) return false;
          if (inlineRewriteTarget.sectionPath === 'basics.title') return true;
          return checkSuggestionFacts({
            before: inlineRewriteTarget.text,
            after: candidate,
            allowedTerms: allowedForGuard,
            extraFacts: inlineRewriteInstruction.trim() ? [inlineRewriteInstruction.trim()] : [],
          }).ok;
        });
      if (safe.length === 0) {
        setError('AI rewrite added unverified claims and was blocked by Fact Guard.');
        return;
      }
      setInlineRewriteOptions(safe);
    } catch {
      setError('Network error while generating rewrite.');
    } finally {
      setRewritingInline(false);
    }
  };

  const handleApplyInlineRewrite = async (
    newText: string,
    editMode: 'ai' | 'manual' | 'remove' = 'ai'
  ) => {
    if (!inlineRewriteTarget || applyingInline) return;
    if (editMode !== 'remove' && !newText.trim()) return;
    setError(null);
    setApplyingInline(true);
    setSaveState('saving');
    const finalText = editMode === 'remove' ? '' : newText.trim();
    const reasoning =
      editMode === 'remove'
        ? 'Removed unnecessary item'
        : editMode === 'manual'
          ? 'Manual edit'
          : 'Custom AI rewrite (fact-checked)';
    const diffType = editMode === 'remove' ? 'remove' : 'rewording';
    try {
      const supabase = createClient();
      const { data: inserted, error: insertErr } = await supabase
        .from('resume_diffs')
        .insert({
          application_id: applicationId,
          user_id: userId,
          section_path: inlineRewriteTarget.sectionPath,
          original_text: inlineRewriteTarget.text,
          proposed_text: finalText,
          reasoning,
          approval_status: 'accepted',
        })
        .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
        .single();

      if (insertErr || !inserted) {
        setSaveState('failed');
        setError(insertErr?.message || 'Could not save rewrite.');
        return;
      }

      dispatch({
        type: 'ADD_DIFF',
        diff: {
          id: inserted.id,
          section_path: inserted.section_path,
          original_text: inserted.original_text,
          suggested_text: inserted.proposed_text,
          rationale: inserted.reasoning,
          diff_type: diffType,
          status: 'accepted',
        },
      });
      setSaveState('saved');
      triggerFlash([inlineRewriteTarget.targetId]);
      setInlineRewriteTarget(null);
      setInlineRewriteOptions([]);
      setInlineRewriteInstruction('');
      setInlineDraftText('');
      showToast(
        editMode === 'remove'
          ? 'Removed item from tailored resume'
          : editMode === 'manual'
            ? 'Saved manual edit'
            : 'Applied custom AI rewrite'
      );
    } catch {
      setSaveState('failed');
      setError('Could not save rewrite.');
    } finally {
      setApplyingInline(false);
    }
  };

  const handleApplyTruthAlternative = async (alt: TruthAlternative, flagKey: string) => {
    if (applyingInline) return;
    setError(null);
    setApplyingInline(true);
    setSaveState('saving');
    try {
      const supabase = createClient();
      const { data: inserted, error: insertErr } = await supabase
        .from('resume_diffs')
        .insert({
          application_id: applicationId,
          user_id: userId,
          section_path: alt.sectionPath,
          original_text: alt.originalText,
          proposed_text: alt.proposedText,
          reasoning: alt.reason,
          approval_status: 'accepted',
        })
        .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
        .single();

      if (insertErr || !inserted) {
        setSaveState('failed');
        setError(insertErr?.message || 'Could not save safer wording.');
        return;
      }

      dispatch({
        type: 'ADD_DIFF',
        diff: {
          id: inserted.id,
          section_path: inserted.section_path,
          original_text: inserted.original_text,
          suggested_text: inserted.proposed_text,
          rationale: inserted.reasoning,
          diff_type: 'rewording',
          status: 'accepted',
        },
      });
      setDismissedTruthIds((prev) => ({ ...prev, [flagKey]: true }));
      setSaveState('saved');
      triggerFlash([alt.targetId]);
      showToast('Applied safer, believable wording');
    } catch {
      setSaveState('failed');
      setError('Could not save safer wording.');
    } finally {
      setApplyingInline(false);
    }
  };

  const advanceToNextGap = (handledSkill: string) => {
    const nextUnresolved = missingSkills.find(
      (s) => s !== handledSkill && !gapDecisions[s]
    );
    setGapPolishedBullets([]);
    setGapDetail('');
    if (nextUnresolved) {
      setEvidenceSkill(nextUnresolved);
      setGapPlacementIdx(-1);
    }
  };

  const handleSaveEasyGapBullet = async (bulletText: string) => {
    if (!activeGapSkill || !selectedPlacement || savingGapBullet) return;
    setError(null);
    setSavingGapBullet(true);
    try {
      const whereLabel = selectedPlacement.name;
      const res = await fetch(`/api/applications/${applicationId}/verify-skill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skill: activeGapSkill,
          whereUsed: whereLabel,
          whatDid: bulletText,
          result: 'Verified via gap check',
          customBullet: bulletText,
          autoAccept: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { diff?: DiffRow; error?: string };
      if (!res.ok || !data.diff) {
        setError(data.error || 'Could not save verified skill bullet.');
        return;
      }
      dispatch({ type: 'ADD_DIFF', diff: { ...data.diff, status: 'accepted' } });
      setGapDecisions((prev) => ({ ...prev, [activeGapSkill]: 'used' }));
      setGapAnswerLog((prev) => [
        ...prev.filter((entry) => entry.skill.toLowerCase() !== activeGapSkill.toLowerCase()),
        {
          skill: activeGapSkill,
          item: whereLabel,
          level: gapLevel,
          kind: gapUseKind,
          date: new Date().toISOString().slice(0, 10),
        },
      ]);
      setPreviewMode('changes');
      showToast(`Added & applied ${activeGapSkill} bullet`);
      advanceToNextGap(activeGapSkill);
    } catch {
      setError('Network error while saving gap bullet.');
    } finally {
      setSavingGapBullet(false);
    }
  };

  const handlePolishEasyGapBullet = async () => {
    const baseBullet = startingGapBullets[0];
    if (!baseBullet || !activeGapSkill || polishingGap) return;
    setError(null);
    setPolishingGap(true);
    try {
      const res = await fetch('/api/resumes/refine-bullet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: baseBullet,
          sectionType: selectedPlacement?.kind === 'experience' ? 'experience' : 'project',
          mode: 'action_impact',
          techStackContext: [activeGapSkill],
          targetJdKeywords: [activeGapSkill],
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        options?: Array<{ rewritten_text?: string }>;
        error?: string;
      };
      if (!res.ok || !data.options?.length) {
        setError(data.error || 'Could not polish bullet with AI.');
        return;
      }
      const safe = data.options
        .map((o) => o.rewritten_text || '')
        .filter((candidate) => {
          if (!candidate) return false;
          return checkSuggestionFacts({
            before: baseBullet,
            after: candidate,
            allowedTerms: [activeGapSkill],
            extraFacts: gapDetail ? [gapDetail] : [],
          }).ok;
        });
      if (safe.length === 0) {
        setError('AI rewrite added unverified claims and was blocked by Fact Guard. Use a starting bullet below.');
        return;
      }
      setGapPolishedBullets(safe);
    } catch {
      setError('Network error while polishing bullet.');
    } finally {
      setPolishingGap(false);
    }
  };

  const handleTrimOffRoleSkills = (flagKey: string) => {
    const offRole = normalizedFinalResume.skills.filter((s) =>
      ['wordpress', 'chrome extensions', 'ddgs', 'netlify', 'html5/css3'].includes(
        s.trim().toLowerCase()
      )
    );
    if (offRole.length > 0) {
      const nextHidden = Array.from(new Set([...hiddenSkillIds, ...offRole]));
      setHiddenSkillIds(nextHidden);
      void persistPreferences({ hiddenSkills: nextHidden });
      showToast(`Trimmed ${offRole.length} off-role skills for this job (synced to PDF)`);
    }
    setDismissedTruthIds((prev) => ({ ...prev, [flagKey]: true }));
  };

  const handleToggleCanvasSkill = (skill: string) => {
    const lower = skill.trim().toLowerCase();
    const exists = hiddenSkillIds.some((s) => s.trim().toLowerCase() === lower);
    const nextHidden = exists
      ? hiddenSkillIds.filter((s) => s.trim().toLowerCase() !== lower)
      : [...hiddenSkillIds, skill];
    setHiddenSkillIds(nextHidden);
    void persistPreferences({ hiddenSkills: nextHidden });
  };

  const resolveBaseSectionPath = (sectionPath: string, originalText: string): string => {
    const clean = sectionPath.trim();
    const projMatch = clean.match(/^projects\[(\d+)\]\.bullets\[(\d+)\]$/);
    if (projMatch) {
      const tailoredProj = normalizedFinalResume.projects[Number(projMatch[1])];
      const baseProjIdx = tailoredProj?.name
        ? normalizedBase.projects.findIndex(
            (bp) => bp.name.trim().toLowerCase() === tailoredProj.name.trim().toLowerCase()
          )
        : Number(projMatch[1]);
      if (baseProjIdx >= 0) {
        const bp = normalizedBase.projects[baseProjIdx];
        const bIdx = bp.bullets.findIndex(
          (b) => b.trim().toLowerCase() === originalText.trim().toLowerCase()
        );
        return `projects[${baseProjIdx}].bullets[${bIdx >= 0 ? bIdx : Number(projMatch[2])}]`;
      }
    }
    const expMatch = clean.match(/^experience\[(\d+)\]\.bullets\[(\d+)\]$/);
    if (expMatch) {
      const tailoredExp = normalizedFinalResume.experience[Number(expMatch[1])];
      const baseExpIdx = tailoredExp?.company
        ? normalizedBase.experience.findIndex(
            (be) =>
              be.company.trim().toLowerCase() === tailoredExp.company.trim().toLowerCase() &&
              (be.role ?? '').trim().toLowerCase() === (tailoredExp.role ?? '').trim().toLowerCase()
          )
        : Number(expMatch[1]);
      if (baseExpIdx >= 0) {
        const be = normalizedBase.experience[baseExpIdx];
        const bIdx = be.bullets.findIndex(
          (b) => b.trim().toLowerCase() === originalText.trim().toLowerCase()
        );
        return `experience[${baseExpIdx}].bullets[${bIdx >= 0 ? bIdx : Number(expMatch[2])}]`;
      }
    }
    return clean;
  };

  const handleAddCanvasBullet = async (payload: {
    section: 'experience' | 'projects';
    entryIdx: number;
    label: string;
    text?: string;
  }): Promise<boolean> => {
    const cleanText = payload.text?.trim() ?? '';
    if (cleanText.length < 5) return false;
    setError(null);
    setSaveState('saving');

    // Resolve the true base resume index (safe after reordering!)
    let baseIdx = payload.entryIdx;
    let baseBulletCount = 0;
    if (payload.section === 'projects') {
      const tailoredProj = normalizedFinalResume.projects[payload.entryIdx];
      const matched = tailoredProj?.name
        ? normalizedBase.projects.findIndex(
            (bp) => bp.name.trim().toLowerCase() === tailoredProj.name.trim().toLowerCase()
          )
        : -1;
      baseIdx = matched >= 0 ? matched : payload.entryIdx;
      baseBulletCount = normalizedBase.projects[baseIdx]?.bullets.length ?? 0;
    } else {
      const tailoredExp = normalizedFinalResume.experience[payload.entryIdx];
      const matched = tailoredExp?.company
        ? normalizedBase.experience.findIndex(
            (be) =>
              be.company.trim().toLowerCase() === tailoredExp.company.trim().toLowerCase() &&
              (be.role ?? '').trim().toLowerCase() === (tailoredExp.role ?? '').trim().toLowerCase()
          )
        : -1;
      baseIdx = matched >= 0 ? matched : payload.entryIdx;
      baseBulletCount = normalizedBase.experience[baseIdx]?.bullets.length ?? 0;
    }

    const sectionPath = `${payload.section}[${baseIdx}].bullets[${baseBulletCount}]`;
    try {
      const supabase = createClient();
      const { data: inserted, error: insertErr } = await supabase
        .from('resume_diffs')
        .insert({
          application_id: applicationId,
          user_id: userId,
          section_path: sectionPath,
          original_text: '(New verified bullet)',
          proposed_text: cleanText,
          reasoning: `Added bullet to ${payload.label} in Side-by-Side Studio`,
          approval_status: 'accepted',
        })
        .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
        .single();

      if (insertErr || !inserted) {
        setSaveState('failed');
        setError(insertErr?.message || 'Could not save new bullet.');
        return false;
      }

      dispatch({
        type: 'ADD_DIFF',
        diff: {
          id: inserted.id,
          section_path: inserted.section_path,
          original_text: inserted.original_text,
          suggested_text: inserted.proposed_text,
          rationale: inserted.reasoning,
          diff_type: 'missing_skill',
          status: 'accepted',
        },
      });
      setSaveState('saved');
      triggerFlash([inserted.section_path]);
      showToast(`Added bullet to ${payload.label}`);
      return true;
    } catch {
      setSaveState('failed');
      setError('Network error while saving new bullet.');
      return false;
    }
  };

  const handleCanvasMoveProject = async (fromIdx: number, direction: 'up' | 'down') => {
    const toIdx = direction === 'up' ? fromIdx - 1 : fromIdx + 1;
    const currentIds = normalizedFinalResume.projects.map((p, i) => p.id || `proj-${i}`);
    if (toIdx < 0 || toIdx >= currentIds.length) return;
    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    const suggestedText = JSON.stringify(nextIds);

    setError(null);
    setSaveState('saving');
    try {
      const supabase = createClient();
      const { data: inserted, error: insertErr } = await supabase
        .from('resume_diffs')
        .insert({
          application_id: applicationId,
          user_id: userId,
          section_path: 'projects',
          original_text: 'Original project order',
          proposed_text: suggestedText,
          reasoning: 'Reordered projects in Side-by-Side Studio (reorder_projects)',
          approval_status: 'accepted',
        })
        .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
        .single();

      if (insertErr || !inserted) {
        setSaveState('failed');
        setError(insertErr?.message || 'Could not save project order.');
        return;
      }

      dispatch({
        type: 'ADD_DIFF',
        diff: {
          id: inserted.id,
          section_path: inserted.section_path,
          original_text: inserted.original_text,
          suggested_text: inserted.proposed_text,
          rationale: inserted.reasoning,
          diff_type: 'reorder_items',
          status: 'accepted',
        },
      });
      setSaveState('saved');
      showToast('Saved new project order');
    } catch {
      setSaveState('failed');
      setError('Network error while saving project order.');
    }
  };

  const handleInlineCanvasEdit = (payload: {
    targetId: string;
    sectionPath: string;
    originalText: string;
    newText: string;
  }) => {
    const existing = diffs.find(
      (d) =>
        d.section_path === payload.sectionPath ||
        d.section_path === payload.targetId
    );
    if (existing) {
      dispatch({
        type: 'RESTORE',
        diffs: diffs.map((d) =>
          d.id === existing.id
            ? { ...d, suggested_text: payload.newText, status: 'accepted' as const }
            : d
        ),
      });
    } else {
      dispatch({
        type: 'ADD_DIFF',
        diff: {
          id: `canvas-edit-${payload.targetId}-${Date.now()}`,
          section_path: payload.sectionPath,
          original_text: payload.originalText,
          suggested_text: payload.newText,
          rationale: 'Edited directly in Side-by-Side Studio',
          diff_type: 'rewording',
          status: 'accepted',
        },
      });
    }
    showToast('Updated tailored copy');
  };

  const handleDeleteCanvasItem = async (payload: {
    targetId: string;
    sectionPath: string;
    originalText: string;
  }) => {
    setError(null);
    setSaveState('saving');
    const baseSectionPath = resolveBaseSectionPath(payload.sectionPath, payload.originalText);
    try {
      const supabase = createClient();
      const { data: inserted, error: insertErr } = await supabase
        .from('resume_diffs')
        .insert({
          application_id: applicationId,
          user_id: userId,
          section_path: baseSectionPath,
          original_text: payload.originalText,
          proposed_text: '',
          reasoning: 'Removed in Side-by-Side Studio',
          approval_status: 'accepted',
        })
        .select('id, section_path, original_text, proposed_text, reasoning, approval_status')
        .single();

      if (insertErr || !inserted) {
        setSaveState('failed');
        setError(insertErr?.message || 'Could not remove item.');
        return;
      }

      dispatch({
        type: 'ADD_DIFF',
        diff: {
          id: inserted.id,
          section_path: inserted.section_path,
          original_text: inserted.original_text,
          suggested_text: '',
          rationale: inserted.reasoning,
          diff_type: 'remove',
          status: 'accepted',
        },
      });
      setSaveState('saved');
      showToast('Removed on this copy (use Undo to restore)');
    } catch {
      setSaveState('failed');
      setError('Network error while removing item.');
    }
  };

  const handleReanalyzeWithAi = async () => {
    if (reanalyzingAi) return;
    setError(null);
    setReanalyzingAi(true);
    try {
      const res = await fetch(`/api/applications/${applicationId}/reanalyze`, {
        method: 'POST',
      });
      const data = (await res.json().catch(() => ({}))) as {
        newDiffs?: DiffRow[];
        newDiffsCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not re-analyze requirements.');
        return;
      }
      for (const d of data.newDiffs ?? []) {
        dispatch({ type: 'ADD_DIFF', diff: d });
      }
      const count = data.newDiffsCount ?? 0;
      showToast(
        count > 0
          ? `AI found ${count} new bullet ${count === 1 ? 'suggestion' : 'suggestions'}`
          : 'Requirements & coverage updated'
      );
    } catch {
      setError('Network error while re-analyzing.');
    } finally {
      setReanalyzingAi(false);
    }
  };

  const changedTargetIds = useMemo(() => {
    const ids = new Set<string>();
    const baseBulletTexts = new Set<string>();
    for (const e of normalizedBase.experience) e.bullets.forEach((b) => baseBulletTexts.add(b.trim()));
    for (const p of normalizedBase.projects) p.bullets.forEach((b) => baseBulletTexts.add(b.trim()));
    if (normalizedFinalResume.summary.trim() !== normalizedBase.summary.trim()) {
      ids.add('summary');
    }
    for (const e of normalizedFinalResume.experience) {
      e.bullets.forEach((b, i) => {
        if (!baseBulletTexts.has(b.trim())) {
          ids.add(e.bulletIds?.[i] || `${e.id || 'exp'}-b-${i}`);
        }
      });
    }
    for (const p of normalizedFinalResume.projects) {
      p.bullets.forEach((b, i) => {
        if (!baseBulletTexts.has(b.trim())) {
          ids.add(p.bulletIds?.[i] || `${p.id || 'proj'}-b-${i}`);
        }
      });
    }
    return ids;
  }, [normalizedBase, normalizedFinalResume]);

  const wordDiffsByTargetId = useMemo(() => {
    if (previewMode !== 'changes') return {};
    const map: Record<string, WordDiffSegment[]> = {};
    for (const c of diffReport.changes) {
      map[c.targetId] = c.wordDiff;
    }
    if (hoveredPendingDiff) {
      const targetId = resolveDiffTargetId(hoveredPendingDiff.section_path);
      map[targetId] = computeWordDiff(
        hoveredPendingDiff.original_text,
        hoveredPendingDiff.suggested_text
      );
    }
    return map;
  }, [previewMode, diffReport.changes, hoveredPendingDiff]);

  const hoverMatch = useMemo(() => {
    if (!hoveredKeyword) return null;
    return matchRequirement(normalizedFinalResume, hoveredKeyword.term);
  }, [hoveredKeyword, normalizedFinalResume]);

  useEffect(() => {
    if (!hoverMatch || hoverMatch.hits.length === 0 || !previewContainerRef.current) return;
    const firstId = hoverMatch.hits[0].id;
    const el = previewContainerRef.current.querySelector(`[data-target-id="${firstId}"]`);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [hoverMatch]);

  useEffect(() => {
    if (!hoveredTargetId || studioView !== 'studio' || !originalPaneRef.current) return;
    // Only auto-scroll when panes are side-by-side (lg >= 1024px); on shorter/narrow screens
    // stacked layout would jump the whole page down away from the line you are hovering.
    if (typeof window !== 'undefined' && window.innerWidth < 1024) return;
    const container = originalPaneRef.current;
    const selector = hoveredTargetId.startsWith('skill:')
      ? '[data-target-id="skills"]'
      : `[data-target-id="${hoveredTargetId.replace(/"/g, '\\"')}"]`;
    const el = container.querySelector<HTMLElement>(selector);
    if (!el) return;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const isAbove = elRect.top < containerRect.top + 24;
    const isBelow = elRect.bottom > containerRect.bottom - 24;
    if (isAbove || isBelow) {
      const targetTop = container.scrollTop + (elRect.top - containerRect.top) - containerRect.height / 3;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
  }, [hoveredTargetId, studioView]);

  const emphasisKeywords = useMemo(() => {
    const planWords = Object.values(corePlan.emphasis).flat();
    return Array.from(new Set([...planWords, ...matchedSkills, ...weakSkills].filter(Boolean)));
  }, [corePlan.emphasis, matchedSkills, weakSkills]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    fitResumeToPages(normalizedFinalResume, 1, { seekingLine })
      .then((result) => {
        if (!active) return;
        const blob = new Blob([new Uint8Array(result.pdfBytes)], { type: 'application/pdf' });
        objectUrl = URL.createObjectURL(blob);
        setPdfUrl(objectUrl);
      })
      .catch(() => {
        if (active) setPdfUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [normalizedFinalResume, seekingLine]);

  const unifiedCoverage = useMemo(
    () =>
      computeApplicationCoverage({
        snapshot: normalizedBase,
        parsedJd: parsedJd ?? {
          required_skills: [...matchedSkills, ...weakSkills, ...missingSkills],
        },
        gapAnalysis: {
          matched_required: matchedSkills,
          framing_gaps: weakSkills,
          true_gaps: missingSkills,
        },
        suggestions: diffs.map((d) => ({
          id: d.id,
          section_path: d.section_path,
          original_text: d.original_text,
          proposed_text: d.suggested_text,
          reasoning: d.rationale,
          status: d.status,
          diff_type: d.diff_type ?? undefined,
        })),
      }),
    [normalizedBase, parsedJd, matchedSkills, weakSkills, missingSkills, diffs]
  );

  const baselineCoverage = unifiedCoverage.baselineCoverage ?? baselineScore?.percentage ?? 0;
  const currentCoverage = unifiedCoverage.currentCoverage ?? tailoredScore?.percentage ?? 0;
  const animatedCoverage = useAnimatedScore(currentCoverage);
  const hasRequirements = Boolean(
    unifiedCoverage.requirements.length > 0 || (tailoredScore && baselineScore)
  );

  // Pending inline suggestions for the two-pane workspace (never show rejected items)
  const { pendingDiffsByTargetId, pendingReorderProjects, pendingReorderSkills } = useMemo(() => {
    const byTarget: Record<string, InlinePendingSuggestion> = {};
    let reorderProjects: InlinePendingSuggestion | null = null;
    let reorderSkills: InlinePendingSuggestion | null = null;

    for (const d of diffs) {
      if (d.status !== 'pending' || d.rationale?.startsWith('[reject]')) continue;
      const entry: InlinePendingSuggestion = {
        id: d.id,
        sectionPath: d.section_path,
        originalText: d.original_text,
        suggestedText: formatDiffPreviewText(d, normalizedBase),
        rationale: d.rationale,
        diffType: d.diff_type,
      };
      if (d.diff_type === 'reorder_items' || d.section_path === 'projects') {
        reorderProjects = reorderProjects ?? entry;
        continue;
      }
      if (d.diff_type === 'reorder_skills' || d.section_path === 'skills') {
        reorderSkills = reorderSkills ?? entry;
        continue;
      }
      const targetId = resolveDiffTargetId(d.section_path);
      if (!byTarget[targetId]) {
        byTarget[targetId] = entry;
      }
      if (!byTarget[d.section_path]) {
        byTarget[d.section_path] = entry;
      }
    }
    return {
      pendingDiffsByTargetId: byTarget,
      pendingReorderProjects: reorderProjects,
      pendingReorderSkills: reorderSkills,
    };
  }, [diffs]);

  // Keywords allowed for the double-clicked line's own project or job ONLY
  const allowedKeywordsForTarget = useMemo(() => {
    if (!inlineRewriteTarget) return [];
    const path = inlineRewriteTarget.sectionPath.trim();
    const projMatch = path.match(/^projects\[(\d+)\]/);
    const expMatch = path.match(/^experience\[(\d+)\]/);
    let sourceText = inlineRewriteTarget.text;

    if (projMatch) {
      const idx = Number(projMatch[1]);
      const tailoredProj = normalizedFinalResume.projects[idx];
      const baseProj =
        (tailoredProj?.name
          ? normalizedBase.projects.find(
              (bp) => bp.name.trim().toLowerCase() === tailoredProj.name.trim().toLowerCase()
            )
          : undefined) ?? normalizedBase.projects[idx];
      if (baseProj) {
        sourceText = [baseProj.name, baseProj.description, ...(baseProj.tech ?? []), ...(baseProj.bullets ?? [])]
          .filter(Boolean)
          .join(' ');
      }
    } else if (expMatch) {
      const idx = Number(expMatch[1]);
      const tailoredExp = normalizedFinalResume.experience[idx];
      const baseExp =
        (tailoredExp?.company
          ? normalizedBase.experience.find(
              (be) =>
                be.company.trim().toLowerCase() === tailoredExp.company.trim().toLowerCase() &&
                be.role.trim().toLowerCase() === (tailoredExp.role ?? '').trim().toLowerCase()
            )
          : undefined) ?? normalizedBase.experience[idx];
      if (baseExp) {
        sourceText = [baseExp.role, baseExp.company, ...(baseExp.bullets ?? [])].filter(Boolean).join(' ');
      }
    } else {
      sourceText = [normalizedBase.summary, ...(normalizedBase.skills ?? [])]
        .filter(Boolean)
        .join(' ');
    }

    const fromItem = dictionaryTermsIn(sourceText);
    const lowerText = inlineRewriteTarget.text.toLowerCase();
    return Array.from(new Set(fromItem)).filter((term) => !lowerText.includes(term.toLowerCase()));
  }, [inlineRewriteTarget, normalizedBase, normalizedFinalResume]);

  return (
    <div className="min-h-screen w-full overflow-x-hidden lg:h-screen lg:overflow-hidden flex flex-col bg-[#F7FAF8] text-[#181C1C] font-body antialiased">
      {/* Top Navigation Bar (64px) */}
      <header className="sticky top-0 z-30 min-h-16 bg-white border-b border-[#BDC9C6]">
        <div className="max-w-[1440px] h-full mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-0">
            <Link
              href="/jobs"
              aria-label="Back to Jobs"
              className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-[#3E4947] hover:bg-[#F1F4F3] hover:text-[#181C1C] transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                arrow_back
              </span>
            </Link>

            <h1 className="font-display text-[16px] sm:text-[18px] font-semibold text-[#181C1C] min-w-0 truncate max-w-[180px] sm:max-w-[320px] xl:max-w-[420px]">
              {roleTitle}, {companyName}
            </h1>

            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                saveState === 'saved'
                  ? 'bg-[#CCFBF1] text-[#115E59]'
                  : saveState === 'failed'
                    ? 'bg-[#FFDADA] text-[#68001A]'
                    : 'bg-[#EBEFED] text-[#3E4947]'
              }`}
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                {saveState === 'saved'
                  ? 'check_circle'
                  : saveState === 'failed'
                    ? 'error'
                    : 'sync'}
              </span>
              <span>
                {saveState === 'saved' ? 'Saved' : saveState === 'failed' ? 'Failed' : 'Saving…'}
              </span>
            </span>

            {baseResumeId && (
              <Link
                href={`/resumes/${baseResumeId}`}
                className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-[#3E4947] hover:bg-[#F1F4F3] hover:text-[#181C1C]"
              >
                Base resume
              </Link>
            )}

            <span
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                eligible
                  ? 'bg-[#E8F3F0] text-[#003733]'
                  : 'bg-[#FEF3C7] text-[#78350F]'
              }`}
            >
              <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                {eligible ? 'verified' : 'warning'}
              </span>
              <span>{eligible ? 'Eligible' : 'Check Eligibility'}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            {past.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#BDC9C6] bg-white hover:bg-[#F1F4F3] text-[12px] font-medium text-[#181C1C] transition-colors"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  undo
                </span>
                <span>Undo</span>
              </button>
            )}

            {savedCopy ? (
              <Link
                href={`/resumes/${savedCopy.id}`}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#CCFBF1] border border-[#0F766E]/30 text-[#115E59] text-[12px] font-semibold"
              >
                Saved in My Resumes →
              </Link>
            ) : (
              <button
                type="button"
                disabled={savingCopy}
                onClick={handleSaveToMyResumes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-[#181C1C] border border-[#BDC9C6] hover:bg-[#F1F4F3] text-[12px] font-medium disabled:opacity-50 transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  bookmark_add
                </span>
                <span className="hidden sm:inline">{savingCopy ? 'Saving…' : 'Save copy'}</span>
              </button>
            )}

            <select
              id="prep-app-status"
              name="prepAppStatus"
              aria-label="Application status"
              value={appStatus}
              disabled={updatingStatus}
              onChange={async (e) => {
                const next = e.target.value as PrepStatusLabel;
                const prev = appStatus;
                setAppStatus(next);
                setUpdatingStatus(true);
                try {
                  const res = await fetch(`/api/applications/${applicationId}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: next.toLowerCase() }),
                  });
                  if (!res.ok) {
                    setAppStatus(prev);
                    showToast('Could not update application status', undefined, false);
                    return;
                  }
                  showToast(`Status updated to ${next}`, undefined, false);
                } catch {
                  setAppStatus(prev);
                  showToast('Network error updating status', undefined, false);
                } finally {
                  setUpdatingStatus(false);
                }
              }}
              className={`h-[30px] px-2.5 rounded-lg border text-[12px] font-medium focus:outline-none focus:ring-2 focus:ring-[#005C55]/25 cursor-pointer disabled:opacity-50 ${PREP_STATUS_CLASS[appStatus]}`}
            >
              {PREP_STATUS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>

            {appStatus === 'Rejected' && (
              <button
                type="button"
                onClick={() => setAutopsyOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FFE4E6] text-[#9F1239] border border-[#FECDD3] hover:bg-[#FECDD3] text-[12px] font-medium transition-colors"
              >
                <span>{hasAutopsy ? 'View autopsy' : 'Autopsy'}</span>
              </button>
            )}

            {downloadBlocked ? (
              <button
                type="button"
                onClick={() => {
                  setStudioView('fixes');
                  setLeftTab('credibility');
                  showToast(
                    criticalTruthCount > 0
                      ? `Resolve ${criticalTruthCount} critical Truth flag(s) before downloading.`
                      : 'Confirm the Truth check before downloading.',
                    undefined,
                    false
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#FEF3C7] text-[#78350F] border border-[#B45309]/40 hover:bg-[#FDE68A] text-[12px] font-medium transition-colors"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  gpp_maybe
                </span>
                <span>Review Truth to Download</span>
              </button>
            ) : (
              <Link
                href={`/api/export/${applicationId}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-[#181C1C] border border-[#BDC9C6] hover:bg-[#F1F4F3] text-[12px] font-medium transition-colors"
              >
                <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                  download
                </span>
                <span>Download PDF</span>
              </Link>
            )}

            <Link
              href={`/arena/${applicationId}/setup`}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium transition-colors"
            >
              <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                mic
              </span>
              <span>Interview setup</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Summary Strip under Top Bar */}
      <div className="bg-[#F1F4F3] border-b border-[#BDC9C6]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            {hasRequirements ? (
              <>
                <span className="font-display text-[22px] font-semibold text-[#181C1C] tabular-nums transition-colors">
                  {animatedCoverage}%
                </span>
                {coreRequirements.length > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-full font-mono text-[10.5px] font-semibold uppercase tracking-wider border ${
                      fitSummary.band === 'strong'
                        ? 'bg-[#E8F3F0] border-[#0F766E]/40 text-[#003733]'
                        : fitSummary.band === 'partial'
                          ? 'bg-white border-[#BDC9C6] text-[#181C1C]'
                          : 'bg-[#FEF3C7] border-[#B45309]/40 text-[#78350F]'
                    }`}
                  >
                    {fitSummary.band === 'strong'
                      ? 'Strong fit'
                      : fitSummary.band === 'partial'
                        ? 'Partial fit'
                        : 'Weak fit'}
                  </span>
                )}
                {deltaFlash && (
                  <span className="delta-badge px-1.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#115E59] font-mono text-[11px] font-bold">
                    {deltaFlash}
                  </span>
                )}
                <span className="text-[13px] text-[#3E4947]">
                  keyword coverage, was {baselineCoverage}%
                </span>
              </>
            ) : (
              <span className="text-[13px] font-medium text-[#3E4947]">
                No requirements found
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#3E4947] tabular-nums">
            <div
              role="group"
              aria-label="Workspace view"
              className="inline-flex rounded-lg bg-white p-0.5 border border-[#BDC9C6]"
            >
              <button
                type="button"
                onClick={() => setStudioView('studio')}
                className={`px-2.5 py-1 rounded text-[11.5px] font-medium transition-colors ${
                  studioView === 'studio'
                    ? 'bg-[#005C55] text-white'
                    : 'text-[#3E4947] hover:text-[#181C1C]'
                }`}
              >
                Side-by-Side Edit
              </button>
              <button
                type="button"
                onClick={() => setStudioView('fixes')}
                className={`px-2.5 py-1 rounded text-[11.5px] font-medium transition-colors ${
                  studioView === 'fixes'
                    ? 'bg-[#005C55] text-white'
                    : 'text-[#3E4947] hover:text-[#181C1C]'
                }`}
              >
                JD Match & Fixes
              </button>
            </div>
            <span>
              {safeApplyIds.length} safe {safeApplyIds.length === 1 ? 'change' : 'changes'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{needsReviewCount} needs review</span>
            <span aria-hidden="true">·</span>
            <span>{`${liveMissing.length} ${liveMissing.length === 1 ? 'gap' : 'gaps'}`}</span>
          </div>
        </div>
      </div>

      {studioView === 'studio' ? (
        <main className="flex-1 lg:min-h-0 lg:overflow-hidden max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-5 flex flex-col lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-6 items-start lg:items-stretch">
          <div
            role="tablist"
            aria-label="Mobile workspace view"
            className="lg:hidden w-full grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#EBEFED] border border-[#BDC9C6]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'edit'}
              onClick={() => setMobilePane('edit')}
              className={`py-1.5 rounded-md text-[12px] font-medium transition-colors ${
                mobilePane === 'edit' ? 'bg-white text-[#181C1C] shadow-sm' : 'text-[#3E4947]'
              }`}
            >
              Edit
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === 'original'}
              onClick={() => setMobilePane('original')}
              className={`py-1.5 rounded-md text-[12px] font-medium transition-colors ${
                mobilePane === 'original' ? 'bg-white text-[#181C1C] shadow-sm' : 'text-[#3E4947]'
              }`}
            >
              Original
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={() => setStudioView('fixes')}
              className="py-1.5 rounded-md text-[12px] font-medium text-[#3E4947] transition-colors"
            >
              JD Match
            </button>
          </div>

          <section
            aria-label="Editable tailored resume canvas"
            className={`${mobilePane === 'edit' ? 'flex' : 'hidden'} lg:flex w-full min-w-0 lg:h-full lg:overflow-y-auto lg:pr-2 pb-6 flex-col gap-3`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#003733]">
                  Tailored (Editable)
                </span>
                <span className="text-[11px] text-[#6E7977]">
                  Double-click any line to edit or refine
                </span>
              </div>
              {hiddenSkillIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setHiddenSkillIds([]);
                    void persistPreferences({ hiddenSkills: [] });
                  }}
                  className="text-[11px] font-medium text-[#005C55] hover:underline"
                >
                  Restore {hiddenSkillIds.length} hidden skill{hiddenSkillIds.length === 1 ? '' : 's'}
                </button>
              )}
            </div>
            <TailoredCanvas
              resume={normalizedFinalResume}
              hiddenSkills={hiddenSkillIds}
              seekingLine={seekingLine}
              changedTargetIds={changedTargetIds}
              flashingTargetIds={flashingTargetIds}
              pendingDiffsByTargetId={pendingDiffsByTargetId}
              pendingReorderProjects={pendingReorderProjects}
              pendingReorderSkills={pendingReorderSkills}
              savingDiffId={savingId}
              hoveredTargetId={hoveredTargetId}
              onHoverTargetId={setHoveredTargetId}
              onAcceptDiff={(diffId) => updateDiffStatus(diffId, 'accepted')}
              onSkipDiff={(diffId) => updateDiffStatus(diffId, 'rejected')}
              onDoubleClickTarget={(target) => {
                setInlineRewriteTarget(target);
                setInlineRewriteTool('edit');
                setInlineRewriteMode('tighten');
                setInlineDraftText(target.text);
                setInlineRewriteOptions([]);
                setInlineRewriteInstruction('');
              }}
              onInlineEdit={handleInlineCanvasEdit}
              onDeleteItem={handleDeleteCanvasItem}
              onAddBullet={handleAddCanvasBullet}
              onMoveProject={handleCanvasMoveProject}
              onToggleSkill={handleToggleCanvasSkill}
            />
          </section>

          <aside
            ref={originalPaneRef}
            aria-label="Original master resume reference"
            className={`${mobilePane === 'original' ? 'flex' : 'hidden'} lg:flex w-full min-w-0 lg:h-full lg:overflow-y-auto lg:pr-1 pb-6 flex-col gap-3`}
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#3E4947]">
                Original Master (Locked)
              </span>
              <button
                type="button"
                onClick={() => setStudioView('fixes')}
                className="text-[11.5px] font-medium text-[#005C55] hover:underline"
              >
                Open JD Match & Fixes →
              </button>
            </div>
            <InteractiveA4Preview
              resume={normalizedBase}
              highlightTerm={hoveredKeyword?.term ?? null}
              hoveredTargetId={hoveredTargetId}
              onHoverTargetId={setHoveredTargetId}
            />
          </aside>
        </main>
      ) : (
      /* Main 2-Column Layout: Balanced Controls + Full A4 Resume (independently scrollable on desktop) */
      <main className="flex-1 lg:min-h-0 lg:overflow-hidden max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-6 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-5 xl:gap-7 items-start lg:items-stretch">
        {/* LEFT COLUMN */}
        <section
          aria-label="Match review controls"
          className="w-full min-w-0 lg:h-full lg:overflow-y-auto lg:pr-2 pb-6 flex flex-col gap-4"
        >
          {/* Fit Banner */}
          {coreRequirements.length > 0 && (
            <div
              className={`rounded-xl border px-4 py-3 flex flex-col gap-1 ${
                fitSummary.band === 'strong'
                  ? 'bg-[#E8F3F0]/75 border-[#0F766E]/35 text-[#003733]'
                  : fitSummary.band === 'partial'
                    ? 'bg-white border-[#BDC9C6] text-[#181C1C]'
                    : 'bg-[#FEF3C7]/60 border-[#B45309]/40 text-[#78350F]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider">
                  {fitSummary.band === 'strong'
                    ? 'Strong fit'
                    : fitSummary.band === 'partial'
                      ? 'Partial fit'
                      : 'Weak fit'}{' '}
                  · {fitSummary.mustCoverage}% must-haves
                </span>
              </div>
              <p className="text-[12.5px] font-medium leading-snug">{fitSummary.headline}</p>
              {fitSummary.advice.length > 0 && (
                <p className="text-[11.5px] opacity-90">{fitSummary.advice[0]}</p>
              )}
            </div>
          )}

          {/* Left Tabs (Gaps never mixed into Changes) */}
          <div role="tablist" aria-label="Match review tabs" className="grid grid-cols-2 sm:grid-cols-4 border-b border-[#BDC9C6]">
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'changes'}
              onClick={() => setLeftTab('changes')}
              className={`pb-2.5 text-center border-b-2 text-[12px] font-medium transition-colors ${
                leftTab === 'changes'
                  ? 'border-[#005C55] text-[#005C55]'
                  : 'border-transparent text-[#3E4947] hover:text-[#181C1C]'
              }`}
            >
              Changes {safeOnlyDiffs.length}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'requirements'}
              onClick={() => setLeftTab('requirements')}
              className={`pb-2.5 text-center border-b-2 text-[12px] font-medium transition-colors ${
                leftTab === 'requirements'
                  ? 'border-[#005C55] text-[#005C55]'
                  : 'border-transparent text-[#3E4947] hover:text-[#181C1C]'
              }`}
            >
              Requirements {liveProvenOrMentioned.length + liveListedOnly.length + liveMissing.length}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'gaps'}
              onClick={() => setLeftTab('gaps')}
              className={`pb-2.5 text-center border-b-2 text-[12px] font-medium transition-colors ${
                leftTab === 'gaps'
                  ? 'border-[#005C55] text-[#005C55]'
                  : 'border-transparent text-[#3E4947] hover:text-[#181C1C]'
              }`}
            >
              Gaps {liveMissing.length}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leftTab === 'credibility'}
              onClick={() => setLeftTab('credibility')}
              className={`pb-2.5 text-center border-b-2 text-[12px] font-medium transition-colors ${
                leftTab === 'credibility'
                  ? 'border-[#005C55] text-[#005C55]'
                  : 'border-transparent text-[#3E4947] hover:text-[#181C1C]'
              }`}
            >
              Truth {truthFlags.length}
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-[#FFDAD6] border border-[#BA1A1A]/25 text-[12px] text-[#93000A]">
              {error}
            </div>
          )}

          {/* TAB 1: CHANGES */}
          {leftTab === 'changes' && (
            <div className="flex flex-col gap-3">
              {safeOnlyDiffs.length === 0 ? (
                liveMissing.length > liveProvenOrMentioned.length ? (
                  <div className="rounded-xl bg-[#FEF3C7]/45 border border-[#B45309]/40 p-5 flex flex-col gap-3">
                    <div>
                      <p className="text-[13.5px] font-semibold text-[#78350F]">
                        This job needs several skills your resume doesn&apos;t show
                      </p>
                      <p className="text-[12px] text-[#78350F]/90 mt-1">
                        {liveMissing.length} required skills have no evidence in your bullets yet, so Trace made no fabricated rewrites.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setLeftTab('gaps')}
                        className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium transition-colors"
                      >
                        Answer the gaps →
                      </button>
                      <Link
                        href="/jobs"
                        className="px-3.5 py-1.5 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3] text-[12px] font-medium transition-colors"
                      >
                        Choose another job
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-white border border-[#BDC9C6] p-6 text-center text-[13px] text-[#3E4947]">
                    No proposed changes for this application. Your resume is ready to export.
                  </div>
                )
              ) : (
                safeOnlyDiffs.map((d) => {
                  const targetId = resolveDiffTargetId(d.section_path);
                  const isHighlighted = hoveredTargetId === targetId;
                  const sectionLabel = formatSectionLabel(d.section_path, normalizedBase);
                  const displayAfter = formatDiffPreviewText(d, normalizedBase);

                  if (d.status === 'accepted') {
                    const typeBadge =
                      d.diff_type === 'remove'
                        ? 'Removed'
                        : d.diff_type === 'missing_skill'
                          ? 'Verified Gap'
                          : d.section_path === 'basics.title'
                            ? 'Headline'
                            : d.section_path === 'summary'
                              ? 'Summary'
                              : 'Rewording';
                    return (
                      <div
                        key={d.id}
                        onMouseEnter={() => setHoveredTargetId(targetId)}
                        onMouseLeave={() => setHoveredTargetId(null)}
                        className={`change-card rounded-xl bg-white border border-[#0F766E]/35 px-4 py-3 flex flex-col gap-1.5 ${
                          isHighlighted ? 'is-highlighted' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[12px] font-semibold text-[#181C1C] truncate">
                              {sectionLabel}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[#E8F3F0] text-[#005C55] font-mono text-[10px] font-medium shrink-0">
                              {typeBadge}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="inline-flex items-center gap-1 text-[#115E59] text-[11px] font-medium">
                              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                check
                              </span>
                              Accepted
                            </span>
                            <button
                              type="button"
                              disabled={savingId === d.id}
                              onClick={() => updateDiffStatus(d.id, 'pending')}
                              className="text-[11px] font-medium text-[#005C55] hover:underline disabled:opacity-50"
                            >
                              Undo
                            </button>
                          </div>
                        </div>
                        {d.diff_type === 'remove' ? (
                          <p className="text-[11.5px] text-[#6E7977] line-through">
                            {d.original_text.replace(/\*\*/g, '')}
                          </p>
                        ) : (
                          <p className="text-[11.5px] text-[#181C1C] leading-snug">
                            {renderRichTailoredText(displayAfter, {
                              highlightTerm: hoveredKeyword?.term ?? null,
                              emphasisKeywords,
                              emphasize: emphasizeKeywords,
                              variant: 'diff',
                            })}
                          </p>
                        )}
                        {d.rationale && (
                          <p className="text-[11px] text-[#5A6563] leading-snug">
                            {d.rationale.replace(/\s*\(reorder_(?:projects|skills|bullets|experience)\)/gi, '')}
                          </p>
                        )}
                      </div>
                    );
                  }

                  if (d.status === 'rejected') {
                    return (
                      <div
                        key={d.id}
                        className="change-card rounded-xl bg-[#F1F4F3] border border-[#BDC9C6] px-4 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-[12px] font-medium text-[#3E4947] truncate">
                            {sectionLabel}
                          </span>
                          <span className="text-[11px] text-[#6E7977]">Rejected</span>
                        </div>
                        <button
                          type="button"
                          disabled={savingId === d.id}
                          onClick={() => updateDiffStatus(d.id, 'pending')}
                          className="px-2.5 py-1 rounded border border-[#BDC9C6] bg-white text-[11px] font-medium text-[#181C1C] hover:bg-[#EBEFED] disabled:opacity-50"
                        >
                          Restore
                        </button>
                      </div>
                    );
                  }

                  return (
                    <article
                      key={d.id}
                      onMouseEnter={() => {
                        setHoveredTargetId(targetId);
                        setHoveredDiffId(d.id);
                      }}
                      onMouseLeave={() => {
                        setHoveredTargetId(null);
                        setHoveredDiffId(null);
                      }}
                      className={`change-card rounded-xl bg-white border border-[#BDC9C6] p-4 flex flex-col gap-2.5 ${
                        isHighlighted ? 'is-highlighted' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-[#181C1C]">
                          {sectionLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#78350F] text-[11px] font-medium">
                          Pending
                        </span>
                      </div>

                      <div className="flex flex-col gap-1.5 text-[12px] leading-relaxed">
                        {d.original_text && (
                          <p className="text-[#3E4947] line-through bg-[#FFDADA]/45 rounded-sm px-2 py-1">
                            {renderWeakVerbs(d.original_text, displayAfter)}
                          </p>
                        )}
                        <p className="text-[#181C1C] bg-[#E8F3F0] rounded-sm px-2 py-1">
                          {renderRichTailoredText(displayAfter, {
                            highlightTerm: hoveredKeyword?.term ?? null,
                            emphasisKeywords,
                            emphasize: emphasizeKeywords,
                            variant: 'diff',
                          })}
                        </p>
                      </div>

                      {d.rationale && (
                        <p className="text-[11.5px] text-[#3E4947] leading-snug">
                          {d.rationale.replace(/\s*\(reorder_(?:projects|skills|bullets|experience)\)/gi, '')}
                        </p>
                      )}

                      <div className="flex items-center gap-1.5 pt-0.5">
                        <button
                          type="button"
                          disabled={savingId === d.id}
                          onClick={() => updateDiffStatus(d.id, 'rejected')}
                          className="px-3 py-1 rounded-lg border border-[#BDC9C6] text-[#181C1C] hover:bg-[#FFDADA] text-[12px] font-medium disabled:opacity-50 transition-colors"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={savingId === d.id}
                          onClick={() => updateDiffStatus(d.id, 'accepted')}
                          className="px-3 py-1 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium disabled:opacity-50 transition-colors"
                        >
                          Accept
                        </button>
                      </div>
                    </article>
                  );
                })
              )}

              {/* One Primary Button on Left */}
              <div className="pt-1 flex flex-col gap-1.5">
                <button
                  type="button"
                  disabled={applyingAll || safeApplyIds.length === 0}
                  onClick={approveSafeChanges}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] disabled:opacity-45 text-[13px] font-medium transition-colors"
                >
                  {applyingAll
                    ? 'Applying safe changes…'
                    : safeApplyIds.length > 0
                      ? `Apply all safe changes (${safeApplyIds.length})`
                      : 'All safe changes applied'}
                </button>
                <p className="text-[11.5px] text-[#3E4947] text-center">
                  Gaps and flagged items stay out. Undo is always available.
                </p>
              </div>

              {/* Add tailored bullet with AI */}
              <div className="rounded-xl bg-white border border-[#BDC9C6] p-4 flex flex-col gap-2.5 mt-1">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[12.5px] font-semibold text-[#181C1C]">
                      Add a tailored bullet with AI
                    </h3>
                    <p className="text-[11.5px] text-[#3E4947]">
                      Draft a fact-locked bullet for an existing role or project.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddBulletOpen((prev) => !prev)}
                    className="px-2.5 py-1 rounded-lg border border-[#BDC9C6] bg-white hover:bg-[#F1F4F3] text-[11.5px] font-medium text-[#181C1C] shrink-0"
                  >
                    {addBulletOpen ? 'Close' : '+ Add bullet'}
                  </button>
                </div>

                {addBulletOpen && (
                  <form onSubmit={handleAddTailoredBullet} className="flex flex-col gap-2.5 pt-2 border-t border-[#EBEFED]">
                    {targetEntryOptions.length > 0 ? (
                      <Field label="Target role or project">
                        <Select
                          value={bulletTarget || targetEntryOptions[0]?.label || ''}
                          onChange={(e) => setBulletTarget(e.target.value)}
                        >
                          {targetEntryOptions.map((opt) => (
                            <option key={opt.label} value={opt.label}>
                              {opt.label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    ) : (
                      <Field label="Target role or project">
                        <TextInput
                          type="text"
                          placeholder="e.g. Aura Web Labs — Full-Stack Developer"
                          value={bulletTarget}
                          onChange={(e) => setBulletTarget(e.target.value)}
                        />
                      </Field>
                    )}

                    <Field label="What did you build or achieve?">
                      <Textarea
                        rows={2}
                        value={bulletDraft}
                        onChange={(e) => setBulletDraft(e.target.value)}
                        placeholder="e.g. Built Playwright end-to-end tests for checkout flows..."
                      />
                    </Field>

                    {aiBulletOptions.length > 1 && (
                      <div className="flex flex-col gap-1">
                        <span className="text-[10.5px] font-mono uppercase text-[#6E7977]">
                          AI Suggestions:
                        </span>
                        {aiBulletOptions.map((opt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setBulletDraft(opt)}
                            className="text-left p-2 rounded-lg border border-[#BDC9C6] bg-[#F7FAF8] hover:border-[#005C55] text-[11.5px] text-[#181C1C]"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={draftingBullet}
                        onClick={handleDraftBulletWithAi}
                        className="px-3 py-1.5 rounded-lg border border-[#005C55] text-[#005C55] hover:bg-[#E8F3F0] text-[12px] font-medium disabled:opacity-50"
                      >
                        {draftingBullet ? 'Drafting…' : 'Draft with AI'}
                      </button>
                      <button
                        type="submit"
                        disabled={addingBullet}
                        className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium disabled:opacity-50"
                      >
                        {addingBullet ? 'Adding…' : 'Add to resume'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: REQUIREMENTS (Live from tailored resume) */}
          {leftTab === 'requirements' && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="font-mono text-[10.5px] text-[#3E4947]">
                  {liveProvenOrMentioned.length} proven/mentioned · {liveListedOnly.length} listed · {liveMissing.length} missing
                </span>
                <button
                  type="button"
                  disabled={reanalyzingAi}
                  onClick={handleReanalyzeWithAi}
                  className="text-[11.5px] font-medium text-[#005C55] hover:underline disabled:opacity-50"
                >
                  {reanalyzingAi ? 'Re-analyzing…' : '✨ Re-analyze with AI'}
                </button>
              </div>
              <div className="rounded-xl bg-white border border-[#BDC9C6] divide-y divide-[#EBEFED] overflow-hidden">
                {liveProvenOrMentioned.map((ev) => (
                  <button
                    key={`req-m-${ev.name}`}
                    type="button"
                    onMouseEnter={() => setHoveredKeyword({ term: ev.name, kind: 'matched' })}
                    onMouseLeave={() => setHoveredKeyword(null)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#E8F3F0] flex items-center justify-between gap-2 transition-colors"
                  >
                    <div>
                      <p className="text-[12.5px] font-medium text-[#181C1C]">{ev.name}</p>
                      <p className="text-[11px] text-[#3E4947]">Hover to highlight proof on A4</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#CCFBF1] text-[#115E59] text-[11px] font-medium shrink-0">
                      {ev.grade}
                    </span>
                  </button>
                ))}

                {liveListedOnly.map((ev) => (
                  <button
                    key={`req-w-${ev.name}`}
                    type="button"
                    onMouseEnter={() => setHoveredKeyword({ term: ev.name, kind: 'weak' })}
                    onMouseLeave={() => setHoveredKeyword(null)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#FEF3C7]/40 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div>
                      <p className="text-[12.5px] font-medium text-[#181C1C]">{ev.name}</p>
                      <p className="text-[11px] text-[#3E4947]">Listed in Skills — add bullet proof if used</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#78350F] text-[11px] font-medium shrink-0">
                      Listed only
                    </span>
                  </button>
                ))}

                {liveMissing.map((s) => (
                  <div
                    key={`req-x-${s}`}
                    className="px-4 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-[12.5px] font-medium text-[#181C1C]">{s}</p>
                      <p className="text-[11px] text-[#3E4947]">Not found in resume</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEvidenceSkill(s);
                        setLeftTab('gaps');
                      }}
                      className="px-2 py-0.5 rounded-full bg-[#FFDADA] text-[#68001A] text-[11px] font-medium shrink-0 hover:opacity-85"
                    >
                      Missing
                    </button>
                  </div>
                ))}

                {liveEvidence.length === 0 && (
                  <div className="p-5 text-center text-[12.5px] text-[#3E4947]">
                    No requirements found for this job description.
                  </div>
                )}
              </div>

              {hoveredKeyword && hoverMatch && (
                <div className="anim-toast-in rounded-lg bg-[#181C1C] text-white p-3 flex flex-col gap-1">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#A3FAEF]">
                    {hoverMatch.grade.toUpperCase()} · {hoverMatch.hits.length} hit
                    {hoverMatch.hits.length === 1 ? '' : 's'}
                  </span>
                  <p className="text-[12px] text-[#EBEFED]">
                    {hoverMatch.grade === 'Missing'
                      ? `Add real experience proof in the Gaps tab before including ${hoveredKeyword.term}.`
                      : `Matched via ${hoverMatch.matchedVariants.join(', ')} — spotlighting on the A4 preview.`}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: GAPS (Fact-Locked Verification Only — unproven skills never enter Technical Skills) */}
          {leftTab === 'gaps' && (
            <div className="flex flex-col gap-3">
              {liveMissing.length === 0 ? (
                <div className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col items-center gap-2 text-center text-[13px] text-[#115E59]">
                  <p>All missing skill gaps are addressed on this tailored resume.</p>
                  <button
                    type="button"
                    disabled={reanalyzingAi}
                    onClick={handleReanalyzeWithAi}
                    className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium disabled:opacity-50"
                  >
                    {reanalyzingAi ? 'Re-analyzing with AI…' : '✨ Re-analyze Requirements with AI'}
                  </button>
                </div>
              ) : (
                <>
                  <div className="rounded-xl bg-[#E8F3F0]/60 border border-[#005C55]/25 px-3.5 py-2.5 text-[11.5px] text-[#003733]">
                    {fitSummary.band === 'weak'
                      ? 'Weak fit. Answer only where you really have the experience.'
                      : 'Answer only where you really have the experience.'}
                  </div>

                  {/* Special case: Listed-only skills (e.g., Git) */}
                  {liveListedOnly.length > 0 && (
                    <div className="rounded-xl bg-white border border-[#BDC9C6] p-3.5 flex flex-col gap-2">
                      <span className="text-[11.5px] font-medium text-[#181C1C]">
                        Listed in skills only — add where you used them:
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {liveListedOnly.map((ev) => (
                          <button
                            key={`listed-gap-${ev.name}`}
                            type="button"
                            onClick={() => {
                              setEvidenceSkill(ev.name);
                              setGapPlacementIdx(0);
                              setGapPolishedBullets([]);
                            }}
                            className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-[#005C55]/40 bg-[#E8F3F0]/50 text-[#003733] hover:bg-[#E8F3F0]"
                          >
                            Where have you used {ev.name}?
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Multi-select quick add to Skills (listed only in Truth) */}
                  <div className="rounded-xl bg-white border border-[#BDC9C6] p-3.5 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#3E4947] font-semibold">
                        Quick add to Skills (listed only)
                      </span>
                      <button
                        type="button"
                        disabled={quickGapSkills.length === 0 || addingQuickGapSkills}
                        onClick={async () => {
                          setAddingQuickGapSkills(true);
                          const res = await fetch(`/api/applications/${applicationId}/verify-skill`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ skillsOnly: quickGapSkills }),
                          });
                          const data = (await res.json().catch(() => ({}))) as { diff?: DiffRow; error?: string };
                          setAddingQuickGapSkills(false);
                          if (!res.ok || !data.diff) {
                            setError(data.error || 'Could not add selected skills.');
                            return;
                          }
                          dispatch({ type: 'ADD_DIFF', diff: { ...data.diff, status: 'accepted' } });
                          showToast(`Added ${quickGapSkills.join(', ')} to Skills (listed only)`);
                          setQuickGapSkills([]);
                        }}
                        className="px-2.5 py-1 rounded bg-[#005C55] text-white text-[11px] font-medium hover:bg-[#0F766E] disabled:opacity-40"
                      >
                        {addingQuickGapSkills ? 'Adding…' : `Add selected to Skills${quickGapSkills.length ? ` (${quickGapSkills.length})` : ''}`}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {liveMissing.map((s) => {
                        const checked = quickGapSkills.includes(s);
                        return (
                          <button
                            key={`qtab-${s}`}
                            type="button"
                            onClick={() =>
                              setQuickGapSkills((prev) =>
                                prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
                              )
                            }
                            className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                              checked
                                ? 'bg-[#005C55] border-[#005C55] text-white'
                                : 'bg-[#F7FAF8] border-[#BDC9C6] text-[#181C1C] hover:border-[#005C55]'
                            }`}
                          >
                            {checked ? '✓ ' : '+ '}{s}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Grouped Missing Skills */}
                  <div className="rounded-xl bg-white border border-[#BDC9C6] p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#3E4947] font-semibold">
                        Grouped gaps ({groupedGaps.length} {groupedGaps.length === 1 ? 'area' : 'areas'})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const next = { ...gapDecisions };
                          for (const s of liveMissing) {
                            if (!next[s]) next[s] = 'not_me';
                          }
                          setGapDecisions(next);
                          showToast('Marked remaining gaps as Not me');
                        }}
                        className="text-[11.5px] font-medium text-[#3E4947] hover:text-[#181C1C] underline"
                      >
                        Not me for all remaining
                      </button>
                    </div>

                    <div className="flex flex-col gap-2.5">
                      {groupedGaps.map((grp) => (
                        <div key={grp.family} className="rounded-lg border border-[#EBEFED] bg-[#F7FAF8]/60 p-2.5 flex flex-col gap-1.5">
                          <span className="text-[11.5px] font-semibold text-[#181C1C]">{grp.family}</span>
                          <div className="flex flex-wrap gap-1.5">
                            {grp.requirements.map((req) => {
                              const s = req.name;
                              const decision = gapDecisions[s];
                              const active = activeGapSkill === s;
                              return (
                                <button
                                  key={`gap-chip-${s}`}
                                  type="button"
                                  onClick={() => {
                                    setEvidenceSkill(s);
                                    setGapPlacementIdx(0);
                                    setGapPolishedBullets([]);
                                  }}
                                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                                    active
                                      ? 'bg-[#FEF3C7] border-[#B45309] text-[#78350F]'
                                      : decision === 'used'
                                        ? 'bg-[#CCFBF1] border-[#0F766E]/40 text-[#115E59]'
                                        : decision
                                          ? 'bg-[#EBEFED] border-[#BDC9C6] text-[#6E7977] line-through'
                                          : 'bg-white border-[#BDC9C6] text-[#3E4947] hover:border-[#B45309]'
                                  }`}
                                >
                                  {s}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                const first = grp.requirements[0]?.name;
                                if (first) {
                                  setEvidenceSkill(first);
                                  setGapPlacementIdx(0);
                                  setGapPolishedBullets([]);
                                }
                              }}
                              className="px-2 py-0.5 rounded border border-[#005C55]/40 bg-white text-[#003733] text-[10.5px] font-medium hover:bg-[#E8F3F0]"
                            >
                              Used it
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = { ...gapDecisions };
                                grp.requirements.forEach((r) => { next[r.name] = 'learning'; });
                                setGapDecisions(next);
                              }}
                              className="px-2 py-0.5 rounded border border-[#BDC9C6] bg-white text-[#3E4947] text-[10.5px] font-medium hover:bg-[#F1F4F3]"
                            >
                              Learning it
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = { ...gapDecisions };
                                grp.requirements.forEach((r) => { next[r.name] = 'not_me'; });
                                setGapDecisions(next);
                              }}
                              className="px-2 py-0.5 rounded border border-[#BDC9C6] bg-white text-[#3E4947] text-[10.5px] font-medium hover:bg-[#F1F4F3]"
                            >
                              Not me
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = { ...gapDecisions };
                                grp.requirements.forEach((r) => { next[r.name] = 'skipped'; });
                                setGapDecisions(next);
                              }}
                              className="px-2 py-0.5 rounded border border-[#BDC9C6] bg-white text-[#6E7977] text-[10.5px] font-medium hover:bg-[#F1F4F3]"
                            >
                              Skip
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* End-of-flow prompt: offer saving verified gap bullets to base resume */}
                  {gapAnswerLog.length > 0 && !baseResumePromptDismissed && (
                    <div className="rounded-xl bg-[#E8F3F0]/60 border border-[#005C55]/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#003733]">
                      <span>
                        Saved {gapAnswerLog.length} verified gap answer{gapAnswerLog.length === 1 ? '' : 's'}. Add these to your base resume?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            void handleSaveToMyResumes();
                            setBaseResumePromptDismissed(true);
                          }}
                          className="px-2.5 py-1 rounded bg-[#005C55] text-white text-[11px] font-medium hover:bg-[#0F766E]"
                        >
                          Save copy
                        </button>
                        <button
                          type="button"
                          onClick={() => setBaseResumePromptDismissed(true)}
                          className="text-[11px] text-[#3E4947] hover:underline"
                        >
                          Not now
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Active Gap Mode Switcher: 1-Tap Builder | One Paragraph | Write My Own */}
                  {gapMode === 'easy' ? (
                    <div className="rounded-xl bg-white border border-[#B45309] p-4 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-[#78350F]">
                          Have you used {activeGapSkill}?
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => setGapMode('paragraph')}
                            className="text-[11px] font-medium text-[#005C55] hover:underline"
                          >
                            Write 1 paragraph
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-[12px] font-medium text-[#181C1C]">1. Where (ranked by your resume)</span>
                        <div className="flex flex-wrap gap-1.5">
                          {gapPlacements.map((p, idx) => (
                            <button
                              key={p.itemId}
                              type="button"
                              onClick={() => setGapPlacementIdx(idx)}
                              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                                gapPlacementIdx === idx
                                  ? 'bg-[#005C55] border-[#005C55] text-white'
                                  : 'bg-white border-[#BDC9C6] text-[#181C1C] hover:border-[#005C55]'
                              }`}
                            >
                              {p.name}
                            </button>
                          ))}
                        </div>
                        {gapPlacementIdx >= 0 && gapPlacements[gapPlacementIdx] && (
                          <span className="text-[10.5px] text-[#6E7977]">
                            {gapPlacements[gapPlacementIdx]!.reason}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-[12px] font-medium text-[#181C1C]">2. How did you use it?</span>
                        <div className="flex flex-wrap gap-1.5">
                          {USE_KINDS.map((u) => (
                            <button
                              key={u.kind}
                              type="button"
                              onClick={() => {
                                setGapUseKind(u.kind);
                                setGapPolishedBullets([]);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border transition-colors ${
                                gapUseKind === u.kind
                                  ? 'bg-[#E8F3F0] border-[#005C55] text-[#003733]'
                                  : 'bg-white border-[#BDC9C6] text-[#3E4947] hover:bg-[#F1F4F3]'
                              }`}
                            >
                              {u.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <span className="text-[12px] font-medium text-[#181C1C]">3. How well?</span>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              'Used at work',
                              'Built in a project',
                              'Course or tutorial',
                              'Basic familiarity',
                            ] as const
                          ).map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setGapLevel(lvl)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                gapLevel === lvl
                                  ? 'bg-[#E8F3F0] border-[#005C55] text-[#003733]'
                                  : 'bg-white border-[#BDC9C6] text-[#3E4947] hover:bg-[#F1F4F3]'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <Field label="4. Optional 1-line detail" htmlFor="easy-gap-detail">
                        <TextInput
                          id="easy-gap-detail"
                          name="gapDetail"
                          type="text"
                          placeholder={`e.g. describe how you used ${activeGapSkill} in this project`}
                          value={gapDetail}
                          onChange={(e) => {
                            setGapDetail(e.target.value);
                            setGapPolishedBullets([]);
                          }}
                        />
                      </Field>

                      <div className="flex flex-col gap-2 pt-1 border-t border-[#EBEFED]">
                        {!selectedPlacement ? (
                          <p className="text-[11.5px] text-[#6E7977] italic">
                            Choose the job or project where you used this skill.
                          </p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11.5px] font-medium text-[#181C1C]">
                                Pick a truthful bullet (click to add to Changes):
                              </span>
                              <button
                                type="button"
                                onClick={handlePolishEasyGapBullet}
                                disabled={polishingGap}
                                className="text-[11.5px] font-medium text-[#005C55] hover:underline disabled:opacity-50"
                              >
                                {polishingGap ? 'Polishing…' : '✨ Polish with AI'}
                              </button>
                            </div>

                            {(gapPolishedBullets.length > 0 ? gapPolishedBullets : startingGapBullets).map(
                              (b, idx) => (
                                <button
                                  key={`gap-opt-${idx}`}
                                  type="button"
                                  disabled={savingGapBullet}
                                  onClick={() => handleSaveEasyGapBullet(b)}
                                  className="text-left rounded-lg border border-[#BDC9C6] bg-[#F7FAF8] hover:border-[#005C55] hover:bg-[#E8F3F0]/50 px-3 py-2 text-[12px] text-[#181C1C] transition-colors disabled:opacity-50"
                                >
                                  {b}
                                </button>
                              )
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (!selectedPlacement) return;
                            const courseworkOption = normalizedBase.education[0]
                              ? `${normalizedBase.education[0].degree}${normalizedBase.education[0].branch ? ` in ${normalizedBase.education[0].branch}` : ''}`
                              : 'academic coursework';
                            const bullet = `Studied ${activeGapSkill} fundamentals through ${courseworkOption}.`;
                            void handleSaveEasyGapBullet(bullet);
                          }}
                          disabled={savingGapBullet || !selectedPlacement}
                          className="px-3 py-1.5 rounded-lg border border-[#005C55]/40 bg-[#E8F3F0]/60 text-[#003733] hover:bg-[#E8F3F0] text-[12px] font-medium transition-colors disabled:opacity-50"
                        >
                          Coursework
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGapDecisions((prev) => ({ ...prev, [activeGapSkill]: 'learning' }));
                            advanceToNextGap(activeGapSkill);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-[#BDC9C6] text-[#3E4947] hover:bg-[#F1F4F3] text-[12px] font-medium transition-colors"
                        >
                          Learning it
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGapDecisions((prev) => ({ ...prev, [activeGapSkill]: 'not_me' }));
                            advanceToNextGap(activeGapSkill);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-[#BDC9C6] text-[#3E4947] hover:bg-[#F1F4F3] text-[12px] font-medium transition-colors"
                        >
                          Not me
                        </button>
                      </div>
                    </div>
                  ) : gapMode === 'paragraph' ? (
                    <div className="rounded-xl bg-white border border-[#B45309] p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-[#78350F]">
                          Tell us where you used any of these skills
                        </span>
                        <button
                          type="button"
                          onClick={() => setGapMode('easy')}
                          className="text-[11px] font-medium text-[#005C55] hover:underline"
                        >
                          Use 1-tap builder
                        </button>
                      </div>
                      <Textarea
                        rows={3}
                        aria-label="Describe where you used missing skills"
                        placeholder="e.g. I deployed Trace in containers with Docker on Linux, and cached sessions with Redis in Smart Floor Inventory."
                        value={brainDumpText}
                        onChange={(e) => setBrainDumpText(e.target.value)}
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const sentences = brainDumpText
                              .split(/(?<=[.!?])\s+|\n+/)
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const rawClaims: BrainDumpClaim[] = [];
                            for (const skill of liveMissing) {
                              const hitSentence = sentences.find((sent) =>
                                sent.toLowerCase().includes(skill.toLowerCase())
                              );
                              if (hitSentence) {
                                const topPlace = suggestPlacements(matchCoreBase, skill)[0];
                                rawClaims.push({
                                  skill,
                                  quote: hitSentence,
                                  itemId: topPlace?.itemId,
                                });
                              }
                            }
                            const checked = validateBrainDump(
                              brainDumpText,
                              rawClaims,
                              liveMissing.map((name, i) => ({
                                id: `gap-${i}`,
                                name,
                                level: 'must' as const,
                              }))
                            );
                            setBrainDumpClaims(checked.valid);
                            if (checked.valid.length === 0) {
                              setError(
                                'No missing skill names were matched word-for-word in your paragraph.'
                              );
                            } else {
                              setError(null);
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium transition-colors"
                        >
                          Extract confirmed skills
                        </button>
                      </div>

                      {brainDumpClaims.length > 0 && (
                        <div className="flex flex-col gap-2 pt-2 border-t border-[#EBEFED]">
                          <span className="text-[11.5px] font-medium text-[#181C1C]">
                            Verified quotes from your paragraph (click to add bullet):
                          </span>
                          {brainDumpClaims.map((claim, idx) => (
                            <button
                              key={`${claim.skill}-${idx}`}
                              type="button"
                              disabled={savingGapBullet}
                              onClick={async () => {
                                setEvidenceSkill(claim.skill);
                                await handleSaveEasyGapBullet(claim.quote);
                                setBrainDumpClaims((prev) =>
                                  prev.filter((c) => c.skill !== claim.skill)
                                );
                              }}
                              className="text-left rounded-lg border border-[#BDC9C6] bg-[#F7FAF8] hover:border-[#005C55] px-3 py-2 text-[12px] text-[#181C1C]"
                            >
                              <strong className="text-[#005C55]">{claim.skill}:</strong> {claim.quote}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <form
                      onSubmit={handleVerifyMissingSkill}
                      className="rounded-xl bg-white border border-[#B45309] p-4 flex flex-col gap-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold text-[#78350F]">
                          {activeGapSkill} is missing
                        </span>
                        <button
                          type="button"
                          onClick={() => setGapMode('easy')}
                          className="text-[11px] font-medium text-[#005C55] hover:underline"
                        >
                          Use 1-tap builder
                        </button>
                      </div>
                      <p className="text-[12px] text-[#3E4947]">
                        Have you used it? Where, what did you do, and what was the result?
                      </p>

                      <TextInput
                        type="text"
                        aria-label="Where used"
                        placeholder="Where used (e.g. Campus Ride Share)"
                        value={whereUsed}
                        onChange={(e) => setWhereUsed(e.target.value)}
                      />
                      <Textarea
                        rows={2}
                        aria-label="What you did"
                        placeholder="What you did (e.g. Containerized the API with Docker for local dev...)"
                        value={whatDid}
                        onChange={(e) => setWhatDid(e.target.value)}
                      />
                      <TextInput
                        type="text"
                        aria-label="Result"
                        placeholder="Result (e.g. Cut onboarding setup time by 50%)"
                        value={resultText}
                        onChange={(e) => setResultText(e.target.value)}
                      />

                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="submit"
                          className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium whitespace-nowrap transition-colors"
                        >
                          Write a bullet
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGapDecisions((prev) => ({ ...prev, [activeGapSkill]: 'not_me' }));
                            advanceToNextGap(activeGapSkill);
                          }}
                          className="px-3.5 py-1.5 rounded-lg border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] text-[12px] font-medium whitespace-nowrap transition-colors"
                        >
                          Not me
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 4: TRUTH & CREDIBILITY AUDIT */}
          {leftTab === 'credibility' && (
            <div className="flex flex-col gap-3">
              {warningTruthCount > 0 && criticalTruthCount === 0 && (
                <label className="rounded-xl bg-[#FEF3C7]/60 border border-[#B45309]/40 px-4 py-3 flex items-center gap-2.5 cursor-pointer text-[12px] text-[#78350F]">
                  <input
                    id="truth-confirm-checkbox"
                    name="truthConfirmed"
                    type="checkbox"
                    checked={truthConfirmed}
                    onChange={(e) => setTruthConfirmed(e.target.checked)}
                    className="rounded border-[#B45309]"
                  />
                  <span>Every claim on this resume is true and I can discuss it</span>
                </label>
              )}
              {criticalTruthCount > 0 && (
                <div className="rounded-xl bg-[#FFDADA]/60 border border-[#68001A]/30 px-4 py-2.5 text-[12px] text-[#68001A] font-medium">
                  {criticalTruthCount} critical flag{criticalTruthCount === 1 ? '' : 's'} must be resolved before downloading PDF.
                </div>
              )}
              {truthFlags.length === 0 ? (
                <div className="rounded-xl bg-white border border-[#BDC9C6] p-6 text-center text-[13px] text-[#115E59]">
                  No credibility or overstatement flags detected on this resume.
                </div>
              ) : (
                truthFlags.map((flag) => {
                  const badgeClass =
                    flag.severity === 'critical'
                      ? 'bg-[#FFDADA] text-[#68001A]'
                      : flag.severity === 'warning'
                        ? 'bg-[#FEF3C7] text-[#78350F]'
                        : 'bg-[#EBEFED] text-[#3E4947]';
                  const saferAlt = buildSaferTruthAlternative(
                    { code: flag.code, quote: flag.quote, message: flag.message },
                    normalizedFinalResume
                  );
                  return (
                    <div
                      key={flag.flagKey}
                      className="rounded-xl bg-white border border-[#BDC9C6] p-4 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold uppercase ${badgeClass}`}
                        >
                          {flag.severity} · {flag.displayCode}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {(flag.where === 'Header title' || flag.where === 'Headline') && (
                            <button
                              type="button"
                              onClick={async () => {
                                const titleDiffIds = diffs
                                  .filter(
                                    (d) =>
                                      d.status === 'accepted' &&
                                      (d.section_path === 'basics.title' ||
                                        d.section_path === 'title' ||
                                        d.section_path === 'headline')
                                  )
                                  .map((d) => d.id);
                                if (titleDiffIds.length > 0) {
                                  const supabase = createClient();
                                  await supabase
                                    .from('resume_diffs')
                                    .update({ approval_status: 'rejected' })
                                    .in('id', titleDiffIds)
                                    .eq('user_id', userId);
                                  dispatch({
                                    type: 'SET_MANY_STATUS',
                                    ids: titleDiffIds,
                                    status: 'rejected',
                                  });
                                  showToast('Restored your original headline');
                                } else {
                                  setDismissedTruthIds((prev) => ({ ...prev, [flag.flagKey]: true }));
                                }
                              }}
                              className="px-2 py-0.5 rounded border border-[#005C55]/40 bg-[#E8F3F0] text-[#003733] text-[11px] font-medium hover:bg-[#CCFBF1]"
                            >
                              Keep your original
                            </button>
                          )}
                          {flag.code === 'listed_only_skills' && (
                            <button
                              type="button"
                              onClick={() => {
                                const firstSkill = flag.quote?.split(',')[0]?.trim();
                                if (firstSkill) setEvidenceSkill(firstSkill);
                                setLeftTab('gaps');
                              }}
                              className="px-2 py-0.5 rounded border border-[#005C55]/40 bg-[#E8F3F0] text-[#003733] text-[11px] font-medium"
                            >
                              Where did you use it?
                            </button>
                          )}
                          {flag.code === 'padded_skills' && (
                            <button
                              type="button"
                              onClick={() => handleTrimOffRoleSkills(flag.flagKey)}
                              className="px-2 py-0.5 rounded border border-[#B45309]/40 bg-[#FEF3C7] text-[#78350F] text-[11px] font-medium"
                            >
                              Trim off-role skills
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setDismissedTruthIds((prev) => ({ ...prev, [flag.flagKey]: true }))
                            }
                            className="text-[11.5px] font-medium text-[#005C55] hover:underline"
                          >
                            {String(flag.code).includes('overlap') ? 'Dismiss' : 'I can explain this'}
                          </button>
                        </div>
                      </div>
                      <p className="text-[12.5px] font-medium text-[#181C1C]">{flag.message}</p>
                      {flag.quote && (
                        <p className="rounded bg-[#F7FAF8] border border-[#EBEFED] px-2.5 py-1.5 font-mono text-[11px] text-[#3E4947]">
                          &ldquo;{flag.quote}&rdquo;
                        </p>
                      )}
                      {saferAlt && (
                        <div className="rounded-lg border border-[#0F766E]/30 bg-[#E8F3F0]/45 p-3 flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#005C55]">
                              Believable alternative
                            </span>
                            <button
                              type="button"
                              disabled={applyingInline}
                              onClick={() => handleApplyTruthAlternative(saferAlt, flag.flagKey)}
                              className="px-2.5 py-1 rounded-md bg-[#005C55] text-white hover:bg-[#0F766E] text-[11px] font-medium disabled:opacity-50"
                            >
                              Use safer version
                            </button>
                          </div>
                          <p className="text-[11.5px] text-[#181C1C] leading-snug">
                            {saferAlt.proposedText}
                          </p>
                          <p className="text-[11px] text-[#3E4947]">{saferAlt.reason}</p>
                        </div>
                      )}
                      <p className="text-[12px] text-[#3E4947]">
                        <strong>Interviewer check:</strong> {flag.question}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Full A4 Proportions Resume with Before | Changes | After Switch */}
        <aside
          ref={previewContainerRef}
          aria-label="Tailored A4 resume preview"
          className="w-full min-w-0 lg:h-full lg:overflow-y-auto lg:pr-1 pb-6 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Resume preview mode"
                className="inline-flex rounded-lg bg-[#EBEFED] p-1 border border-[#BDC9C6]"
              >
                {(
                  [
                    { id: 'before', label: 'Before' },
                    { id: 'changes', label: 'Changes' },
                    { id: 'after', label: 'After' },
                    { id: 'pdf', label: 'PDF' },
                    { id: 'raw', label: 'ATS' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPreviewMode(m.id)}
                    className={`px-3 py-1 rounded text-[12px] font-medium transition-colors ${
                      previewMode === m.id
                        ? 'bg-white text-[#181C1C] shadow-sm'
                        : 'text-[#3E4947] hover:text-[#181C1C]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setEmphasizeKeywords((prev) => !prev)}
                aria-pressed={emphasizeKeywords}
                className={`px-2.5 py-1 rounded-lg border font-mono text-[10.5px] transition-colors ${
                  emphasizeKeywords
                    ? 'bg-[#E8F3F0] border-[#005C55]/40 text-[#003733] font-semibold'
                    : 'bg-white border-[#BDC9C6] text-[#3E4947]'
                }`}
              >
                {emphasizeKeywords ? 'Keywords: Bold' : 'Keywords: Plain'}
              </button>
            </div>

            <span className="font-mono text-[11px] text-[#115E59] bg-[#CCFBF1] px-2.5 py-0.5 rounded-full tabular-nums">
              1 / 1 A4
            </span>
          </div>

          {diffReport.changes.length > 0 && (
            <span className="font-mono text-[10.5px] text-[#005C55]">
              {diffReport.summaryText}
            </span>
          )}

          {inlineRewriteTarget && (
            <div className="rounded-xl bg-white border-2 border-[#005C55] p-4 shadow-md flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#005C55]">
                  Edit or Rewrite · {inlineRewriteTarget.sectionPath}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setInlineRewriteTarget(null);
                    setInlineRewriteOptions([]);
                    setInlineRewriteInstruction('');
                    setInlineDraftText('');
                  }}
                  className="text-[12px] text-[#3E4947] hover:text-[#181C1C]"
                >
                  Close
                </button>
              </div>
              <div className="flex flex-col gap-2">
                {inlineRewriteTarget.sectionPath === 'basics.title' ? (
                  <TextInput
                    type="text"
                    aria-label="Edit text directly"
                    value={inlineDraftText}
                    onChange={(e) => setInlineDraftText(e.target.value)}
                  />
                ) : (
                  <Textarea
                    rows={3}
                    aria-label="Edit text directly"
                    value={inlineDraftText}
                    onChange={(e) => setInlineDraftText(e.target.value)}
                  />
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={applyingInline}
                    onClick={() => handleApplyInlineRewrite('', 'remove')}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-[12px] font-medium disabled:opacity-50"
                  >
                    Delete unnecessary
                  </button>
                  <button
                    type="button"
                    disabled={
                      applyingInline ||
                      !inlineDraftText.trim() ||
                      inlineDraftText.trim() === inlineRewriteTarget.text.trim()
                    }
                    onClick={() => handleApplyInlineRewrite(inlineDraftText, 'manual')}
                    className="px-3.5 py-1.5 rounded-lg bg-[#181C1C] text-white hover:bg-[#3E4947] text-[12px] font-medium disabled:opacity-40"
                  >
                    Save edit
                  </button>
                </div>
              </div>
              <div className="pt-2 border-t border-[#EBEFED] flex flex-col gap-2">
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#5A6563]">
                  Or generate AI options
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'jd_align', label: 'JD Align' },
                    { id: 'action_impact', label: 'Action + Impact' },
                    { id: 'tighten', label: 'Tighten' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setInlineRewriteMode(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border transition-colors ${
                      inlineRewriteMode === m.id
                        ? 'bg-[#E8F3F0] border-[#005C55] text-[#003733]'
                        : 'bg-white border-[#BDC9C6] text-[#3E4947]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <TextInput
                  type="text"
                  aria-label="Custom rewrite instruction"
                  placeholder="Optional instruction (e.g. emphasize PostgreSQL and latency)"
                  value={inlineRewriteInstruction}
                  onChange={(e) => setInlineRewriteInstruction(e.target.value)}
                />
                <button
                  type="button"
                  onClick={handleGenerateInlineRewrite}
                  disabled={rewritingInline}
                  className="px-4 py-2 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium whitespace-nowrap disabled:opacity-50"
                >
                  {rewritingInline ? 'Generating…' : 'Generate options'}
                </button>
              </div>
              {inlineRewriteOptions.length > 0 && (
                <div className="flex flex-col gap-2 pt-1 border-t border-[#EBEFED]">
                  {inlineRewriteOptions.map((opt, idx) => (
                    <button
                      key={`inline-opt-${idx}`}
                      type="button"
                      disabled={applyingInline}
                      onClick={() => handleApplyInlineRewrite(opt)}
                      className="text-left rounded-lg border border-[#BDC9C6] bg-[#F7FAF8] hover:border-[#005C55] hover:bg-[#E8F3F0]/50 px-3 py-2 text-[12px] text-[#181C1C] transition-colors disabled:opacity-50"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
              </div>
            </div>
          )}

          {previewMode === 'pdf' ? (
            <div className="w-full">
              {pdfUrl ? (
                <>
                  <iframe
                    title="Tailored Resume PDF Preview"
                    src={`${pdfUrl}#toolbar=0&navpanes=0`}
                    className="hidden sm:block w-full aspect-[210/297] bg-white border border-[#BDC9C6] shadow-paper rounded-md"
                  />
                  <div className="sm:hidden bg-white border border-[#BDC9C6] rounded-xl p-5 text-center space-y-2">
                    <p className="text-[13px] text-[#3E4947]">
                      Live PDF rendered ({acceptedDiffs.length} accepted changes).
                    </p>
                    <a
                      href={pdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center px-4 py-2 rounded-lg bg-[#005C55] text-white text-[12px] font-medium"
                    >
                      Open PDF Preview
                    </a>
                  </div>
                </>
              ) : (
                <div className="w-full aspect-[210/297] bg-white border border-[#BDC9C6] shadow-paper rounded-md flex items-center justify-center font-mono text-[12px] text-[#3E4947]">
                  Rendering PDF preview…
                </div>
              )}
            </div>
          ) : previewMode === 'raw' ? (
            <pre className="w-full bg-[#181C1C] text-[#EEF1F0] rounded-md p-6 font-mono text-[11.5px] whitespace-pre-wrap shadow-paper">
              {buildPlainAtsText(normalizedFinalResume) || 'No resume content available.'}
            </pre>
          ) : (
            <InteractiveA4Preview
              resume={previewResume}
              highlightTerm={hoveredKeyword?.term ?? null}
              hoveredTargetId={hoveredTargetId}
              previewTargetId={previewMode === 'changes' ? previewTargetId : null}
              pendingTargetIds={previewMode === 'changes' ? pendingTargetIds : undefined}
              changedTargetIds={previewMode === 'changes' ? changedTargetIds : undefined}
              flashingTargetIds={flashingTargetIds}
              wordDiffsByTargetId={wordDiffsByTargetId}
              emphasisKeywords={emphasisKeywords}
              emphasizeKeywords={emphasizeKeywords}
              onHoverTargetId={(id) => {
                setHoveredTargetId(id);
                if (!id) setHoveredDiffId(null);
              }}
              onDoubleClickTarget={(target) => {
                setInlineRewriteTarget(target);
                setInlineDraftText(target.text);
                setInlineRewriteOptions([]);
                setInlineRewriteInstruction('');
              }}
            />
          )}

          <p className="text-[12px] text-[#3E4947]">
            One page. Hover a card or highlighted line to trace changes both ways, or double-click any line on the sheet to rewrite it with AI.
          </p>
        </aside>
      </main>
      )}

      {/* Bottom Drawer: One-Tap Gap Flow (Studio View) */}
      {studioView === 'studio' && groupedGaps.length > 0 && (
        <GapDrawer
          open={gapDrawerOpen}
          onToggleOpen={() => setGapDrawerOpen((open) => !open)}
          fitBand={fitSummary.band}
          groups={groupedGaps}
          totalMissingCount={liveMissing.length}
          resume={matchCoreBase}
          allItems={(() => {
            const core = indexResume(matchCoreBase);
            return [
              ...core.experience.map((e) => ({
                itemId: e.id,
                kind: 'experience' as const,
                name:
                  matchCoreBase.experience[e.ref]?.company ||
                  matchCoreBase.experience[e.ref]?.role ||
                  'Experience',
              })),
              ...core.projects.map((p) => ({
                itemId: p.id,
                kind: 'project' as const,
                name: matchCoreBase.projects[p.ref]?.name || 'Project',
              })),
            ];
          })()}
          decisions={hasHydrated ? gapDecisions : {}}
          savingSkill={savingGapBullet ? activeGapSkill : null}
          onDecision={(skill, status) => {
            setGapDecisions((prev) => ({ ...prev, [skill]: status }));
            if (status === 'learning') {
              showToast(`Saved ${skill} as learning (not added as a work bullet)`);
            } else if (status === 'not_me') {
              showToast(`Added ${skill} to Learn next`);
            } else if (status === 'skipped') {
              showToast(`Skipped ${skill}`);
            }
          }}
          onNotMeAllRemaining={(skills) => {
            setGapDecisions((prev) => {
              const next = { ...prev };
              for (const s of skills) next[s] = 'not_me';
              return next;
            });
            showToast(`Marked ${skills.length} remaining gap${skills.length === 1 ? '' : 's'} as Not me`);
          }}
          onAddSkills={async (skills) => {
            setError(null);
            const res = await fetch(`/api/applications/${applicationId}/verify-skill`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ skillsOnly: skills }),
            });
            const data = (await res.json().catch(() => ({}))) as { diff?: DiffRow; error?: string };
            if (!res.ok || !data.diff) {
              setError(data.error || 'Could not add selected skills.');
              return false;
            }
            dispatch({ type: 'ADD_DIFF', diff: { ...data.diff, status: 'accepted' } });
            showToast(`Added ${skills.join(', ')} to Skills (listed only)`);
            return true;
          }}
          onAcceptBullet={async ({ skill, placement, use, level, bulletText }) => {
            setError(null);
            setEvidenceSkill(skill);
            setSavingGapBullet(true);
            try {
              const res = await fetch(`/api/applications/${applicationId}/verify-skill`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  skill,
                  whereUsed: placement.name,
                  whatDid: bulletText,
                  result: 'Verified via gap drawer',
                  customBullet: bulletText,
                  autoAccept: true,
                }),
              });
              const data = (await res.json().catch(() => ({}))) as { diff?: DiffRow; error?: string };
              if (!res.ok || !data.diff) {
                setError(data.error || 'Could not save verified skill bullet.');
                return false;
              }
              dispatch({ type: 'ADD_DIFF', diff: { ...data.diff, status: 'accepted' } });
              triggerFlash([data.diff.section_path]);
              setGapDecisions((prev) => ({ ...prev, [skill]: 'used' }));
              setGapAnswerLog((prev) => [
                ...prev.filter((entry) => entry.skill.toLowerCase() !== skill.toLowerCase()),
                {
                  skill,
                  item: placement.name,
                  level:
                    level === 'strong'
                      ? 'Strong'
                      : level === 'comfortable'
                        ? 'Comfortable'
                        : 'Used a little',
                  kind: use,
                  date: new Date().toISOString().slice(0, 10),
                },
              ]);
              showToast(`Added ${skill} bullet to ${placement.name}`);
              return true;
            } catch {
              setError('Network error while saving gap bullet.');
              return false;
            } finally {
              setSavingGapBullet(false);
            }
          }}
        />
      )}

      {/* Double-click 5-tool editor modal for Studio view */}
      {studioView === 'studio' && inlineRewriteTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#181C1C]/35 flex items-center justify-center p-4"
          onClick={() => {
            setInlineRewriteTarget(null);
            setInlineRewriteOptions([]);
            setInlineRewriteInstruction('');
            setInlineDraftText('');
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit resume line"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[560px] rounded-xl bg-white border border-[#BDC9C6] shadow-xl p-5 flex flex-col gap-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#005C55]">
                Line options · {inlineRewriteTarget.sectionPath}
              </span>
              <button
                type="button"
                onClick={() => {
                  setInlineRewriteTarget(null);
                  setInlineRewriteOptions([]);
                  setInlineRewriteInstruction('');
                  setInlineDraftText('');
                }}
                className="text-[12px] text-[#3E4947] hover:text-[#181C1C]"
              >
                Close
              </button>
            </div>

            {/* 5 Tools requested */}
            <div className="flex flex-wrap gap-1.5 border-b border-[#EBEFED] pb-2.5">
              {(
                [
                  { id: 'edit', label: 'Edit text' },
                  { id: 'shorter', label: 'Shorter' },
                  { id: 'specific', label: 'More specific' },
                  { id: 'keyword', label: 'Add a keyword I used' },
                  { id: 'delete', label: 'Delete' },
                ] as const
              ).map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    setInlineRewriteTool(tool.id);
                    setInlineRewriteOptions([]);
                    if (tool.id === 'shorter') {
                      setInlineRewriteMode('tighten');
                      setInlineRewriteInstruction('');
                    } else if (tool.id === 'specific') {
                      setInlineRewriteMode('action_impact');
                      setInlineRewriteInstruction('');
                    }
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors ${
                    inlineRewriteTool === tool.id
                      ? tool.id === 'delete'
                        ? 'bg-[#FFE4E6] border-[#E11D48]/40 text-[#9F1239]'
                        : 'bg-[#E8F3F0] border-[#005C55] text-[#003733]'
                      : 'bg-white border-[#BDC9C6] text-[#3E4947] hover:bg-[#F7FAF8]'
                  }`}
                >
                  {tool.label}
                </button>
              ))}
            </div>

            {inlineRewriteTool === 'edit' && (
              <div className="flex flex-col gap-2.5">
                <p className="text-[11.5px] text-[#3E4947]">
                  {inlineRewriteTarget.sectionPath === 'basics.title'
                    ? 'Keep your headline truthful — never claim the target job title if you have not held it. To signal interest, add an optional phrase like "Seeking junior roles".'
                    : 'Rework your own words directly. Your original stays safe on the right.'}
                </p>
                <Textarea
                  id="inline-edit-text"
                  name="inlineEditText"
                  rows={inlineRewriteTarget.sectionPath === 'basics.title' ? 2 : 3}
                  aria-label="Edit text directly"
                  value={inlineDraftText}
                  onChange={(e) => setInlineDraftText(e.target.value)}
                />
                {inlineRewriteTarget.sectionPath === 'summary' &&
                  corePlan.summaryFacts.length > 0 && (
                    <div className="rounded-lg bg-[#E8F3F0]/45 border border-[#005C55]/25 p-2.5 flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#003733]">
                          Proven facts for {roleTitle} ({corePlan.summaryFacts.length})
                        </span>
                        <button
                          type="button"
                          disabled={rewritingInline}
                          onClick={() => {
                            setInlineRewriteMode('jd_align');
                            setInlineRewriteInstruction(
                              `Lead with ONLY these proven facts (add no new tools or numbers): ${corePlan.summaryFacts.slice(0, 5).join(' | ')}`
                            );
                            setInlineRewriteTool('specific');
                          }}
                          className="px-2.5 py-1 rounded bg-[#005C55] text-white hover:bg-[#0F766E] text-[11px] font-medium disabled:opacity-50"
                        >
                          Pivot using proven facts (AI)
                        </button>
                      </div>
                      <ul className="text-[10.5px] text-[#3E4947] list-disc pl-4 space-y-0.5 max-h-20 overflow-y-auto">
                        {corePlan.summaryFacts.slice(0, 4).map((fact, idx) => (
                          <li key={`sf-${idx}`}>{fact}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                {inlineRewriteTarget.sectionPath === 'basics.title' && (
                  <div className="rounded-lg bg-[#F7FAF8] border border-[#BDC9C6] p-2.5 flex flex-col gap-1.5">
                    <label
                      htmlFor="inline-seeking-line"
                      className="font-mono text-[10px] uppercase tracking-wider text-[#3E4947]"
                    >
                      Optional &ldquo;Seeking...&rdquo; line (keeps your headline truthful)
                    </label>
                    <div className="flex gap-2">
                      <TextInput
                        id="inline-seeking-line"
                        name="inlineSeekingLine"
                        type="text"
                        placeholder={
                          /^junior\b/i.test(roleTitle)
                            ? `e.g. Seeking ${roleTitle.toLowerCase()} roles`
                            : `e.g. Seeking junior ${roleTitle.toLowerCase()} roles`
                        }
                        value={seekingLine}
                        onChange={(e) => setSeekingLine(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void persistPreferences({ seekingLine });
                          showToast(seekingLine.trim() ? 'Saved Seeking line' : 'Cleared Seeking line');
                        }}
                        className="px-3 py-1 rounded-md border border-[#005C55]/40 bg-white text-[#003733] hover:bg-[#E8F3F0] text-[11.5px] font-medium whitespace-nowrap"
                      >
                        Save line
                      </button>
                    </div>
                  </div>
                )}
                {inlineRewriteTarget.sectionPath === 'basics.title' &&
                  inlineDraftText.trim() &&
                  inlineDraftText.trim() !== inlineRewriteTarget.text.trim() && (() => {
                    const flags = checkTitleTruth(
                      normalizedBase.basics.title || undefined,
                      inlineDraftText.trim(),
                      normalizedBase.experience.map((e) => e.role).filter(Boolean),
                      roleTitle
                    );
                    if (flags.length === 0) return null;
                    return (
                      <div className="rounded-lg bg-[#FEF3C7]/70 border border-[#B45309]/40 px-2.5 py-1.5 text-[11px] text-[#78350F]">
                        <strong>Truth warning:</strong> {flags[0].message}
                      </div>
                    );
                  })()}
                {inlineDraftText.trim() && inlineDraftText.trim() !== inlineRewriteTarget.text.trim() && (
                  <div className="rounded-lg bg-[#F7FAF8] border border-[#BDC9C6] p-2.5 text-[11.5px] leading-snug">
                    <span className="block font-mono text-[9.5px] uppercase tracking-wider text-[#6E7977] mb-1">
                      Before → After
                    </span>
                    {computeWordDiff(inlineRewriteTarget.text, inlineDraftText).map((seg, i, arr) => {
                      const prev = i > 0 ? arr[i - 1] : null;
                      const isPunct = /^[.,;:!?)\]]/.test(seg.text);
                      const needsSpace = Boolean(prev && !isPunct && !/[(\[]$/.test(prev.text));
                      if (seg.kind === 'added') {
                        return (
                          <span key={i}>
                            {needsSpace ? ' ' : null}
                            <span className="bg-[#DCFCE7] text-[#065F46] font-semibold px-0.5 rounded-sm">
                              {seg.text}
                            </span>
                          </span>
                        );
                      }
                      if (seg.kind === 'removed') {
                        return (
                          <span key={i}>
                            {needsSpace ? ' ' : null}
                            <span className="line-through text-[#9F1239] bg-[#FFE4E6]/70 px-0.5 rounded-sm">
                              {seg.text}
                            </span>
                          </span>
                        );
                      }
                      return (
                        <span key={i}>
                          {needsSpace ? ' ' : null}
                          {seg.text}
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={
                      applyingInline ||
                      !inlineDraftText.trim() ||
                      inlineDraftText.trim() === inlineRewriteTarget.text.trim()
                    }
                    onClick={() => handleApplyInlineRewrite(inlineDraftText, 'manual')}
                    className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium disabled:opacity-40"
                  >
                    Save edit
                  </button>
                </div>
              </div>
            )}

            {inlineRewriteTool === 'shorter' && (
              <div className="flex flex-col gap-2.5">
                <p className="text-[11.5px] text-[#3E4947]">
                  Tightens this line using only your own words. Every result must pass the fact guard.
                </p>
                <div className="flex justify-start">
                  <button
                    type="button"
                    disabled={rewritingInline}
                    onClick={handleGenerateInlineRewrite}
                    className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium disabled:opacity-50"
                  >
                    {rewritingInline ? 'Generating…' : 'Generate shorter version'}
                  </button>
                </div>
              </div>
            )}

            {inlineRewriteTool === 'specific' && (
              <div className="flex flex-col gap-2.5">
                <label className="text-[12px] font-medium text-[#181C1C]">
                  What exactly did you do?
                </label>
                <p className="text-[11px] text-[#6E7977]">
                  Never makes up details — tell it one true fact and it will weave only that into the line.
                </p>
                <TextInput
                  id="inline-specific-input"
                  name="inlineSpecificInput"
                  type="text"
                  placeholder="e.g. automated weekly CSV exports with Python"
                  value={inlineRewriteInstruction}
                  onChange={(e) => setInlineRewriteInstruction(e.target.value)}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={rewritingInline || !inlineRewriteInstruction.trim()}
                    onClick={handleGenerateInlineRewrite}
                    className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium disabled:opacity-40"
                  >
                    {rewritingInline ? 'Rewriting…' : 'Draft specific line'}
                  </button>
                </div>
              </div>
            )}

            {inlineRewriteTool === 'keyword' && (
              <div className="flex flex-col gap-2.5">
                <p className="text-[11.5px] text-[#3E4947]">
                  Only keywords already listed on this line&apos;s project or job are offered.
                </p>
                {allowedKeywordsForTarget.length === 0 ? (
                  <p className="text-[11.5px] text-[#6E7977] italic">
                    No extra keywords found in this project or job yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {allowedKeywordsForTarget.map((kw) => {
                      const nextText = `${inlineRewriteTarget.text.replace(/[.\s]+$/, '')}, using ${kw}.`;
                      return (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => {
                            setInlineDraftText(nextText);
                            setInlineRewriteTool('edit');
                          }}
                          className="px-2.5 py-1 rounded-full border border-[#059669]/40 bg-[#ECFDF5] text-[#065F46] text-[11.5px] font-medium hover:bg-[#DCFCE7] transition-colors"
                        >
                          + {kw}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {inlineRewriteTool === 'delete' && (
              <div className="flex flex-col gap-2.5">
                <p className="text-[12px] text-[#3E4947]">
                  Remove this line from your tailored copy? Your original master resume stays untouched, and you can Undo right after.
                </p>
                <div className="rounded-lg bg-[#F7FAF8] border border-[#BDC9C6] p-2.5 text-[11.5px] text-[#6E7977] line-through">
                  {inlineRewriteTarget.text}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={applyingInline}
                    onClick={() => handleApplyInlineRewrite('', 'remove')}
                    className="px-3.5 py-1.5 rounded-lg bg-[#E11D48] text-white hover:bg-[#BE123C] text-[12px] font-medium disabled:opacity-50"
                  >
                    Delete line
                  </button>
                </div>
              </div>
            )}

            {/* Before/After AI options (for Shorter & More specific) */}
            {inlineRewriteOptions.length > 0 && (
              <div className="flex flex-col gap-2 pt-2 border-t border-[#EBEFED]">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#005C55]">
                  Fact-checked options (Before → After)
                </span>
                {inlineRewriteOptions.map((opt, idx) => (
                  <button
                    key={`studio-opt-${idx}`}
                    type="button"
                    disabled={applyingInline}
                    onClick={() => handleApplyInlineRewrite(opt)}
                    className="text-left rounded-lg border border-[#BDC9C6] bg-[#F7FAF8] hover:border-[#005C55] hover:bg-[#E8F3F0]/60 px-3 py-2 text-[11.5px] text-[#181C1C] transition-colors disabled:opacity-50"
                  >
                    {computeWordDiff(inlineRewriteTarget.text, opt).map((seg, i, arr) => {
                      const prev = i > 0 ? arr[i - 1] : null;
                      const isPunct = /^[.,;:!?)\]]/.test(seg.text);
                      const needsSpace = Boolean(prev && !isPunct && !/[(\[]$/.test(prev.text));
                      if (seg.kind === 'added') {
                        return (
                          <span key={i}>
                            {needsSpace ? ' ' : null}
                            <span className="bg-[#DCFCE7] text-[#065F46] font-semibold px-0.5 rounded-sm">
                              {seg.text}
                            </span>
                          </span>
                        );
                      }
                      if (seg.kind === 'removed') {
                        return (
                          <span key={i}>
                            {needsSpace ? ' ' : null}
                            <span className="line-through text-[#9F1239] bg-[#FFE4E6]/70 px-0.5 rounded-sm">
                              {seg.text}
                            </span>
                          </span>
                        );
                      }
                      return (
                        <span key={i}>
                          {needsSpace ? ' ' : null}
                          {seg.text}
                        </span>
                      );
                    })}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <RejectionAutopsyModal
        open={autopsyOpen}
        applicationId={applicationId}
        roleTitle={roleTitle}
        companyName={companyName}
        onClose={() => setAutopsyOpen(false)}
        onAutopsySaved={() => setHasAutopsy(true)}
      />

      {/* 5-Second Undo Toast */}
      {toastMsg && (
        <div
          role="status"
          className="anim-toast-in fixed bottom-5 left-1/2 -translate-x-1/2 z-40 rounded-lg bg-[#2D3130] text-[#EEF1F0] px-4 py-2.5 shadow-lg flex items-center gap-4 text-[12.5px]"
        >
          <span>{toastMsg}</span>
          {toastAllowUndo && past.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="font-medium text-[#005C55] bg-white px-2.5 py-0.5 rounded-sm hover:bg-[#E8F3F0] transition-colors"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

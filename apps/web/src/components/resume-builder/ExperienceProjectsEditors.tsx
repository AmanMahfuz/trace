'use client';

import { useMemo, useState } from 'react';
import { cleanPastedBullets, lintBullet, parseSkillInputText, type ResumeDocument } from '@/lib/schemas';
import { mergeToolsIntoSkills, moveArrayItem, toMatchCoreResume } from './sectionHelpers';
import { Checkbox, DateInput, Select, Textarea, TextInput } from '@/components/ui/FormControls';
import { CommaListInput } from './CommaListInput';
import { learningPlan, type Requirement } from '@trace/match-core';

const WHO_USED_OPTIONS = ['Just me', 'Teammates / class', 'Real users', 'Internal team'];

const WHO_USED_PROSE: Record<string, string> = {
  'Just me': 'for personal use',
  'Teammates / class': 'for teammates and class use',
  'Real users': 'for real users',
  'Internal team': 'for an internal team',
};

const STARTER_REQUIREMENTS: Requirement[] = [
  { id: 's-docker', name: 'Docker', level: 'must' },
  { id: 's-cicd', name: 'GitHub Actions', level: 'must' },
  { id: 's-nginx', name: 'Nginx', level: 'nice' },
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildQuickProjectBullet(rawDescription: string, tools: string[]): string {
  let clean = rawDescription.trim().replace(/\s+/g, ' ');
  clean = clean.replace(/^(i\s+)?(worked on|responsible for|helped with|assisted in)\s+/i, 'Built ');
  if (!clean) return '';
  clean = clean.charAt(0).toUpperCase() + clean.slice(1);
  clean = clean.replace(/[.!?]+$/, '');
  const missingTools = tools.filter((t) => {
    const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(t)}(?![a-z0-9])`, 'i');
    return !re.test(clean);
  });
  return missingTools.length > 0 ? `${clean} using ${missingTools.join(', ')}.` : `${clean}.`;
}

export function BulletListEditor({
  bullets,
  sectionType,
  techContext,
  sourceText,
  placeholderPrefix = 'Bullet',
  onChange,
}: {
  bullets: string[];
  sectionType: 'experience' | 'project';
  techContext: string[];
  sourceText?: string;
  placeholderPrefix?: string;
  onChange: (next: string[]) => void;
}) {
  const [openStrongIdx, setOpenStrongIdx] = useState<number | null>(null);
  const [whoUsed, setWhoUsed] = useState<string>('');
  const [whatFor, setWhatFor] = useState<string>('');
  const [realResult, setRealResult] = useState<string>('');
  const [improvingIdx, setImprovingIdx] = useState<number | null>(null);
  const [improvedDraft, setImprovedDraft] = useState<{ idx: number; text: string; note?: string } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const safeBullets = bullets.length > 0 ? bullets : [''];

  const handleToggleStrong = (idx: number) => {
    if (openStrongIdx === idx) {
      setOpenStrongIdx(null);
      return;
    }
    setOpenStrongIdx(idx);
    setWhoUsed('');
    setWhatFor('');
    setRealResult('');
    setAiError(null);
  };

  const handleRewriteBullet = async (idx: number) => {
    const text = safeBullets[idx]?.trim() ?? '';
    if (text.length < 5) {
      setAiError('Write at least a short bullet before strengthening it.');
      return;
    }
    const extraParts = [
      whoUsed ? (WHO_USED_PROSE[whoUsed] ?? whoUsed) : '',
      whatFor.trim(),
      realResult.trim(),
    ].filter(Boolean);

    setAiError(null);
    setImprovingIdx(idx);
    try {
      const res = await fetch('/api/resumes/refine-bullet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          sectionType,
          mode: 'action_impact',
          techStackContext: techContext.slice(0, 8),
          extraContext: extraParts.length > 0 ? extraParts.join('. ') : undefined,
          sourceText: sourceText || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        options?: Array<{ rewritten_text?: string; change_note?: string }>;
        error?: string;
      };
      const opt = data.options?.[0];
      const rewritten = opt?.rewritten_text?.trim();
      if (!res.ok || !rewritten) {
        setAiError(data.error || 'Could not strengthen bullet right now.');
        return;
      }
      setImprovedDraft({ idx, text: rewritten, note: opt?.change_note });
    } catch {
      setAiError('Network error while strengthening bullet.');
    } finally {
      setImprovingIdx(null);
    }
  };

  return (
    <div className="flex flex-col gap-space-2">
      <div className="flex items-center justify-between">
        <span className="font-label text-caption-xs text-on-surface-variant">
          Bullets (Enter adds, Backspace on empty removes, paste multi-line splits)
        </span>
        <button
          type="button"
          onClick={() => onChange([...safeBullets, ''])}
          className="font-label text-caption-xs text-primary hover:underline"
        >
          + Add bullet
        </button>
      </div>

      {safeBullets.map((bullet, idx) => {
        const hint = lintBullet(bullet);
        return (
          <div
            key={idx}
            draggable
            onDragStart={() => setDragIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx !== null && dragIdx !== idx) {
                onChange(moveArrayItem(safeBullets, dragIdx, idx));
              }
              setDragIdx(null);
            }}
            className="flex flex-col gap-1"
          >
            <div className="flex items-start gap-1.5">
              <span
                title="Drag to reorder"
                className="material-symbols-outlined text-[16px] text-muted mt-2 cursor-grab shrink-0"
              >
                drag_indicator
              </span>
              <TextInput
                type="text"
                value={bullet}
                placeholder={`${placeholderPrefix} #${idx + 1} (Action verb + what + how + result)`}
                onChange={(e) =>
                  onChange(safeBullets.map((b, i) => (i === idx ? e.target.value : b)))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const next = [...safeBullets];
                    next.splice(idx + 1, 0, '');
                    onChange(next);
                  } else if (e.key === 'Backspace' && bullet === '' && safeBullets.length > 1) {
                    e.preventDefault();
                    onChange(safeBullets.filter((_, i) => i !== idx));
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted.includes('\n')) {
                    e.preventDefault();
                    const lines = cleanPastedBullets(pasted);
                    if (lines.length > 0) {
                      const next = [...safeBullets];
                      next.splice(idx, 1, ...lines);
                      onChange(next);
                    }
                  }
                }}
                containerClassName="flex-1"
              />
              <button
                type="button"
                aria-label="Move bullet up"
                disabled={idx === 0}
                onClick={() => onChange(moveArrayItem(safeBullets, idx, idx - 1))}
                className="h-9 w-7 rounded border border-outline text-muted hover:text-obsidian disabled:opacity-30"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label="Move bullet down"
                disabled={idx === safeBullets.length - 1}
                onClick={() => onChange(moveArrayItem(safeBullets, idx, idx + 1))}
                className="h-9 w-7 rounded border border-outline text-muted hover:text-obsidian disabled:opacity-30"
              >
                ↓
              </button>
              <button
                type="button"
                disabled={improvingIdx === idx}
                onClick={() => handleToggleStrong(idx)}
                className="h-9 px-2.5 rounded border border-primary/40 bg-primary-container/40 text-primary font-label text-caption-xs hover:bg-primary-container disabled:opacity-50 shrink-0"
              >
                {improvingIdx === idx ? '…' : 'Make stronger'}
              </button>
              {safeBullets.length > 1 && (
                <button
                  type="button"
                  aria-label="Delete bullet"
                  onClick={() => onChange(safeBullets.filter((_, i) => i !== idx))}
                  className="h-9 w-7 rounded border border-outline text-muted hover:text-error"
                >
                  ×
                </button>
              )}
            </div>

            {hint.messages.length > 0 && (
              <p className="pl-6 text-[11px] text-warning">{hint.messages[0]}</p>
            )}

            {openStrongIdx === idx && improvedDraft?.idx !== idx && (
              <div className="ml-6 rounded-lg border border-primary/30 bg-surface p-3 flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium text-on-surface-variant">
                    Who used it? (optional tap)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {WHO_USED_OPTIONS.map((opt) => {
                      const active = whoUsed === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setWhoUsed(active ? '' : opt)}
                          className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors ${
                            active
                              ? 'bg-primary text-on-primary border-primary'
                              : 'bg-surface-subtle text-obsidian border-outline hover:border-primary'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <TextInput
                    type="text"
                    placeholder="What was it for? (optional)"
                    value={whatFor}
                    onChange={(e) => setWhatFor(e.target.value)}
                  />
                  <TextInput
                    type="text"
                    placeholder="Any real result? (skip if unsure)"
                    value={realResult}
                    onChange={(e) => setRealResult(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-muted">Based on: your words only</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOpenStrongIdx(null)}
                      className="h-7 px-3 rounded-full border border-outline text-caption-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={improvingIdx === idx}
                      onClick={() => void handleRewriteBullet(idx)}
                      className="h-7 px-3 rounded-full bg-primary text-on-primary text-caption-xs font-semibold disabled:opacity-50"
                    >
                      {improvingIdx === idx ? 'Rewriting…' : 'Rewrite bullet'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {improvedDraft?.idx === idx && (
              <div className="ml-6 rounded border border-primary/40 bg-surface p-2.5 flex flex-col gap-space-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-primary">Based on: your words</span>
                  {improvedDraft.note && <span className="text-muted">{improvedDraft.note}</span>}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-2 text-body-sm">
                  <div className="rounded bg-error-container/50 p-2 line-through text-on-surface-variant">
                    {bullet}
                  </div>
                  <div className="rounded bg-success-container/60 p-2 text-obsidian">
                    {improvedDraft.text}
                  </div>
                </div>
                <div className="flex justify-end gap-space-2">
                  <button
                    type="button"
                    onClick={() => setImprovedDraft(null)}
                    className="h-7 px-3 rounded-full border border-outline text-caption-xs"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(
                        safeBullets.map((b, i) => (i === idx ? improvedDraft.text : b))
                      );
                      setImprovedDraft(null);
                      setOpenStrongIdx(null);
                    }}
                    className="h-7 px-3 rounded-full bg-primary text-on-primary text-caption-xs font-semibold"
                  >
                    Accept
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {aiError && <p className="text-[11px] text-error">{aiError}</p>}
    </div>
  );
}

export function ExperienceEditor({
  doc,
  onChange,
  onDeleteItem,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
  onDeleteItem: (label: string, prevDoc: ResumeDocument) => void;
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [quickOpen, setQuickOpen] = useState<boolean>(doc.experience.length === 0);
  const [qRole, setQRole] = useState('');
  const [qCompany, setQCompany] = useState('');
  const [qType, setQType] = useState('Internship');
  const [qDates, setQDates] = useState('');
  const [qTools, setQTools] = useState('');
  const [qWords, setQWords] = useState('');
  const [qResult, setQResult] = useState('');
  const [qErr, setQErr] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [aiDraft, setAiDraft] = useState<{
    description: string;
    bullets: string[];
    questions: string[];
    usedFallback?: boolean;
  } | null>(null);
  const [followUpAnswers, setFollowUpAnswers] = useState<Record<number, string>>({});

  const resetQuickForm = () => {
    setQRole('');
    setQCompany('');
    setQType('Internship');
    setQDates('');
    setQTools('');
    setQWords('');
    setQResult('');
    setQErr(null);
    setAiDraft(null);
    setFollowUpAnswers({});
  };

  const appendExperienceWithTools = ({
    role,
    company,
    employmentType,
    dates,
    technologies,
    bullets,
    sourceText,
  }: {
    role: string;
    company: string;
    employmentType: string;
    dates: string;
    technologies: string[];
    bullets: string[];
    sourceText: string;
  }) => {
    const mergedSkills = mergeToolsIntoSkills(doc, technologies);
    onChange({
      ...doc,
      ...mergedSkills,
      experience: [
        ...doc.experience,
        {
          role,
          company,
          employmentType,
          location: '',
          startDate: '',
          endDate: '',
          current: /present/i.test(dates),
          dates,
          bullets: bullets.length > 0 ? bullets : [''],
          technologies,
          sourceText,
        },
      ],
    });
    resetQuickForm();
    setQuickOpen(false);
  };

  const handleQuickAddExpInstant = () => {
    setQErr(null);
    const role = qRole.trim();
    const company = qCompany.trim();
    const words = qWords.trim();
    const tools = parseSkillInputText(qTools);
    if (!role || !company || !words) {
      setQErr('Enter a job title, company, and what you worked on.');
      return;
    }
    const bullet1 = buildQuickProjectBullet(words, tools);
    const bullets = [bullet1];
    if (qResult.trim()) {
      const r = qResult.trim().replace(/[.!?]+$/, '');
      bullets.push(`${r.charAt(0).toUpperCase()}${r.slice(1)}.`);
    }
    const sourceText = [words, qResult.trim()].filter(Boolean).join('\n');
    appendExperienceWithTools({
      role,
      company,
      employmentType: qType,
      dates: qDates.trim(),
      technologies: tools,
      bullets,
      sourceText,
    });
  };

  const handleDraftExpWithAi = async (withFollowUps = false) => {
    setQErr(null);
    const role = qRole.trim();
    const company = qCompany.trim();
    const words = qWords.trim();
    const tools = parseSkillInputText(qTools);
    if (!role || !company || words.length < 10) {
      setQErr('Enter a job title, company, and at least a short sentence describing what you did.');
      return;
    }
    const answers =
      withFollowUps && aiDraft
        ? aiDraft.questions
            .map((question, idx) => ({ question, answer: (followUpAnswers[idx] ?? '').trim() }))
            .filter((qa) => qa.answer.length > 0)
        : [];

    setDraftLoading(true);
    try {
      const res = await fetch('/api/resumes/draft-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${role} at ${company}`,
          rawDescription: words,
          tools,
          result: qResult.trim() || undefined,
          answers,
          kind: 'experience',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        description?: string;
        bullets?: string[];
        questions?: string[];
        usedFallback?: boolean;
        error?: string;
      };
      if (!res.ok || !data.bullets?.length) {
        setQErr(data.error || 'Could not draft bullets right now. Try Add experience instead.');
        return;
      }
      setAiDraft({
        description: data.description || '',
        bullets: data.bullets,
        questions: data.questions ?? [],
        usedFallback: data.usedFallback,
      });
      setFollowUpAnswers({});
    } catch {
      setQErr('Network error while drafting. Use Add experience for an instant save.');
    } finally {
      setDraftLoading(false);
    }
  };

  const updateExp = (idx: number, patch: Partial<ResumeDocument['experience'][number]>) => {
    const next = doc.experience.map((item, i) => {
      if (i !== idx) return item;
      const merged = { ...item, ...patch };
      if ('startDate' in patch || 'endDate' in patch || 'current' in patch) {
        if (merged.startDate || merged.endDate || merged.current) {
          merged.dates = [
            merged.startDate,
            merged.current ? 'Present' : merged.endDate,
          ]
            .filter(Boolean)
            .join(' – ');
        }
      }
      return merged;
    });
    onChange({ ...doc, experience: next });
  };

  return (
    <div className="flex flex-col gap-space-4">
      <div className="flex flex-wrap items-center justify-between gap-space-2">
        <span className="font-body text-body-sm text-on-surface-variant">
          Newest first. Use consistent dates (e.g. May 2024 – Aug 2024).
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickOpen((v) => !v)}
            className="h-8 px-space-3 rounded-full border border-primary/40 bg-primary-container/40 text-primary font-label text-label-sm font-semibold hover:bg-primary-container"
          >
            {quickOpen ? 'Hide quick add' : 'Quick add experience'}
          </button>
          <button
            type="button"
            onClick={() =>
              onChange({
                ...doc,
                experience: [
                  ...doc.experience,
                  {
                    role: '',
                    company: '',
                    employmentType: '',
                    location: '',
                    startDate: '',
                    endDate: '',
                    current: false,
                    dates: '',
                    bullets: [''],
                    technologies: [],
                  },
                ],
              })
            }
            className="h-8 px-space-3 rounded-full bg-primary text-on-primary font-label text-label-sm font-semibold"
          >
            + Add Experience
          </button>
        </div>
      </div>

      {quickOpen && (
        <div className="rounded-xl border border-primary/35 bg-primary-container/20 p-space-4 flex flex-col gap-space-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] uppercase tracking-wider text-primary font-semibold">
              Quick add · Describe it in your own words
            </span>
            <span className="text-[11px] text-muted">Tools auto-sync into Skills</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextInput
              type="text"
              placeholder="Job title / Role (e.g. Software Engineering Intern)"
              value={qRole}
              onChange={(e) => setQRole(e.target.value)}
            />
            <TextInput
              type="text"
              placeholder="Company (e.g. Acme Labs)"
              value={qCompany}
              onChange={(e) => setQCompany(e.target.value)}
            />
            <Select value={qType} onChange={(e) => setQType(e.target.value)}>
              <option value="Internship">Internship</option>
              <option value="Full-time">Full-time</option>
              <option value="Part-time">Part-time</option>
              <option value="Freelance">Freelance</option>
            </Select>
            <DateInput
              placeholder="Dates (e.g. May 2025 – Aug 2025)"
              value={qDates}
              onChange={(e) => setQDates(e.target.value)}
            />
          </div>

          <TextInput
            type="text"
            placeholder="Tools Used (comma-separated, e.g. React, Node.js, PostgreSQL)"
            value={qTools}
            onChange={(e) => setQTools(e.target.value)}
          />

          <Textarea
            rows={3}
            placeholder="Describe what you built or did in your own words, messy is fine (e.g. helped build REST endpoints for an internal order tracker and fixed login bugs)"
            value={qWords}
            onChange={(e) => setQWords(e.target.value)}
          />

          <TextInput
            type="text"
            placeholder="Any real result (optional, no fake numbers)"
            value={qResult}
            onChange={(e) => setQResult(e.target.value)}
          />

          {qErr && <p className="text-[12px] text-error">{qErr}</p>}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={draftLoading}
              onClick={handleQuickAddExpInstant}
              className="h-8 px-space-3 rounded-full border border-outline bg-surface text-obsidian font-label text-label-sm font-medium hover:bg-surface-hover disabled:opacity-50"
            >
              Add experience
            </button>
            <button
              type="button"
              disabled={draftLoading}
              onClick={() => void handleDraftExpWithAi(false)}
              className="h-8 px-space-4 rounded-full bg-primary text-on-primary font-label text-label-sm font-semibold hover:bg-obsidian disabled:opacity-50"
            >
              {draftLoading ? 'Drafting…' : 'Make it strong (AI)'}
            </button>
          </div>

          {aiDraft && (
            <div className="rounded-lg border border-primary/40 bg-surface p-space-3 flex flex-col gap-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-primary">
                  Based on: your words{aiDraft.usedFallback ? ' (clean template fallback)' : ''}
                </span>
                <span className="text-muted">Nothing is added until you accept</span>
              </div>

              <ul className="space-y-1.5 text-[13px] text-obsidian list-disc pl-5">
                {aiDraft.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>

              {aiDraft.questions.length > 0 && (
                <div className="pt-2 border-t border-outline flex flex-col gap-2">
                  <span className="text-[11px] font-medium text-on-surface-variant">
                    Want to make it sharper? Answer if true (skip if unsure):
                  </span>
                  {aiDraft.questions.map((q, i) => (
                    <div key={i} className="flex flex-col gap-1">
                      <span className="text-[12px] text-obsidian">{q}</span>
                      <TextInput
                        type="text"
                        placeholder="Optional answer..."
                        value={followUpAnswers[i] ?? ''}
                        onChange={(e) =>
                          setFollowUpAnswers((prev) => ({ ...prev, [i]: e.target.value }))
                        }
                      />
                    </div>
                  ))}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={draftLoading}
                      onClick={() => void handleDraftExpWithAi(true)}
                      className="h-7 px-3 rounded-full border border-primary/40 bg-primary-container/40 text-primary text-caption-xs font-semibold hover:bg-primary-container disabled:opacity-50"
                    >
                      {draftLoading ? 'Updating…' : 'Re-draft with answers'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline">
                <button
                  type="button"
                  onClick={() => setAiDraft(null)}
                  className="h-8 px-3 rounded-full border border-outline text-label-sm"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() =>
                    appendExperienceWithTools({
                      role: qRole.trim(),
                      company: qCompany.trim(),
                      employmentType: qType,
                      dates: qDates.trim(),
                      technologies: parseSkillInputText(qTools),
                      bullets: aiDraft.bullets,
                      sourceText: [qWords.trim(), qResult.trim(), ...Object.values(followUpAnswers).map((s) => s.trim())]
                        .filter(Boolean)
                        .join('\n'),
                    })
                  }
                  className="h-8 px-4 rounded-full bg-primary text-on-primary text-label-sm font-semibold"
                >
                  Accept &amp; add experience
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {doc.experience.length === 0 ? (
        <div className="rounded-lg border border-dashed border-outline-strong p-space-6 text-center text-body-sm text-muted">
          No experience entries yet. Freshers can leave this empty (empty sections are hidden in the PDF).
        </div>
      ) : (
        doc.experience.map((exp, idx) => (
          <article
            key={idx}
            draggable
            onDragStart={() => setDragIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx !== null && dragIdx !== idx) {
                onChange({ ...doc, experience: moveArrayItem(doc.experience, dragIdx, idx) });
              }
              setDragIdx(null);
            }}
            className="rounded-lg border border-outline bg-surface-subtle p-space-4 flex flex-col gap-space-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-space-2">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-muted cursor-grab">
                  drag_indicator
                </span>
                <span className="font-title text-title-sm text-obsidian">
                  {exp.role || `Experience #${idx + 1}`}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() =>
                    onChange({ ...doc, experience: moveArrayItem(doc.experience, idx, idx - 1) })
                  }
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={idx === doc.experience.length - 1}
                  onClick={() =>
                    onChange({ ...doc, experience: moveArrayItem(doc.experience, idx, idx + 1) })
                  }
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const copy = [...doc.experience];
                    copy.splice(idx + 1, 0, structuredClone(exp));
                    onChange({ ...doc, experience: copy });
                  }}
                  className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs hover:bg-surface-hover"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteItem(exp.role || exp.company || 'experience', doc);
                    onChange({
                      ...doc,
                      experience: doc.experience.filter((_, i) => i !== idx),
                    });
                  }}
                  className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs text-error hover:bg-error-container/40"
                >
                  Delete
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
              <TextInput
                type="text"
                placeholder="Job title *"
                value={exp.role}
                onChange={(e) => updateExp(idx, { role: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="Company *"
                value={exp.company}
                onChange={(e) => updateExp(idx, { company: e.target.value })}
              />
              <Select
                value={exp.employmentType}
                onChange={(e) => updateExp(idx, { employmentType: e.target.value })}
              >
                <option value="">Employment type (optional)</option>
                <option value="Full-time">Full-time</option>
                <option value="Internship">Internship</option>
                <option value="Part-time">Part-time</option>
                <option value="Freelance">Freelance</option>
              </Select>
              <TextInput
                type="text"
                placeholder="Location or Remote"
                value={exp.location}
                onChange={(e) => updateExp(idx, { location: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-[12px] items-center">
              <DateInput
                placeholder="Printed dates * (e.g. May 2024 – Aug 2024)"
                value={exp.dates}
                onChange={(e) => updateExp(idx, { dates: e.target.value })}
                containerClassName="sm:col-span-2"
              />
              <Checkbox
                label="Currently working"
                checked={exp.current}
                onChange={(e) => updateExp(idx, { current: e.target.checked })}
              />
            </div>

            <CommaListInput
              placeholder="Technologies (comma-separated tags)"
              values={exp.technologies ?? []}
              onChangeValues={(technologies) => updateExp(idx, { technologies })}
              onBlurValues={(tools) => {
                if (tools.length === 0) return;
                const merged = mergeToolsIntoSkills(doc, tools);
                if (merged.skills.length !== doc.skills.length) {
                  onChange({
                    ...doc,
                    ...merged,
                    experience: doc.experience.map((e, i) =>
                      i === idx ? { ...e, technologies: tools } : e
                    ),
                  });
                }
              }}
            />

            <BulletListEditor
              bullets={exp.bullets}
              sectionType="experience"
              techContext={exp.technologies ?? []}
              sourceText={exp.sourceText}
              onChange={(nextBullets) => updateExp(idx, { bullets: nextBullets })}
            />
          </article>
        ))
      )}
    </div>
  );
}

export function ProjectsEditor({
  doc,
  isScratchStart = false,
  onChange,
  onDeleteItem,
}: {
  doc: ResumeDocument;
  isScratchStart?: boolean;
  onChange: (next: ResumeDocument) => void;
  onDeleteItem: (label: string, prevDoc: ResumeDocument) => void;
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [quickOpen, setQuickOpen] = useState<boolean>(doc.projects.length === 0 || isScratchStart);
  const [qName, setQName] = useState('');
  const [qTools, setQTools] = useState('');
  const [qWords, setQWords] = useState('');
  const [qResult, setQResult] = useState('');
  const githubImportEnabled = process.env.NEXT_PUBLIC_ENABLE_GITHUB_IMPORT !== 'false';
  const [qGithubUrl, setQGithubUrl] = useState('');
  const [qCodeUrl, setQCodeUrl] = useState('');
  const [qOwnRepoConfirmed, setQOwnRepoConfirmed] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);
  const [qErr, setQErr] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [cardWordsIdx, setCardWordsIdx] = useState<number | null>(null);
  const [cardWordsText, setCardWordsText] = useState('');
  const [cardWordsLoading, setCardWordsLoading] = useState(false);
  const [cardWordsErr, setCardWordsErr] = useState<string | null>(null);
  const [cardWordsDraft, setCardWordsDraft] = useState<{
    idx: number;
    description: string;
    bullets: string[];
    usedFallback?: boolean;
  } | null>(null);
  const [aiDraft, setAiDraft] = useState<{
    description: string;
    bullets: string[];
    questions: string[];
    usedFallback?: boolean;
  } | null>(null);
  const [followUpAnswers, setFollowUpAnswers] = useState<Record<number, string>>({});

  const starterIdeas = useMemo(
    () => learningPlan(toMatchCoreResume(doc), STARTER_REQUIREMENTS).slice(0, 3),
    [doc]
  );

  const updateProj = (idx: number, patch: Partial<ResumeDocument['projects'][number]>) => {
    onChange({
      ...doc,
      projects: doc.projects.map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    });
  };

  const resetQuickForm = () => {
    setQName('');
    setQTools('');
    setQWords('');
    setQResult('');
    setQGithubUrl('');
    setQCodeUrl('');
    setQOwnRepoConfirmed(false);
    setQErr(null);
    setAiDraft(null);
    setFollowUpAnswers({});
  };

  const handleImportGithub = async () => {
    const repoUrl = qGithubUrl.trim();
    if (!repoUrl) {
      setQErr('Paste a public github.com/<owner>/<repo> URL first.');
      return;
    }
    if (!qOwnRepoConfirmed) {
      setQErr('Confirm "This is my own project" before importing.');
      return;
    }
    setQErr(null);
    setGithubLoading(true);
    try {
      const res = await fetch('/api/resumes/github-readme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        name?: string;
        codeUrl?: string;
        tools?: string[];
        rawDescription?: string;
        error?: string;
      };
      if (!res.ok || !data.name) {
        setQErr(data.error || 'Could not import that GitHub README.');
        return;
      }
      setQName(data.name);
      if (Array.isArray(data.tools) && data.tools.length > 0) {
        setQTools(data.tools.join(', '));
      }
      if (data.rawDescription) {
        setQWords(data.rawDescription);
      }
      if (data.codeUrl) {
        setQCodeUrl(data.codeUrl);
      }
    } catch {
      setQErr('Network error while reading GitHub repo.');
    } finally {
      setGithubLoading(false);
    }
  };

  const appendProjectWithTools = ({
    name,
    description,
    tech,
    bullets,
    sourceText,
    codeUrl,
  }: {
    name: string;
    description: string;
    tech: string[];
    bullets: string[];
    sourceText: string;
    codeUrl?: string;
  }) => {
    const mergedSkills = mergeToolsIntoSkills(doc, tech);
    onChange({
      ...doc,
      ...mergedSkills,
      projects: [
        ...doc.projects,
        {
          name,
          description,
          role: '',
          tech,
          liveUrl: '',
          codeUrl: codeUrl || '',
          dates: '',
          bullets: bullets.length > 0 ? bullets : [''],
          sourceText,
        },
      ],
    });
    resetQuickForm();
    setQuickOpen(false);
  };

  const handleQuickAddInstant = () => {
    setQErr(null);
    const name = qName.trim();
    const words = qWords.trim();
    const tools = parseSkillInputText(qTools);
    if (!name || !words) {
      setQErr('Enter a project name and describe what you built.');
      return;
    }
    const bullet1 = buildQuickProjectBullet(words, tools);
    const bullets = [bullet1];
    if (qResult.trim()) {
      const r = qResult.trim().replace(/[.!?]+$/, '');
      bullets.push(`${r.charAt(0).toUpperCase()}${r.slice(1)}.`);
    }
    const sourceText = [words, qResult.trim()].filter(Boolean).join('\n');
    appendProjectWithTools({
      name,
      description: '',
      tech: tools,
      bullets,
      sourceText,
      codeUrl: qCodeUrl,
    });
  };

  const handleDraftWithAi = async (withFollowUps = false) => {
    setQErr(null);
    const name = qName.trim();
    const words = qWords.trim();
    const tools = parseSkillInputText(qTools);
    if (!name || words.length < 10) {
      setQErr('Enter a project name and at least a short sentence describing what you built.');
      return;
    }
    const answers =
      withFollowUps && aiDraft
        ? aiDraft.questions
            .map((question, idx) => ({ question, answer: (followUpAnswers[idx] ?? '').trim() }))
            .filter((qa) => qa.answer.length > 0)
        : [];

    setDraftLoading(true);
    try {
      const res = await fetch('/api/resumes/draft-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          rawDescription: words,
          tools,
          result: qResult.trim() || undefined,
          answers,
          kind: 'project',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        description?: string;
        bullets?: string[];
        questions?: string[];
        usedFallback?: boolean;
        error?: string;
      };
      if (!res.ok || !data.bullets?.length) {
        setQErr(data.error || 'Could not draft bullets right now. Try Add project instead.');
        return;
      }
      setAiDraft({
        description: data.description || '',
        bullets: data.bullets,
        questions: data.questions ?? [],
        usedFallback: data.usedFallback,
      });
      setFollowUpAnswers({});
    } catch {
      setQErr('Network error while drafting. Use Add project for an instant save.');
    } finally {
      setDraftLoading(false);
    }
  };

  const handleCardMakeStrong = async (idx: number) => {
    const proj = doc.projects[idx];
    if (!proj) return;
    const words = cardWordsText.trim();
    if (words.length < 10) {
      setCardWordsErr('Write at least a short sentence describing what you built.');
      return;
    }
    setCardWordsErr(null);
    setCardWordsLoading(true);
    try {
      const res = await fetch('/api/resumes/draft-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: proj.name.trim() || `Project #${idx + 1}`,
          rawDescription: words,
          tools: proj.tech,
          kind: 'project',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        description?: string;
        bullets?: string[];
        usedFallback?: boolean;
        error?: string;
      };
      if (!res.ok || !data.bullets?.length) {
        setCardWordsErr(data.error || 'Could not draft bullets right now.');
        return;
      }
      setCardWordsDraft({
        idx,
        description: data.description || proj.description,
        bullets: data.bullets,
        usedFallback: data.usedFallback,
      });
    } catch {
      setCardWordsErr('Network error while drafting bullets.');
    } finally {
      setCardWordsLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-space-4">
      <div className="flex flex-wrap items-center justify-between gap-space-2">
        <span className="font-body text-body-sm text-on-surface-variant">
          Guide: (1) Problem solved, (2) What you built, (3) Result achieved.
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickOpen((v) => !v)}
            className="h-8 px-space-3 rounded-full border border-primary/40 bg-primary-container/40 text-primary font-label text-label-sm font-semibold hover:bg-primary-container"
          >
            {quickOpen ? 'Hide quick add' : 'Quick add project'}
          </button>
          <button
            type="button"
            onClick={() =>
              onChange({
                ...doc,
                projects: [
                  ...doc.projects,
                  {
                    name: '',
                    description: '',
                    role: '',
                    tech: [],
                    liveUrl: '',
                    codeUrl: '',
                    dates: '',
                    bullets: [''],
                  },
                ],
              })
            }
            className="h-8 px-space-3 rounded-full bg-primary text-on-primary font-label text-label-sm font-semibold"
          >
            + Add Project
          </button>
        </div>
      </div>

      {quickOpen && (
        <div className="rounded-xl border border-primary/35 bg-primary-container/20 p-space-4 flex flex-col gap-space-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] uppercase tracking-wider text-primary font-semibold">
              Quick add · Describe it in your own words
            </span>
            <span className="text-[11px] text-muted">Tools auto-sync into Skills</span>
          </div>

          {githubImportEnabled && (
            <div className="flex flex-col gap-2 rounded-lg border border-outline bg-surface p-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <TextInput
                  type="text"
                  placeholder="GitHub repo URL (optional, e.g. github.com/user/repo)"
                  value={qGithubUrl}
                  onChange={(e) => setQGithubUrl(e.target.value)}
                  containerClassName="flex-1"
                />
                <button
                  type="button"
                  disabled={githubLoading || !qGithubUrl.trim() || !qOwnRepoConfirmed}
                  onClick={() => void handleImportGithub()}
                  className="h-10 px-3.5 rounded-lg border border-outline bg-surface-subtle text-[12.5px] font-medium text-obsidian hover:bg-surface-hover disabled:opacity-45 shrink-0"
                >
                  {githubLoading ? 'Importing…' : 'Import README'}
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Checkbox
                  label="This is my own project"
                  checked={qOwnRepoConfirmed}
                  onChange={(e) => setQOwnRepoConfirmed(e.target.checked)}
                />
                <span className="text-[11px] text-muted">
                  Imported text still goes through our fact-locked check — verify every claim.
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextInput
              type="text"
              placeholder="Project Name (e.g. Task Tracker API)"
              value={qName}
              onChange={(e) => setQName(e.target.value)}
            />
            <TextInput
              type="text"
              placeholder="Tools Used (comma-separated, e.g. React, FastAPI, PostgreSQL)"
              value={qTools}
              onChange={(e) => setQTools(e.target.value)}
            />
          </div>

          <Textarea
            rows={3}
            placeholder="Describe it in your own words, messy is fine (e.g. built an api with jwt login for my college team to track tasks)"
            value={qWords}
            onChange={(e) => setQWords(e.target.value)}
          />

          <TextInput
            type="text"
            placeholder="Any real result (optional, no fake numbers)"
            value={qResult}
            onChange={(e) => setQResult(e.target.value)}
          />

          {qErr && <p className="text-[12px] text-error">{qErr}</p>}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={draftLoading}
              onClick={handleQuickAddInstant}
              className="h-8 px-space-3 rounded-full border border-outline bg-surface text-obsidian font-label text-label-sm font-medium hover:bg-surface-hover disabled:opacity-50"
            >
              Add project
            </button>
            <button
              type="button"
              disabled={draftLoading}
              onClick={() => void handleDraftWithAi(false)}
              className="h-8 px-space-4 rounded-full bg-primary text-on-primary font-label text-label-sm font-semibold hover:bg-obsidian disabled:opacity-50"
            >
              {draftLoading ? 'Drafting…' : 'Make it strong (AI)'}
            </button>
          </div>

          {aiDraft && (
            <div className="rounded-lg border border-primary/40 bg-surface p-space-3 flex flex-col gap-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-primary">
                  Based on: your words{aiDraft.usedFallback ? ' (clean template fallback)' : ''}
                </span>
                <span className="text-muted">Nothing is added until you accept</span>
              </div>

              {aiDraft.description && (
                <div className="text-[12.5px] text-on-surface-variant">
                  <span className="font-mono text-[10px] uppercase mr-1.5">One-line:</span>
                  {aiDraft.description}
                </div>
              )}

              <ul className="space-y-1.5 text-[13px] text-obsidian list-disc pl-5">
                {aiDraft.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>

              {aiDraft.questions.length > 0 && (
                <div className="pt-2 border-t border-outline flex flex-col gap-2">
                  <span className="text-[11px] font-medium text-on-surface-variant">
                    Want to make it sharper? Answer if true (skip if unsure):
                  </span>
                  {aiDraft.questions.map((q, i) => (
                    <div key={i} className="flex flex-col gap-1">
                      <span className="text-[12px] text-obsidian">{q}</span>
                      <TextInput
                        type="text"
                        placeholder="Optional answer..."
                        value={followUpAnswers[i] ?? ''}
                        onChange={(e) =>
                          setFollowUpAnswers((prev) => ({ ...prev, [i]: e.target.value }))
                        }
                      />
                    </div>
                  ))}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={draftLoading}
                      onClick={() => void handleDraftWithAi(true)}
                      className="h-7 px-3 rounded-full border border-primary/40 bg-primary-container/40 text-primary text-caption-xs font-semibold hover:bg-primary-container disabled:opacity-50"
                    >
                      {draftLoading ? 'Updating…' : 'Re-draft with answers'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-outline">
                <button
                  type="button"
                  onClick={() => setAiDraft(null)}
                  className="h-8 px-3 rounded-full border border-outline text-label-sm"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() =>
                    appendProjectWithTools({
                      name: qName.trim(),
                      description: aiDraft.description,
                      tech: parseSkillInputText(qTools),
                      bullets: aiDraft.bullets,
                      sourceText: [qWords.trim(), qResult.trim(), ...Object.values(followUpAnswers).map((s) => s.trim())]
                        .filter(Boolean)
                        .join('\n'),
                      codeUrl: qCodeUrl,
                    })
                  }
                  className="h-8 px-4 rounded-full bg-primary text-on-primary text-label-sm font-semibold"
                >
                  Accept &amp; add project
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {doc.projects.length === 0 ? (
        <div className="rounded-lg border border-dashed border-outline-strong p-space-4 flex flex-col gap-3">
          <p className="text-body-sm text-muted text-center">
            No projects yet. Use Quick Add above, or start building one of these ideas first:
          </p>
          <div className="rounded-lg bg-surface-subtle border border-outline p-3 flex flex-col gap-2">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted font-semibold">
              Starter project ideas — build it first, then add it
            </span>
            <ul className="space-y-1.5 text-[12.5px] text-obsidian">
              {starterIdeas.map((idea) => (
                <li key={idea.family} className="flex flex-col">
                  <span className="font-medium">{idea.project}</span>
                  <span className="text-[11.5px] text-muted">
                    Skills: {idea.skills.join(', ')} · ~{idea.hours}h build
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        doc.projects.map((proj, idx) => (
          <article
            key={idx}
            draggable
            onDragStart={() => setDragIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx !== null && dragIdx !== idx) {
                onChange({ ...doc, projects: moveArrayItem(doc.projects, dragIdx, idx) });
              }
              setDragIdx(null);
            }}
            className="rounded-lg border border-outline bg-surface-subtle p-space-4 flex flex-col gap-space-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-space-2">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-muted cursor-grab">
                  drag_indicator
                </span>
                <span className="font-title text-title-sm text-obsidian">
                  {proj.name || `Project #${idx + 1}`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (cardWordsIdx === idx) {
                      setCardWordsIdx(null);
                      setCardWordsDraft(null);
                      setCardWordsErr(null);
                    } else {
                      setCardWordsIdx(idx);
                      setCardWordsText(proj.sourceText || proj.bullets.filter(Boolean).join(' '));
                      setCardWordsDraft(null);
                      setCardWordsErr(null);
                    }
                  }}
                  className="h-7 px-2.5 rounded border border-primary/40 bg-primary-container/35 text-primary text-caption-xs font-medium hover:bg-primary-container"
                >
                  {cardWordsIdx === idx ? 'Close words box' : 'Describe in your own words'}
                </button>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() =>
                    onChange({ ...doc, projects: moveArrayItem(doc.projects, idx, idx - 1) })
                  }
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={idx === doc.projects.length - 1}
                  onClick={() =>
                    onChange({ ...doc, projects: moveArrayItem(doc.projects, idx, idx + 1) })
                  }
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const copy = [...doc.projects];
                    copy.splice(idx + 1, 0, structuredClone(proj));
                    onChange({ ...doc, projects: copy });
                  }}
                  className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteItem(proj.name || 'project', doc);
                    onChange({
                      ...doc,
                      projects: doc.projects.filter((_, i) => i !== idx),
                    });
                  }}
                  className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs text-error"
                >
                  Delete
                </button>
              </div>
            </div>

            {cardWordsIdx === idx && (
              <div className="rounded-lg border border-primary/35 bg-surface p-3 flex flex-col gap-2.5">
                <span className="text-[11.5px] font-medium text-obsidian">
                  Describe {proj.name || 'this project'} in your own words (messy is fine):
                </span>
                <Textarea
                  rows={2}
                  value={cardWordsText}
                  onChange={(e) => setCardWordsText(e.target.value)}
                  placeholder="What did you build, with what tools, and who used it?"
                />
                {cardWordsErr && <p className="text-[11.5px] text-error">{cardWordsErr}</p>}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCardWordsIdx(null);
                      setCardWordsDraft(null);
                    }}
                    className="h-7 px-3 rounded-full border border-outline text-caption-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={cardWordsLoading}
                    onClick={() => void handleCardMakeStrong(idx)}
                    className="h-7 px-3.5 rounded-full bg-primary text-on-primary text-caption-xs font-semibold disabled:opacity-50"
                  >
                    {cardWordsLoading ? 'Drafting…' : 'Make it strong (AI)'}
                  </button>
                </div>

                {cardWordsDraft?.idx === idx && (
                  <div className="rounded-lg border border-primary/40 bg-primary-container/15 p-2.5 flex flex-col gap-2">
                    <span className="text-[11px] font-semibold text-primary">
                      Based on: your words{cardWordsDraft.usedFallback ? ' (clean template fallback)' : ''}
                    </span>
                    <ul className="list-disc pl-5 space-y-1 text-[12.5px] text-obsidian">
                      {cardWordsDraft.bullets.map((b, bi) => (
                        <li key={bi}>{b}</li>
                      ))}
                    </ul>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setCardWordsDraft(null)}
                        className="h-7 px-3 rounded-full border border-outline bg-surface text-caption-xs"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          updateProj(idx, {
                            description: cardWordsDraft.description || proj.description,
                            bullets: cardWordsDraft.bullets,
                            sourceText: cardWordsText.trim(),
                          });
                          setCardWordsIdx(null);
                          setCardWordsDraft(null);
                        }}
                        className="h-7 px-3.5 rounded-full bg-primary text-on-primary text-caption-xs font-semibold"
                      >
                        Accept &amp; replace bullets
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
              <TextInput
                type="text"
                placeholder="Project name *"
                value={proj.name}
                onChange={(e) => updateProj(idx, { name: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="Your role (e.g. Solo Builder, Backend Lead)"
                value={proj.role}
                onChange={(e) => updateProj(idx, { role: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="One-line description"
                value={proj.description}
                onChange={(e) => updateProj(idx, { description: e.target.value })}
                containerClassName="sm:col-span-2"
              />
              <CommaListInput
                placeholder="Technologies (comma-separated)"
                values={proj.tech}
                onChangeValues={(tech) => updateProj(idx, { tech })}
                onBlurValues={(tools) => {
                  if (tools.length === 0) return;
                  const merged = mergeToolsIntoSkills(doc, tools);
                  if (merged.skills.length !== doc.skills.length) {
                    onChange({
                      ...doc,
                      ...merged,
                      projects: doc.projects.map((p, i) =>
                        i === idx ? { ...p, tech: tools } : p
                      ),
                    });
                  }
                }}
              />
              <DateInput
                placeholder="Dates (e.g. Jan 2025 – Mar 2025)"
                value={proj.dates}
                onChange={(e) => updateProj(idx, { dates: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="Live link (URL)"
                value={proj.liveUrl}
                onChange={(e) => updateProj(idx, { liveUrl: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="Code link (GitHub URL)"
                value={proj.codeUrl}
                onChange={(e) => updateProj(idx, { codeUrl: e.target.value })}
              />
            </div>

            <BulletListEditor
              bullets={proj.bullets}
              sectionType="project"
              techContext={proj.tech}
              sourceText={proj.sourceText}
              placeholderPrefix="Prompt"
              onChange={(nextBullets) => updateProj(idx, { bullets: nextBullets })}
            />
          </article>
        ))
      )}
    </div>
  );
}

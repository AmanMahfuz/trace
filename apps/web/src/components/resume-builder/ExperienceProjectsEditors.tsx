'use client';

import { useState } from 'react';
import { cleanPastedBullets, lintBullet, parseSkillInputText, type ResumeDocument } from '@/lib/schemas';
import { moveArrayItem } from './sectionHelpers';
import { Checkbox, DateInput, Select, TextInput } from '@/components/ui/FormControls';

export function BulletListEditor({
  bullets,
  sectionType,
  techContext,
  placeholderPrefix = 'Bullet',
  onChange,
}: {
  bullets: string[];
  sectionType: 'experience' | 'project';
  techContext: string[];
  placeholderPrefix?: string;
  onChange: (next: string[]) => void;
}) {
  const [improvingIdx, setImprovingIdx] = useState<number | null>(null);
  const [improvedDraft, setImprovedDraft] = useState<{ idx: number; text: string } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const safeBullets = bullets.length > 0 ? bullets : [''];

  const handleImprove = async (idx: number) => {
    const text = safeBullets[idx]?.trim() ?? '';
    if (text.length < 5) {
      setAiError('Write at least a short bullet before clicking Improve.');
      return;
    }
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
          techStackContext: techContext.slice(0, 6),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        options?: Array<{ rewritten_text?: string }>;
        error?: string;
      };
      const rewritten = data.options?.[0]?.rewritten_text?.trim();
      if (!res.ok || !rewritten) {
        setAiError(data.error || 'Could not polish bullet.');
        return;
      }
      setImprovedDraft({ idx, text: rewritten });
    } catch {
      setAiError('Network error while polishing bullet.');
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
                onClick={() => handleImprove(idx)}
                className="h-9 px-2.5 rounded border border-primary/40 bg-primary-container/40 text-primary font-label text-caption-xs hover:bg-primary-container disabled:opacity-50 shrink-0"
              >
                {improvingIdx === idx ? '…' : 'Improve'}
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

            {improvedDraft?.idx === idx && (
              <div className="ml-6 rounded border border-primary/40 bg-surface p-2.5 flex flex-col gap-space-2">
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
      <div className="flex items-center justify-between">
        <span className="font-body text-body-sm text-on-surface-variant">
          Newest first. Use consistent dates (e.g. May 2024 – Aug 2024).
        </span>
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

            <TextInput
              type="text"
              placeholder="Technologies (comma-separated tags)"
              value={(exp.technologies ?? []).join(', ')}
              onChange={(e) =>
                updateExp(idx, {
                  technologies: parseSkillInputText(e.target.value),
                })
              }
            />

            <BulletListEditor
              bullets={exp.bullets}
              sectionType="experience"
              techContext={exp.technologies ?? []}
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
  onChange,
  onDeleteItem,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
  onDeleteItem: (label: string, prevDoc: ResumeDocument) => void;
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const updateProj = (idx: number, patch: Partial<ResumeDocument['projects'][number]>) => {
    onChange({
      ...doc,
      projects: doc.projects.map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    });
  };

  return (
    <div className="flex flex-col gap-space-4">
      <div className="flex flex-wrap items-center justify-between gap-space-2">
        <span className="font-body text-body-sm text-on-surface-variant">
          Guide: (1) Problem solved, (2) What you built, (3) Result achieved.
        </span>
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

      {doc.projects.length === 0 ? (
        <div className="rounded-lg border border-dashed border-outline-strong p-space-6 text-center text-body-sm text-muted">
          No projects yet. Click &ldquo;+ Add Project&rdquo; to showcase your builds.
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
              <div className="flex items-center gap-1.5">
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
              <TextInput
                type="text"
                placeholder="Technologies (comma-separated)"
                value={proj.tech.join(', ')}
                onChange={(e) =>
                  updateProj(idx, {
                    tech: parseSkillInputText(e.target.value),
                  })
                }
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
              placeholderPrefix="Prompt"
              onChange={(nextBullets) => updateProj(idx, { bullets: nextBullets })}
            />
          </article>
        ))
      )}
    </div>
  );
}

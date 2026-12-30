'use client';

import { useState } from 'react';
import {
  buildResumeView,
  computeWordDiff,
  stripMarkdownBold,
  type ResumeDocument,
} from '@/lib/schemas';
import type { PreviewDoubleClickTarget } from '@/components/InteractiveA4Preview';

export interface InlinePendingSuggestion {
  id: string;
  sectionPath: string;
  originalText: string;
  suggestedText: string;
  rationale?: string | null;
  diffType?: string | null;
}

export interface TailoredCanvasProps {
  resume: ResumeDocument;
  hiddenSkills: string[];
  seekingLine?: string;
  changedTargetIds?: Set<string>;
  flaggedTargetIds?: Set<string>;
  flashingTargetIds?: Record<string, boolean>;
  pendingDiffsByTargetId?: Record<string, InlinePendingSuggestion>;
  pendingReorderProjects?: InlinePendingSuggestion | null;
  pendingReorderSkills?: InlinePendingSuggestion | null;
  savingDiffId?: string | null;
  hoveredTargetId?: string | null;
  onHoverTargetId?: (targetId: string | null) => void;
  onAcceptDiff?: (diffId: string) => void;
  onSkipDiff?: (diffId: string) => void;
  onDoubleClickTarget?: (target: PreviewDoubleClickTarget) => void;
  onInlineEdit?: (payload: {
    targetId: string;
    sectionPath: string;
    originalText: string;
    newText: string;
  }) => void;
  onDeleteItem?: (payload: {
    targetId: string;
    sectionPath: string;
    originalText: string;
  }) => void;
  onAddBullet?: (payload: {
    section: 'experience' | 'projects';
    entryIdx: number;
    label: string;
    text?: string;
  }) => Promise<boolean> | void;
  onMoveProject?: (fromIdx: number, direction: 'up' | 'down') => void;
  onToggleSkill?: (skill: string) => void;
}

/**
 * Editable HTML/CSS A4 paper canvas matching TraceA4PdfDocument hierarchy.
 * Supports single-click inline editing, double-click AI refine, hover + Add bullet,
 * ↑/↓ project reordering, and application-scoped skill Hide/Restore (MASTER untouched).
 */
export function TailoredCanvas({
  resume,
  hiddenSkills,
  seekingLine = '',
  changedTargetIds = new Set(),
  flaggedTargetIds = new Set(),
  flashingTargetIds = {},
  pendingDiffsByTargetId = {},
  pendingReorderProjects = null,
  pendingReorderSkills = null,
  savingDiffId = null,
  hoveredTargetId = null,
  onHoverTargetId,
  onAcceptDiff,
  onSkipDiff,
  onDoubleClickTarget,
  onInlineEdit,
  onDeleteItem,
  onAddBullet,
  onMoveProject,
  onToggleSkill,
}: TailoredCanvasProps) {
  const view = buildResumeView(resume);
  const hiddenLower = new Set(hiddenSkills.map((s) => s.trim().toLowerCase()));
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [addingAt, setAddingAt] = useState<{
    section: 'experience' | 'projects';
    entryIdx: number;
    label: string;
  } | null>(null);
  const [newBulletDraft, setNewBulletDraft] = useState('');
  const [savingNewBullet, setSavingNewBullet] = useState(false);

  const submitNewBullet = async () => {
    if (!addingAt || savingNewBullet) return;
    const text = newBulletDraft.trim();
    if (text.length < 5) return;
    setSavingNewBullet(true);
    try {
      const ok = await onAddBullet?.({ ...addingAt, text });
      if (ok !== false) {
        setNewBulletDraft('');
        setAddingAt(null);
      }
    } finally {
      setSavingNewBullet(false);
    }
  };

  const startEdit = (key: string, currentText: string) => {
    setEditingKey(key);
    setDraftValue(stripMarkdownBold(currentText));
  };

  const commitEdit = (targetId: string, sectionPath: string, originalText: string) => {
    const clean = draftValue.trim();
    setEditingKey(null);
    if (!clean || clean === stripMarkdownBold(originalText).trim()) return;
    onInlineEdit?.({
      targetId,
      sectionPath,
      originalText,
      newText: clean,
    });
  };

  const cancelEdit = () => {
    setEditingKey(null);
    setDraftValue('');
  };

  const renderEditableText = (opts: {
    keyId: string;
    sectionPath: string;
    text: string;
    sectionType: 'summary' | 'experience' | 'project';
    multiline?: boolean;
    className?: string;
  }) => {
    const { keyId, sectionPath, text, sectionType, multiline = true, className = '' } = opts;
    if (editingKey === keyId) {
      return multiline ? (
        <textarea
          autoFocus
          rows={Math.max(2, Math.ceil(draftValue.length / 80))}
          value={draftValue}
          aria-label={`Edit ${sectionPath}`}
          onChange={(e) => setDraftValue(e.target.value)}
          onBlur={() => commitEdit(keyId, sectionPath, text)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') cancelEdit();
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              commitEdit(keyId, sectionPath, text);
            }
          }}
          className="w-full rounded border border-[#4F46E5] bg-white px-2 py-1 text-[11.5px] leading-[1.45] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/30"
        />
      ) : (
        <input
          autoFocus
          type="text"
          value={draftValue}
          aria-label={`Edit ${sectionPath}`}
          onChange={(e) => setDraftValue(e.target.value)}
          onBlur={() => commitEdit(keyId, sectionPath, text)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') cancelEdit();
            if (e.key === 'Enter') commitEdit(keyId, sectionPath, text);
          }}
          className="w-full rounded border border-[#4F46E5] bg-white px-2 py-0.5 text-[11.5px] text-center text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/30"
        />
      );
    }

    const isChanged = changedTargetIds.has(keyId);
    const isFlagged = flaggedTargetIds.has(keyId);
    const isHovered = hoveredTargetId === keyId;
    const isFlashing = Boolean(flashingTargetIds[keyId] || flashingTargetIds[sectionPath]);
    const pendingDiff = pendingDiffsByTargetId[keyId] ?? pendingDiffsByTargetId[sectionPath];

    if (pendingDiff && onAcceptDiff && onSkipDiff) {
      const segments = computeWordDiff(pendingDiff.originalText, pendingDiff.suggestedText);
      const isSaving = savingDiffId === pendingDiff.id;
      return (
        <div
          onMouseEnter={() => onHoverTargetId?.(keyId)}
          onMouseLeave={() => onHoverTargetId?.(null)}
          className={`resume-line rounded-r border-l-[3px] border-[#059669] bg-[#ECFDF5]/70 px-2 py-1.5 -mx-2 flex flex-col gap-1.5 ${
            isHovered ? 'ring-1 ring-[#005C55]/30' : ''
          }`}
        >
          <span className="text-[11.5px] leading-[1.45] text-[#181C1C]">
            {segments.map((seg, idx) => {
              const prev = idx > 0 ? segments[idx - 1] : null;
              const isPunct = /^[.,;:!?)\]]/.test(seg.text);
              const needsSpace = Boolean(prev && !isPunct && !/[(\[]$/.test(prev.text));
              if (seg.kind === 'added') {
                return (
                  <span key={`in-add-${idx}`}>
                    {needsSpace ? ' ' : null}
                    <span className="bg-[#DCFCE7] text-[#065F46] font-semibold px-0.5 rounded-sm">
                      {seg.text}
                    </span>
                  </span>
                );
              }
              if (seg.kind === 'removed') {
                return (
                  <span key={`in-rem-${idx}`}>
                    {needsSpace ? ' ' : null}
                    <span className="line-through text-[#9F1239] bg-[#FFE4E6]/70 px-0.5 rounded-sm text-[10.5px]">
                      {seg.text}
                    </span>
                  </span>
                );
              }
              return (
                <span key={`in-same-${idx}`}>
                  {needsSpace ? ' ' : null}
                  {seg.text}
                </span>
              );
            })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={(e) => {
                e.stopPropagation();
                onAcceptDiff(pendingDiff.id);
              }}
              className="px-2 py-0.5 rounded bg-[#005C55] text-white hover:bg-[#0F766E] text-[10.5px] font-medium transition-colors disabled:opacity-50"
            >
              Accept
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={(e) => {
                e.stopPropagation();
                onSkipDiff(pendingDiff.id);
              }}
              className="px-2 py-0.5 rounded border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3] text-[10.5px] font-medium transition-colors disabled:opacity-50"
            >
              Skip
            </button>
            {pendingDiff.rationale && (
              <span className="text-[10px] text-[#065F46]/90 truncate max-w-[360px]">
                {pendingDiff.rationale.replace(/^\[(safe|review|reject)\]\s*/i, '')}
              </span>
            )}
          </div>
        </div>
      );
    }

    return (
      <span
        role="button"
        tabIndex={0}
        title="Double-click for edit & rewrite options"
        onDoubleClick={(e) => {
          e.stopPropagation();
          setEditingKey(null);
          onDoubleClickTarget?.({
            targetId: keyId,
            sectionPath,
            text,
            sectionType,
          });
        }}
        onMouseEnter={() => onHoverTargetId?.(keyId)}
        onMouseLeave={() => onHoverTargetId?.(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onDoubleClickTarget?.({
              targetId: keyId,
              sectionPath,
              text,
              sectionType,
            });
          }
        }}
        className={`block cursor-text rounded transition-all duration-150 px-1.5 py-0.5 -mx-1.5 ${
          isFlashing
            ? 'resume-line is-applied rounded-r pl-2'
            : isChanged
              ? 'bg-[#EEF2FF] border-l-[3px] border-[#4F46E5] pl-2 text-[#1E1B4B]'
              : isHovered
                ? 'bg-[#E8F3F0]/80 ring-1 ring-[#005C55]/30'
                : 'hover:bg-[#F7FAF8]'
        } ${className}`}
      >
        {isFlagged && (
          <span
            className="inline-block w-1.5 h-1.5 rounded-full bg-[#B45309] mr-1.5 align-middle"
            title="Truth check flag on this line"
            aria-label="Truth flag"
          />
        )}
        {stripMarkdownBold(text)}
      </span>
    );
  };

  return (
    <div className="w-full shrink-0 overflow-x-hidden bg-white border border-[#BDC9C6] shadow-paper rounded-md px-6 py-7 sm:px-9 sm:py-9 text-[#181C1C] text-[12px] leading-[1.45] flex flex-col gap-4 transition-all">
      {/* Header */}
      <div className="text-center flex flex-col items-center gap-1 border-b border-[#EBEFED] pb-3.5">
        <h2
          onMouseEnter={() => onHoverTargetId?.('basics.name')}
          onMouseLeave={() => onHoverTargetId?.(null)}
          className={`font-display text-[20px] font-bold tracking-tight text-[#181C1C] rounded px-2 transition-colors ${
            hoveredTargetId === 'basics.name' ? 'bg-[#E8F3F0]/80 ring-1 ring-[#005C55]/30' : ''
          }`}
        >
          {view.header.name}
        </h2>
        <div
          onMouseEnter={() => onHoverTargetId?.('basics.title')}
          onMouseLeave={() => onHoverTargetId?.(null)}
          className="w-full max-w-[460px] text-[12px] font-medium text-[#3E4947] group/headline flex items-center justify-center gap-1"
        >
          <div className="flex-1 min-w-0">
            {view.header.title ? (
              renderEditableText({
                keyId: 'basics.title',
                sectionPath: 'basics.title',
                text: view.header.title,
                sectionType: 'summary',
                multiline: false,
                className: 'text-center',
              })
            ) : (
              <span
                role="button"
                tabIndex={0}
                title="Click to add headline"
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingKey(null);
                  onDoubleClickTarget?.({
                    targetId: 'basics.title',
                    sectionPath: 'basics.title',
                    text: '',
                    sectionType: 'summary',
                  });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingKey(null);
                  onDoubleClickTarget?.({
                    targetId: 'basics.title',
                    sectionPath: 'basics.title',
                    text: '',
                    sectionType: 'summary',
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onDoubleClickTarget?.({
                      targetId: 'basics.title',
                      sectionPath: 'basics.title',
                      text: '',
                      sectionType: 'summary',
                    });
                  }
                }}
                className="block cursor-pointer rounded px-2 py-0.5 text-center text-[#6E7977] italic hover:bg-[#F7FAF8] hover:text-[#005C55] transition-colors"
              >
                Add headline
              </span>
            )}
          </div>
          {view.header.title && onDeleteItem && (
            <button
              type="button"
              onClick={() =>
                onDeleteItem({
                  targetId: 'basics.title',
                  sectionPath: 'basics.title',
                  originalText: view.header.title,
                })
              }
              title="Remove headline on this copy"
              aria-label="Delete headline"
              className="opacity-0 group-hover/headline:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded text-[10px] text-[#9F1239] hover:bg-[#FFE4E6] transition-opacity shrink-0"
            >
              ×
            </button>
          )}
        </div>
        {seekingLine.trim() && (
          <p className="text-[10.5px] italic text-[#005C55] font-medium">
            {seekingLine.trim()}
          </p>
        )}
        {view.header.contactParts.length > 0 && (
          <p
            onMouseEnter={() => onHoverTargetId?.('basics.contact')}
            onMouseLeave={() => onHoverTargetId?.(null)}
            className={`text-[10.5px] text-[#3E4947] flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 pt-0.5 rounded px-2 transition-colors ${
              hoveredTargetId === 'basics.contact' ? 'bg-[#E8F3F0]/80 ring-1 ring-[#005C55]/30' : ''
            }`}
          >
            {view.header.contactParts.map((part, idx) => (
              <span key={`tc-contact-${idx}`} className="inline-flex items-center gap-2">
                {idx > 0 && <span className="text-[#BDC9C6]">•</span>}
                {part.href ? (
                  <a
                    href={part.href}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#005C55] hover:underline"
                  >
                    {part.text}
                  </a>
                ) : (
                  <span>{part.text}</span>
                )}
              </span>
            ))}
          </p>
        )}
      </div>

      {/* Sections */}
      {view.sections.map((sec) => {
        if (sec.kind === 'summary') {
          return (
            <section key={sec.id} className="flex flex-col gap-1.5 group/summary">
              <div className="flex items-center justify-between border-b border-[#BDC9C6] pb-0.5">
                <h3 className="text-[10.5px] font-bold uppercase tracking-wider text-[#181C1C]">
                  {sec.title}
                </h3>
                {onDeleteItem && (
                  <button
                    type="button"
                    onClick={() =>
                      onDeleteItem({
                        targetId: 'summary',
                        sectionPath: 'summary',
                        originalText: sec.text,
                      })
                    }
                    title="Clear summary on this copy"
                    aria-label="Delete summary"
                    className="opacity-0 group-hover/summary:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded text-[10px] text-[#9F1239] hover:bg-[#FFE4E6] transition-opacity"
                  >
                    Delete
                  </button>
                )}
              </div>
              <div className="text-[11.5px] text-[#181C1C]">
                {renderEditableText({
                  keyId: 'summary',
                  sectionPath: 'summary',
                  text: sec.text,
                  sectionType: 'summary',
                })}
              </div>
            </section>
          );
        }

        if (sec.kind === 'skills') {
          const allSkills = Array.from(
            new Set([...resume.skills, ...hiddenSkills].filter(Boolean))
          );
          return (
            <section
              key={sec.id}
              onMouseEnter={() => onHoverTargetId?.('skills')}
              onMouseLeave={() => onHoverTargetId?.(null)}
              className={`flex flex-col gap-2 rounded p-1.5 -m-1.5 transition-colors ${
                hoveredTargetId === 'skills' ? 'bg-[#E8F3F0]/40 ring-1 ring-[#005C55]/25' : ''
              }`}
            >
              <div className="flex items-center justify-between border-b border-[#BDC9C6] pb-0.5">
                <h3 className="text-[10.5px] font-bold uppercase tracking-wider text-[#181C1C]">
                  {sec.title}
                </h3>
                <span className="font-mono text-[9.5px] text-[#6E7977]">
                  Click skill to hide/restore for this JD
                </span>
              </div>
              {pendingReorderSkills && onAcceptDiff && onSkipDiff && (
                <div className="rounded border-l-[3px] border-[#059669] bg-[#ECFDF5]/80 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#065F46]">
                  <span className="font-medium">
                    Suggested order:{' '}
                    <span className="bg-[#DCFCE7] px-1 rounded font-semibold">
                      {pendingReorderSkills.suggestedText}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={savingDiffId === pendingReorderSkills.id}
                      onClick={() => onAcceptDiff(pendingReorderSkills.id)}
                      className="px-2 py-0.5 rounded bg-[#005C55] text-white hover:bg-[#0F766E] font-medium disabled:opacity-50"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={savingDiffId === pendingReorderSkills.id}
                      onClick={() => onSkipDiff(pendingReorderSkills.id)}
                      className="px-2 py-0.5 rounded border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3] font-medium disabled:opacity-50"
                    >
                      Skip
                    </button>
                  </span>
                </div>
              )}
              {sec.groups.length > 1 ? (
                <div className="relative z-10 flex flex-col gap-1.5">
                  {sec.groups.map((g) => {
                    const groupSkills = g.items.map((i) => i.name);
                    return (
                      <div key={g.key} className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10.5px] font-semibold text-[#181C1C] mr-0.5">
                          {g.label}:
                        </span>
                        {groupSkills.map((skill) => {
                          const isHidden = hiddenLower.has(skill.trim().toLowerCase());
                          return (
                            <button
                              key={`tc-skill-${g.key}-${skill}`}
                              type="button"
                              onClick={() => onToggleSkill?.(skill)}
                              onMouseEnter={() => onHoverTargetId?.(`skill:${skill.trim().toLowerCase()}`)}
                              onMouseLeave={() => onHoverTargetId?.('skills')}
                              title={isHidden ? 'Click to restore on this resume' : 'Click to hide for this JD'}
                              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-all duration-150 ${
                                isHidden
                                  ? 'bg-[#EBEFED] border-[#BDC9C6] text-[#6E7977] line-through opacity-70 hover:opacity-100'
                                  : hoveredTargetId === `skill:${skill.trim().toLowerCase()}`
                                    ? 'bg-[#CCFBF1] border-[#005C55] text-[#003733]'
                                    : 'bg-[#F7FAF8] border-[#BDC9C6] text-[#181C1C] hover:border-[#B45309] hover:bg-[#FEF3C7]/40'
                              }`}
                            >
                              {skill}
                              {isHidden ? ' ↺' : ''}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                  {hiddenSkills.filter(
                    (hs) => !sec.groups.some((g) => g.items.some((i) => i.name.trim().toLowerCase() === hs.trim().toLowerCase()))
                  ).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] font-mono text-[#6E7977]">Hidden:</span>
                      {hiddenSkills
                        .filter(
                          (hs) =>
                            !sec.groups.some((g) =>
                              g.items.some((i) => i.name.trim().toLowerCase() === hs.trim().toLowerCase())
                            )
                        )
                        .map((skill) => (
                          <button
                            key={`tc-hidden-${skill}`}
                            type="button"
                            onClick={() => onToggleSkill?.(skill)}
                            title="Click to restore on this resume"
                            className="px-2 py-0.5 rounded-full text-[10.5px] font-medium border bg-[#EBEFED] border-[#BDC9C6] text-[#6E7977] line-through opacity-75 hover:opacity-100"
                          >
                            {skill} ↺
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="relative z-10 flex flex-wrap gap-1.5">
                  {allSkills.map((skill) => {
                    const isHidden = hiddenLower.has(skill.trim().toLowerCase());
                    return (
                      <button
                        key={`tc-skill-${skill}`}
                        type="button"
                        onClick={() => onToggleSkill?.(skill)}
                        onMouseEnter={() => onHoverTargetId?.(`skill:${skill.trim().toLowerCase()}`)}
                        onMouseLeave={() => onHoverTargetId?.('skills')}
                        title={isHidden ? 'Click to restore on this resume' : 'Click to hide for this JD'}
                        className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-all duration-150 ${
                          isHidden
                            ? 'bg-[#EBEFED] border-[#BDC9C6] text-[#6E7977] line-through opacity-70 hover:opacity-100'
                            : hoveredTargetId === `skill:${skill.trim().toLowerCase()}`
                              ? 'bg-[#CCFBF1] border-[#005C55] text-[#003733]'
                              : 'bg-[#F7FAF8] border-[#BDC9C6] text-[#181C1C] hover:border-[#B45309] hover:bg-[#FEF3C7]/40'
                        }`}
                      >
                        {skill}
                        {isHidden ? ' ↺' : ''}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        }

        if (sec.kind === 'experience') {
          return (
            <section key={sec.id} className="flex flex-col gap-2.5">
              <h3 className="text-[10.5px] font-bold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5">
                {sec.title}
              </h3>
              {sec.items.map((exp, eIdx) => (
                <div key={exp.id} className="group/item flex flex-col gap-1">
                  <div
                    onMouseEnter={() => onHoverTargetId?.(exp.id)}
                    onMouseLeave={() => onHoverTargetId?.(null)}
                    className={`flex items-baseline justify-between gap-2 rounded px-1 -mx-1 transition-colors ${
                      hoveredTargetId === exp.id ? 'bg-[#E8F3F0]/80 ring-1 ring-[#005C55]/30' : ''
                    }`}
                  >
                    <span className="font-semibold text-[11.5px] text-[#181C1C]">
                      {exp.headerLeft}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      {exp.dates && (
                        <span className="font-mono text-[10px] text-[#3E4947]">{exp.dates}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setAddingAt({
                            section: 'experience',
                            entryIdx: eIdx,
                            label: exp.company || exp.role || 'Experience',
                          });
                          setNewBulletDraft('');
                        }}
                        className="opacity-0 group-hover/item:opacity-100 focus:opacity-100 px-1.5 py-0.5 rounded bg-[#E8F3F0] text-[#003733] text-[9.5px] font-medium transition-opacity"
                      >
                        + Bullet
                      </button>
                    </div>
                  </div>
                  {exp.subtitleLine && (
                    <span className="text-[10.5px] text-[#6E7977]">{exp.subtitleLine}</span>
                  )}
                  <ul className="list-disc pl-4 flex flex-col gap-1 text-[11.5px]">
                    {exp.bullets.map((b, bIdx) => (
                      <li key={b.id} className="group/bullet pr-5 relative">
                        {renderEditableText({
                          keyId: b.id,
                          sectionPath: `experience[${eIdx}].bullets[${bIdx}]`,
                          text: b.text,
                          sectionType: 'experience',
                        })}
                        {onDeleteItem && (
                          <button
                            type="button"
                            onClick={() =>
                              onDeleteItem({
                                targetId: b.id,
                                sectionPath: `experience[${eIdx}].bullets[${bIdx}]`,
                                originalText: b.text,
                              })
                            }
                            title="Delete bullet on this copy"
                            aria-label={`Delete bullet ${bIdx + 1}`}
                            className="absolute right-0 top-0 opacity-0 group-hover/bullet:opacity-100 focus:opacity-100 px-1 rounded text-[11px] text-[#9F1239] hover:bg-[#FFE4E6] transition-opacity"
                          >
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {addingAt?.section === 'experience' && addingAt.entryIdx === eIdx && (
                    <div className="pl-4 pt-1 flex flex-col gap-1.5">
                      <textarea
                        autoFocus
                        rows={2}
                        aria-label={`New bullet for ${addingAt.label}`}
                        placeholder="Describe one real thing you built, fixed, or shipped..."
                        value={newBulletDraft}
                        onChange={(e) => setNewBulletDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setAddingAt(null);
                            setNewBulletDraft('');
                          }
                          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                            void submitNewBullet();
                          }
                        }}
                        className="w-full rounded border border-[#005C55] bg-[#F7FAF8] px-2 py-1.5 text-[11.5px] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={savingNewBullet || newBulletDraft.trim().length < 5}
                          onClick={() => void submitNewBullet()}
                          className="px-2.5 py-1 rounded bg-[#005C55] text-white hover:bg-[#0F766E] text-[10.5px] font-medium disabled:opacity-40"
                        >
                          {savingNewBullet ? 'Saving…' : 'Add bullet'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingAt(null);
                            setNewBulletDraft('');
                          }}
                          className="px-2 py-1 rounded border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3] text-[10.5px]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </section>
          );
        }

        if (sec.kind === 'projects') {
          return (
            <section key={sec.id} className="flex flex-col gap-2.5">
              <h3 className="text-[10.5px] font-bold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5">
                {sec.title}
              </h3>
              {pendingReorderProjects && onAcceptDiff && onSkipDiff && (
                <div className="rounded border-l-[3px] border-[#059669] bg-[#ECFDF5]/80 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#065F46]">
                  <span className="font-medium">
                    Reorder projects:{' '}
                    <span className="bg-[#DCFCE7] px-1 rounded font-semibold">
                      {pendingReorderProjects.suggestedText}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={savingDiffId === pendingReorderProjects.id}
                      onClick={() => onAcceptDiff(pendingReorderProjects.id)}
                      className="px-2 py-0.5 rounded bg-[#005C55] text-white hover:bg-[#0F766E] font-medium disabled:opacity-50"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={savingDiffId === pendingReorderProjects.id}
                      onClick={() => onSkipDiff(pendingReorderProjects.id)}
                      className="px-2 py-0.5 rounded border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3] font-medium disabled:opacity-50"
                    >
                      Skip
                    </button>
                  </span>
                </div>
              )}
              {sec.items.map((proj, pIdx) => (
                <div key={proj.id} className="group/item flex flex-col gap-1 transition-all duration-200">
                  <div
                    onMouseEnter={() => onHoverTargetId?.(proj.id)}
                    onMouseLeave={() => onHoverTargetId?.(null)}
                    className={`flex items-baseline justify-between gap-2 rounded px-1 -mx-1 transition-colors ${
                      hoveredTargetId === proj.id ? 'bg-[#E8F3F0]/80 ring-1 ring-[#005C55]/30' : ''
                    }`}
                  >
                    <span className="font-semibold text-[11.5px] text-[#181C1C]">
                      {proj.headerLeft}
                    </span>
                    <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover/item:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button
                        type="button"
                        disabled={pIdx === 0}
                        onClick={() => onMoveProject?.(pIdx, 'up')}
                        aria-label={`Move ${proj.name} up`}
                        className="px-1.5 py-0.5 rounded border border-[#BDC9C6] bg-white text-[10px] hover:bg-[#F1F4F3] disabled:opacity-30"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={pIdx === sec.items.length - 1}
                        onClick={() => onMoveProject?.(pIdx, 'down')}
                        aria-label={`Move ${proj.name} down`}
                        className="px-1.5 py-0.5 rounded border border-[#BDC9C6] bg-white text-[10px] hover:bg-[#F1F4F3] disabled:opacity-30"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddingAt({
                            section: 'projects',
                            entryIdx: pIdx,
                            label: proj.name || 'Project',
                          });
                          setNewBulletDraft('');
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#E8F3F0] text-[#003733] text-[9.5px] font-medium"
                      >
                        + Bullet
                      </button>
                    </div>
                  </div>
                  {proj.description && (
                    <span
                      onMouseEnter={() => onHoverTargetId?.(`${proj.id}-desc`)}
                      onMouseLeave={() => onHoverTargetId?.(null)}
                      className={`text-[10.5px] text-[#3E4947] rounded px-1 -mx-1 transition-colors ${
                        hoveredTargetId === `${proj.id}-desc` ? 'bg-[#E8F3F0]/80 ring-1 ring-[#005C55]/30' : ''
                      }`}
                    >
                      {proj.description}
                    </span>
                  )}
                  <ul className="list-disc pl-4 flex flex-col gap-1 text-[11.5px]">
                    {proj.bullets.map((b, bIdx) => (
                      <li key={b.id} className="group/bullet pr-5 relative">
                        {renderEditableText({
                          keyId: b.id,
                          sectionPath: `projects[${pIdx}].bullets[${bIdx}]`,
                          text: b.text,
                          sectionType: 'project',
                        })}
                        {onDeleteItem && (
                          <button
                            type="button"
                            onClick={() =>
                              onDeleteItem({
                                targetId: b.id,
                                sectionPath: `projects[${pIdx}].bullets[${bIdx}]`,
                                originalText: b.text,
                              })
                            }
                            title="Delete bullet on this copy"
                            aria-label={`Delete bullet ${bIdx + 1}`}
                            className="absolute right-0 top-0 opacity-0 group-hover/bullet:opacity-100 focus:opacity-100 px-1 rounded text-[11px] text-[#9F1239] hover:bg-[#FFE4E6] transition-opacity"
                          >
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {addingAt?.section === 'projects' && addingAt.entryIdx === pIdx && (
                    <div className="pl-4 pt-1 flex flex-col gap-1.5">
                      <textarea
                        autoFocus
                        rows={2}
                        aria-label={`New bullet for ${addingAt.label}`}
                        placeholder="Describe one real thing you built, fixed, or shipped..."
                        value={newBulletDraft}
                        onChange={(e) => setNewBulletDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setAddingAt(null);
                            setNewBulletDraft('');
                          }
                          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                            void submitNewBullet();
                          }
                        }}
                        className="w-full rounded border border-[#005C55] bg-[#F7FAF8] px-2 py-1.5 text-[11.5px] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={savingNewBullet || newBulletDraft.trim().length < 5}
                          onClick={() => void submitNewBullet()}
                          className="px-2.5 py-1 rounded bg-[#005C55] text-white hover:bg-[#0F766E] text-[10.5px] font-medium disabled:opacity-40"
                        >
                          {savingNewBullet ? 'Saving…' : 'Add bullet'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddingAt(null);
                            setNewBulletDraft('');
                          }}
                          className="px-2 py-1 rounded border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3] text-[10.5px]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </section>
          );
        }

        if (sec.kind === 'education') {
          return (
            <section key={sec.id} className="flex flex-col gap-1.5">
              <h3 className="text-[10.5px] font-bold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5">
                {sec.title}
              </h3>
              {sec.items.map((edu) => (
                <div
                  key={edu.id}
                  onMouseEnter={() => onHoverTargetId?.(edu.id)}
                  onMouseLeave={() => onHoverTargetId?.(null)}
                  className={`flex items-baseline justify-between gap-2 text-[11.5px] rounded px-1 -mx-1 transition-colors ${
                    hoveredTargetId === edu.id ? 'bg-[#E8F3F0]/80 ring-1 ring-[#005C55]/30' : ''
                  }`}
                >
                  <span className="font-semibold text-[#181C1C]">{edu.headerLeft}</span>
                  {edu.dates && (
                    <span className="font-mono text-[10px] text-[#3E4947] shrink-0">{edu.dates}</span>
                  )}
                </div>
              ))}
            </section>
          );
        }

        if (sec.kind === 'certifications' || sec.kind === 'achievements') {
          return (
            <section key={sec.id} className="flex flex-col gap-1.5">
              <h3 className="text-[10.5px] font-bold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5">
                {sec.title}
              </h3>
              <ul className="list-disc pl-4 flex flex-col gap-1 text-[11.5px] text-[#181C1C]">
                {sec.items.map((item) => (
                  <li key={item.id}>{stripMarkdownBold(item.text)}</li>
                ))}
              </ul>
            </section>
          );
        }

        return null;
      })}
    </div>
  );
}

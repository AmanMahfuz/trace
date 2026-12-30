'use client';

import type { ReactNode } from 'react';
import {
  buildResumeView,
  splitTextByKeywords,
  stripMarkdownBold,
  type ResumeDocument,
  type WordDiffSegment,
} from '@/lib/schemas';

function renderInlineWordDiff(segments: WordDiffSegment[]): ReactNode {
  return segments.map((seg, idx) => {
    const prev = idx > 0 ? segments[idx - 1] : null;
    const isPunct = /^[.,;:!?)\]]/.test(seg.text);
    const needsSpace = Boolean(prev && !isPunct && !/[(\[]$/.test(prev.text));
    if (seg.kind === 'removed') {
      return (
        <span key={`wd-${idx}`}>
          {needsSpace ? ' ' : null}
          <span className="line-through text-[#9F1239] bg-[#FFE4E6] px-1 rounded-sm">
            {seg.text}
          </span>
        </span>
      );
    }
    if (seg.kind === 'added') {
      return (
        <span key={`wd-${idx}`}>
          {needsSpace ? ' ' : null}
          <span className="text-[#065F46] bg-[#DCFCE7] px-1 rounded-sm font-semibold">
            {seg.text}
          </span>
        </span>
      );
    }
    return (
      <span key={`wd-${idx}`}>
        {needsSpace ? ' ' : null}
        {seg.text}
      </span>
    );
  });
}

export function renderRichTailoredText(
  text: string,
  options?: {
    highlightTerm?: string | null;
    emphasisKeywords?: string[];
    emphasize?: boolean;
    variant?: 'sheet' | 'diff';
  }
): ReactNode {
  const clean = stripMarkdownBold(text);
  const highlightTerm = options?.highlightTerm?.trim() || null;
  const emphasisKeywords = options?.emphasisKeywords ?? [];
  const emphasize = options?.emphasize ?? false;
  const variant = options?.variant ?? 'sheet';

  // Step 1: render-time keyword emphasis (when toggled on)
  const baseSegments = splitTextByKeywords(clean, emphasisKeywords, emphasize);

  // Step 2: active hover spotlighting (using exact same boundary-safe matcher)
  return baseSegments.map((seg, idx) => {
    const hoverSegments = highlightTerm
      ? splitTextByKeywords(seg.text, [highlightTerm], true)
      : [{ text: seg.text, highlighted: false }];

    return (
      <span
        key={`seg-${idx}`}
        className={
          seg.highlighted
            ? variant === 'diff'
              ? 'font-semibold text-[#003733] bg-[#CCFBF1]/80 px-0.5 rounded'
              : 'font-semibold text-[#181C1C]'
            : undefined
        }
      >
        {hoverSegments.map((hs, hIdx) =>
          hs.highlighted ? (
            <mark
              key={`hs-${idx}-${hIdx}`}
              className="trace-keyword-spotlight font-semibold text-[#003733]"
            >
              {hs.text}
            </mark>
          ) : (
            hs.text
          )
        )}
      </span>
    );
  });
}

function getLineHighlightClass(params: {
  id: string;
  hoveredTargetId: string | null;
  previewTargetId: string | null;
  pendingTargetIds: Set<string>;
  changedTargetIds: Set<string>;
  isFlashing: boolean;
}): string {
  const { id, hoveredTargetId, previewTargetId, pendingTargetIds, changedTargetIds, isFlashing } = params;
  if (isFlashing) return 'resume-line is-applied rounded-r px-2 py-1 -mx-2';
  if (previewTargetId === id || hoveredTargetId === id) {
    return 'resume-line is-linked rounded-r px-2 py-1 -mx-2';
  }
  if (changedTargetIds.has(id)) {
    return 'resume-line bg-[#EEF2FF] border-l-[3px] border-[#4F46E5] rounded-r px-2 py-0.5 -mx-2 text-[#1E1B4B]';
  }
  if (pendingTargetIds.has(id)) {
    return 'resume-line is-pending rounded-r px-2 py-1 -mx-2';
  }
  return 'resume-line rounded-r px-1.5 py-0.5 -mx-1.5';
}

export interface PreviewDoubleClickTarget {
  targetId: string;
  sectionPath: string;
  text: string;
  sectionType: 'summary' | 'experience' | 'project';
}

export function InteractiveA4Preview({
  resume,
  highlightTerm,
  hoveredTargetId,
  previewTargetId = null,
  pendingTargetIds,
  changedTargetIds,
  flashingTargetIds = {},
  wordDiffsByTargetId = {},
  emphasisKeywords = [],
  emphasizeKeywords = false,
  onHoverTargetId,
  onDoubleClickTarget,
}: {
  resume: ResumeDocument;
  highlightTerm: string | null;
  hoveredTargetId: string | null;
  previewTargetId?: string | null;
  pendingTargetIds?: Set<string>;
  changedTargetIds?: Set<string>;
  flashingTargetIds?: Record<string, boolean>;
  wordDiffsByTargetId?: Record<string, WordDiffSegment[]>;
  emphasisKeywords?: string[];
  emphasizeKeywords?: boolean;
  onHoverTargetId?: (targetId: string | null) => void;
  onDoubleClickTarget?: (target: PreviewDoubleClickTarget) => void;
}) {
  const view = buildResumeView(resume);
  const pendingSet = pendingTargetIds ?? new Set<string>();
  const changedSet = changedTargetIds ?? new Set<string>();

  return (
    <div className="w-full min-w-0 shrink-0 overflow-x-hidden bg-white border border-[#BDC9C6] shadow-paper rounded-md px-7 py-8 sm:px-9 sm:py-10 text-[#181C1C] text-[12px] leading-[1.45] flex flex-col gap-4">
      {/* Header */}
      <div className="border-b border-[#BDC9C6] pb-3 text-center">
        <h2
          data-target-id="basics.name"
          onMouseEnter={() => onHoverTargetId?.('basics.name')}
          onMouseLeave={() => onHoverTargetId?.(null)}
          className={`font-display text-[22px] font-semibold tracking-tight text-[#181C1C] rounded px-2 inline-block transition-colors ${
            hoveredTargetId === 'basics.name' ? 'resume-line is-linked' : ''
          }`}
        >
          {view.header.name}
        </h2>
        {view.header.title && (
          <p
            data-target-id="basics.title"
            onMouseEnter={() => onHoverTargetId?.('basics.title')}
            onMouseLeave={() => onHoverTargetId?.(null)}
            onDoubleClick={() =>
              onDoubleClickTarget?.({
                targetId: 'basics.title',
                sectionPath: 'basics.title',
                text: view.header.title || '',
                sectionType: 'summary',
              })
            }
            title={onDoubleClickTarget ? 'Double-click to rewrite or align job title' : undefined}
            className={`text-[12px] font-medium text-[#3E4947] mt-0.5 cursor-pointer hover:text-[#005C55] transition-colors rounded px-2 ${
              hoveredTargetId === 'basics.title' ? 'resume-line is-linked' : ''
            }`}
          >
            {renderRichTailoredText(view.header.title, {
              highlightTerm,
              emphasisKeywords,
              emphasize: emphasizeKeywords,
            })}
          </p>
        )}
        {view.header.contactParts.length > 0 && (() => {
          const infoParts = view.header.contactParts.filter(
            (p) => !p.href || p.href.startsWith('mailto:')
          );
          const linkParts = view.header.contactParts.filter(
            (p) => Boolean(p.href && !p.href.startsWith('mailto:'))
          );
          return (
            <div
              data-target-id="basics.contact"
              onMouseEnter={() => onHoverTargetId?.('basics.contact')}
              onMouseLeave={() => onHoverTargetId?.(null)}
              className={`mt-1.5 flex flex-col items-center gap-0.5 text-[11px] text-[#3E4947] rounded px-2 py-0.5 transition-colors ${
                hoveredTargetId === 'basics.contact' ? 'resume-line is-linked' : ''
              }`}
            >
              {infoParts.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
                  {infoParts.map((p, idx) => (
                    <span key={`info-${p.text}-${idx}`} className="inline-flex items-center gap-2">
                      {idx > 0 && <span aria-hidden="true" className="text-[#6E7977]">·</span>}
                      {p.href?.startsWith('mailto:') ? (
                        <a href={p.href} className="text-[#005C55] hover:underline">
                          {p.text}
                        </a>
                      ) : (
                        <span>{p.text}</span>
                      )}
                    </span>
                  ))}
                </div>
              )}
              {linkParts.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
                  {linkParts.map((p, idx) => (
                    <span key={`link-${p.text}-${idx}`} className="inline-flex items-center gap-2">
                      {idx > 0 && <span aria-hidden="true" className="text-[#6E7977]">·</span>}
                      <a
                        href={p.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#005C55] hover:underline"
                      >
                        {p.text}
                      </a>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Ordered Sections */}
      {view.sections.map((sec) => {
        if (sec.kind === 'summary') {
          const lineClass = getLineHighlightClass({
            id: 'summary',
            hoveredTargetId,
            previewTargetId,
            pendingTargetIds: pendingSet,
            changedTargetIds: changedSet,
            isFlashing: Boolean(flashingTargetIds['summary']),
          });
          return (
            <section
              key={sec.id}
              data-target-id="summary"
              onMouseEnter={() => onHoverTargetId?.('summary')}
              onMouseLeave={() => onHoverTargetId?.(null)}
              onDoubleClick={() =>
                onDoubleClickTarget?.({
                  targetId: 'summary',
                  sectionPath: 'summary',
                  text: sec.text,
                  sectionType: 'summary',
                })
              }
              title={onDoubleClickTarget ? 'Double-click to rewrite summary with AI' : undefined}
              className={`${lineClass} cursor-pointer`}
            >
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-1.5">
                {sec.title}
              </h3>
              <p className="text-[11.5px] text-[#181C1C] leading-relaxed">
                {wordDiffsByTargetId['summary']
                  ? renderInlineWordDiff(wordDiffsByTargetId['summary'])
                  : renderRichTailoredText(sec.text, {
                      highlightTerm,
                      emphasisKeywords,
                      emphasize: emphasizeKeywords,
                    })}
              </p>
            </section>
          );
        }

        if (sec.kind === 'skills') {
          return (
            <section
              key={sec.id}
              data-target-id="skills"
              onMouseEnter={() => onHoverTargetId?.('skills')}
              onMouseLeave={() => onHoverTargetId?.(null)}
              className={`rounded px-1.5 py-1 -mx-1.5 transition-colors ${
                hoveredTargetId === 'skills' ? 'resume-line is-linked' : ''
              }`}
            >
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-1.5">
                {sec.title}
              </h3>
              {sec.groups.length > 1 ? (
                <div className="flex flex-col gap-1">
                  {sec.groups.map((g) => (
                    <div key={g.key} className="text-[11px] flex flex-wrap items-baseline gap-1">
                      <span className="font-semibold text-[#181C1C] mr-1">{g.label}:</span>
                      {g.items.map((skill, idx) => {
                        const matched =
                          highlightTerm &&
                          splitTextByKeywords(skill.name, [highlightTerm], true).some(
                            (s) => s.highlighted
                          );
                        const idActive =
                          hoveredTargetId === skill.id ||
                          hoveredTargetId === `skill:${skill.name.trim().toLowerCase()}`;
                        return (
                          <span
                            key={skill.id}
                            className={`px-1 rounded transition-all duration-150 ${
                              matched || idActive
                                ? 'bg-[#CCFBF1] text-[#003733] ring-2 ring-[#005C55] font-semibold'
                                : 'text-[#181C1C]'
                            }`}
                          >
                            {skill.name}
                            {idx < g.items.length - 1 ? ',' : ''}
                          </span>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {sec.flatSkills.map((skill) => {
                    const matched =
                      highlightTerm &&
                      splitTextByKeywords(skill.name, [highlightTerm], true).some(
                        (s) => s.highlighted
                      );
                    const idActive =
                      hoveredTargetId === skill.id ||
                      hoveredTargetId === `skill:${skill.name.trim().toLowerCase()}`;
                    return (
                      <span
                        key={skill.id}
                        className={`text-[11px] px-1.5 py-0.5 rounded transition-all duration-150 ${
                          matched || idActive
                            ? 'bg-[#CCFBF1] text-[#003733] ring-2 ring-[#005C55] font-semibold'
                            : 'bg-[#F7FAF8] text-[#181C1C]'
                        }`}
                      >
                        {skill.name}
                      </span>
                    );
                  })}
                </div>
              )}
            </section>
          );
        }

        if (sec.kind === 'experience') {
          return (
            <section key={sec.id}>
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-2">
                {sec.title}
              </h3>
              <div className="flex flex-col gap-3">
                {sec.items.map((exp, expIdx) => (
                  <div key={exp.id} className="flex flex-col gap-1">
                    <div
                      data-target-id={exp.id}
                      onMouseEnter={() => onHoverTargetId?.(exp.id)}
                      onMouseLeave={() => onHoverTargetId?.(null)}
                      className={`flex items-baseline justify-between gap-2 rounded px-1 -mx-1 transition-colors ${
                        hoveredTargetId === exp.id ? 'resume-line is-linked' : ''
                      }`}
                    >
                      <div className="min-w-0 break-words font-semibold text-[12px] text-[#181C1C]">
                        {exp.headerLeft}
                      </div>
                      {exp.dates && (
                        <span className="font-mono text-[10.5px] text-[#3E4947] tabular-nums shrink-0">
                          {exp.dates}
                        </span>
                      )}
                    </div>
                    {exp.subtitleLine && (
                      <p className="text-[10.5px] text-[#3E4947]">{exp.subtitleLine}</p>
                    )}
                    {exp.bullets.length > 0 && (
                      <ul className="list-disc pl-4 flex flex-col gap-1">
                        {exp.bullets.map((b, bIdx) => {
                          const lineClass = getLineHighlightClass({
                            id: b.id,
                            hoveredTargetId,
                            previewTargetId,
                            pendingTargetIds: pendingSet,
                            changedTargetIds: changedSet,
                            isFlashing: Boolean(flashingTargetIds[b.id]),
                          });
                          return (
                            <li
                              key={b.id}
                              data-target-id={b.id}
                              onMouseEnter={() => onHoverTargetId?.(b.id)}
                              onMouseLeave={() => onHoverTargetId?.(null)}
                              onDoubleClick={() =>
                                onDoubleClickTarget?.({
                                  targetId: b.id,
                                  sectionPath: `experience[${expIdx}].bullets[${bIdx}]`,
                                  text: b.text,
                                  sectionType: 'experience',
                                })
                              }
                              title={onDoubleClickTarget ? 'Double-click to rewrite bullet with AI' : undefined}
                              className={`${lineClass} cursor-pointer`}
                            >
                              {wordDiffsByTargetId[b.id]
                                ? renderInlineWordDiff(wordDiffsByTargetId[b.id])
                                : renderRichTailoredText(b.text, {
                                    highlightTerm,
                                    emphasisKeywords,
                                    emphasize: emphasizeKeywords,
                                  })}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        }

        if (sec.kind === 'projects') {
          return (
            <section key={sec.id}>
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-2">
                {sec.title}
              </h3>
              <div className="flex flex-col gap-3">
                {sec.items.map((proj, projIdx) => (
                  <div key={proj.id} className="flex flex-col gap-1">
                    <div
                      data-target-id={proj.id}
                      onMouseEnter={() => onHoverTargetId?.(proj.id)}
                      onMouseLeave={() => onHoverTargetId?.(null)}
                      className={`flex items-baseline justify-between gap-2 rounded px-1 -mx-1 transition-colors ${
                        hoveredTargetId === proj.id ? 'resume-line is-linked' : ''
                      }`}
                    >
                      <div className="min-w-0 break-words font-semibold text-[12px] text-[#181C1C]">
                        {renderRichTailoredText(proj.headerLeft, {
                          highlightTerm,
                          emphasisKeywords,
                          emphasize: emphasizeKeywords,
                        })}
                      </div>
                      {proj.dates && (
                        <span className="font-mono text-[10.5px] text-[#3E4947] tabular-nums shrink-0">
                          {proj.dates}
                        </span>
                      )}
                    </div>
                    {proj.description && (
                      <p
                        data-target-id={`${proj.id}-desc`}
                        onMouseEnter={() => onHoverTargetId?.(`${proj.id}-desc`)}
                        onMouseLeave={() => onHoverTargetId?.(null)}
                        className={`text-[11px] text-[#3E4947] rounded px-1 -mx-1 transition-colors ${
                          hoveredTargetId === `${proj.id}-desc` ? 'resume-line is-linked' : ''
                        }`}
                      >
                        {renderRichTailoredText(proj.description, {
                          highlightTerm,
                          emphasisKeywords,
                          emphasize: emphasizeKeywords,
                        })}
                      </p>
                    )}
                    {proj.bullets.length > 0 && (
                      <ul className="list-disc pl-4 flex flex-col gap-1">
                        {proj.bullets.map((b, bIdx) => {
                          const lineClass = getLineHighlightClass({
                            id: b.id,
                            hoveredTargetId,
                            previewTargetId,
                            pendingTargetIds: pendingSet,
                            changedTargetIds: changedSet,
                            isFlashing: Boolean(flashingTargetIds[b.id]),
                          });
                          return (
                            <li
                              key={b.id}
                              data-target-id={b.id}
                              onMouseEnter={() => onHoverTargetId?.(b.id)}
                              onMouseLeave={() => onHoverTargetId?.(null)}
                              onDoubleClick={() =>
                                onDoubleClickTarget?.({
                                  targetId: b.id,
                                  sectionPath: `projects[${projIdx}].bullets[${bIdx}]`,
                                  text: b.text,
                                  sectionType: 'project',
                                })
                              }
                              title={onDoubleClickTarget ? 'Double-click to rewrite bullet with AI' : undefined}
                              className={`${lineClass} cursor-pointer`}
                            >
                              {wordDiffsByTargetId[b.id]
                                ? renderInlineWordDiff(wordDiffsByTargetId[b.id])
                                : renderRichTailoredText(b.text, {
                                    highlightTerm,
                                    emphasisKeywords,
                                    emphasize: emphasizeKeywords,
                                  })}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        }

        if (sec.kind === 'education') {
          return (
            <section key={sec.id}>
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-1.5">
                {sec.title}
              </h3>
              <div className="flex flex-col gap-1.5">
                {sec.items.map((edu) => (
                  <div key={edu.id} className="flex flex-col">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{edu.headerLeft}</span>
                      {edu.dates && (
                        <span className="font-mono text-[10.5px] text-[#3E4947] tabular-nums shrink-0">
                          {edu.dates}
                        </span>
                      )}
                    </div>
                    {edu.subtitleLine && (
                      <p className="text-[10.5px] text-[#3E4947]">{edu.subtitleLine}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        }

        if (sec.kind === 'certifications') {
          return (
            <section key={sec.id}>
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-1.5">
                {sec.title}
              </h3>
              <ul className="list-disc pl-4 flex flex-col gap-1">
                {sec.items.map((cert) => (
                  <li key={cert.id}>{cert.text}</li>
                ))}
              </ul>
            </section>
          );
        }

        if (sec.kind === 'achievements') {
          return (
            <section key={sec.id}>
              <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-1.5">
                {sec.title}
              </h3>
              <ul className="list-disc pl-4 flex flex-col gap-1">
                {sec.items.map((ach) => (
                  <li key={ach.id}>{ach.text}</li>
                ))}
              </ul>
            </section>
          );
        }

        return null;
      })}

      {/* Extra Sections */}
      {view.extras.map((ext) => (
        <section key={ext.id}>
          <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-[#181C1C] border-b border-[#BDC9C6] pb-0.5 mb-1.5">
            {ext.title}
          </h3>
          <ul className="list-disc pl-4 flex flex-col gap-1">
            {ext.lines.map((line, idx) => (
              <li key={`${ext.id}-${idx}`}>{line}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

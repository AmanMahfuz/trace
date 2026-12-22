import React from 'react';
import { pdf, renderToBuffer } from '@react-pdf/renderer';
import { normalizeResume, type ResumeDocument } from '@/lib/schemas';
import { TraceA4PdfDocument } from './TraceA4PdfDocument';

export interface FitPreset {
  name: 'comfortable' | 'standard' | 'compact' | 'dense';
  fontSize: number;
  lineHeight: number;
  margin: number;
  sectionGap: number;
  itemGap: number;
  bulletGap: number;
}

export const FIT_PRESETS: FitPreset[] = [
  {
    name: 'comfortable',
    fontSize: 10.5,
    lineHeight: 1.35,
    margin: 43.2, // 0.6in
    sectionGap: 9,
    itemGap: 4.5,
    bulletGap: 2,
  },
  {
    name: 'standard',
    fontSize: 10,
    lineHeight: 1.3,
    margin: 40,
    sectionGap: 8,
    itemGap: 4,
    bulletGap: 1.8,
  },
  {
    name: 'compact',
    fontSize: 9.5,
    lineHeight: 1.25,
    margin: 38,
    sectionGap: 7,
    itemGap: 3.5,
    bulletGap: 1.5,
  },
  {
    name: 'dense',
    fontSize: 9,
    lineHeight: 1.2,
    margin: 36, // 0.5in
    sectionGap: 6,
    itemGap: 3,
    bulletGap: 1.2,
  },
];

export interface FitResumeResult {
  preset: FitPreset;
  pageCount: number;
  overflow: boolean;
  overflowSection: string | null;
  fittedDocument: ResumeDocument;
  pdfBytes: Uint8Array;
}

export interface FitPdfRenderOptions {
  emphasizeKeywords?: boolean;
  highlightKeywords?: string[];
  seekingLine?: string;
}

async function renderPdfBytes(
  doc: ResumeDocument,
  preset: FitPreset,
  options?: FitPdfRenderOptions
): Promise<Uint8Array> {
  const element = React.createElement(TraceA4PdfDocument, {
    data: doc,
    preset,
    emphasizeKeywords: options?.emphasizeKeywords,
    highlightKeywords: options?.highlightKeywords,
    seekingLine: options?.seekingLine,
  });
  if (typeof window === 'undefined') {
    const buffer = await renderToBuffer(element as Parameters<typeof renderToBuffer>[0]);
    return new Uint8Array(buffer);
  }
  const blob = await pdf(element as Parameters<typeof pdf>[0]).toBlob();
  const ab = await blob.arrayBuffer();
  return new Uint8Array(ab);
}

export function countPdfPages(pdfBytes: Uint8Array): number {
  const latin1 = new TextDecoder('latin1').decode(pdfBytes);
  const pageMatches = latin1.match(/\/Type\s*\/Page(?![a-zA-Z])/g);
  return pageMatches ? pageMatches.length : 1;
}

function getOrderedActiveSections(doc: ResumeDocument): string[] {
  const hidden = new Set(doc.meta?.hiddenSections ?? []);
  const order = doc.meta?.sectionsOrder ?? [
    'summary',
    'education',
    'skills',
    'projects',
    'experience',
    'certifications',
    'achievements',
  ];

  const active: string[] = [];
  for (const key of order) {
    if (hidden.has(key) || key === 'basics') continue;
    if (key === 'summary' && doc.summary) active.push('summary');
    else if (key === 'skills' && doc.skills.length > 0) active.push('skills');
    else if (key === 'experience' && doc.experience.length > 0) active.push('experience');
    else if (key === 'projects' && doc.projects.length > 0) active.push('projects');
    else if (key === 'education' && doc.education.length > 0) active.push('education');
    else if (
      key === 'certifications' &&
      (doc.certificationItems.length > 0 || doc.certifications.length > 0)
    ) {
      active.push('certifications');
    } else if (
      key === 'achievements' &&
      (doc.achievementItems.length > 0 || doc.achievements.length > 0)
    ) {
      active.push('achievements');
    }
  }

  if (doc.extraSections.languages.length > 0 && !hidden.has('languages')) {
    active.push('languages');
  }
  if (doc.extraSections.volunteering.length > 0 && !hidden.has('volunteering')) {
    active.push('volunteering');
  }
  if (doc.extraSections.publications.length > 0 && !hidden.has('publications')) {
    active.push('publications');
  }
  if (doc.extraSections.positions.length > 0 && !hidden.has('positions')) {
    active.push('positions');
  }
  if (doc.extraSections.custom.some((c) => c.heading || c.bullets.length > 0)) {
    active.push('custom');
  }

  return active;
}

async function detectOverflowSection(
  doc: ResumeDocument,
  preset: FitPreset,
  targetPages: number
): Promise<string | null> {
  const active = getOrderedActiveSections(doc);
  if (active.length === 0) return null;

  const baseHidden = new Set(doc.meta?.hiddenSections ?? []);

  // Binary search for the first section in display order that pushes pageCount > targetPages
  let low = 0;
  let high = active.length - 1;
  let overflowIdx = active.length - 1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const hiddenForTest = new Set(baseHidden);
    for (let i = mid + 1; i < active.length; i++) {
      hiddenForTest.add(active[i]);
    }
    const partialDoc: ResumeDocument = {
      ...doc,
      extraSections: hiddenForTest.has('custom')
        ? { ...doc.extraSections, custom: [] }
        : doc.extraSections,
      meta: {
        ...doc.meta,
        hiddenSections: Array.from(hiddenForTest),
      },
    };
    const bytes = await renderPdfBytes(partialDoc, preset);
    const pages = countPdfPages(bytes);
    if (pages > targetPages) {
      overflowIdx = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  return active[overflowIdx] ?? null;
}

export async function fitResumeToPages(
  resume: ResumeDocument,
  targetPages = 1,
  options?: FitPdfRenderOptions
): Promise<FitResumeResult> {
  const normalized = normalizeResume(resume);

  let chosenPreset = FIT_PRESETS[FIT_PRESETS.length - 1];
  let chosenBytes: Uint8Array = new Uint8Array();
  let chosenPageCount = 1;

  for (const preset of FIT_PRESETS) {
    const bytes = await renderPdfBytes(normalized, preset, options);
    const pageCount = countPdfPages(bytes);
    chosenPreset = preset;
    chosenBytes = bytes;
    chosenPageCount = pageCount;
    if (pageCount <= targetPages) {
      break;
    }
  }

  const overflow = chosenPageCount > targetPages;
  const overflowSection = overflow
    ? await detectOverflowSection(normalized, chosenPreset, targetPages)
    : null;

  const fittedDocument: ResumeDocument = {
    ...normalized,
    meta: {
      ...normalized.meta,
      layout: {
        fontSize: chosenPreset.fontSize,
        lineHeight: chosenPreset.lineHeight,
        margin: chosenPreset.margin,
      },
    },
  };

  return {
    preset: chosenPreset,
    pageCount: chosenPageCount,
    overflow,
    overflowSection,
    fittedDocument,
    pdfBytes: chosenBytes,
  };
}

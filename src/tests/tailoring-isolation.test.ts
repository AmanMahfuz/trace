import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToBuffer } from '@react-pdf/renderer';
import { extractText } from 'unpdf';
import { normalizeResume, type ResumeDocument } from '@/lib/schemas';
import {
  buildFinalResumeData,
  resolveVerifiedBulletSectionPath,
} from '@/lib/tailoring/buildFinalResumeData';
import { TraceA4PdfDocument } from '@/components/resume/TraceA4PdfDocument';
import { getSafeApplyAllIds, type DiffRow } from '../../apps/web/src/components/PrepReviewClient';

const baseV1: ResumeDocument = normalizeResume({
  basics: {
    name: 'Aman Mahfuz',
    email: 'aman@example.com',
    phone: '+91-9876543210',
    location: 'Bengaluru',
    links: ['https://github.com/aman-trace'],
  },
  summary: 'Original v1 backend summary.',
  skills: ['TypeScript', 'PostgreSQL'],
  experience: [
    {
      role: 'Software Intern',
      company: 'Acme Cloud',
      dates: 'May 2024 – Aug 2024',
      bullets: ['Built billing APIs in TypeScript'],
    },
  ],
  projects: [
    {
      name: 'Trace Engine',
      tech: ['Next.js', 'PostgreSQL'],
      dates: 'Jan 2025 – Mar 2025',
      bullets: ['Implemented deterministic JD keyword matching'],
    },
  ],
  education: [
    {
      institution: 'NIT Trichy',
      degree: 'MCA',
      branch: 'Computer Applications',
      dates: '2025 – 2027',
      score: '8.75 CGPA',
    },
  ],
  certifications: ['AWS Cloud Practitioner'],
  achievements: ['SIH 2024 Finalist'],
});

describe('Tailoring Isolation, Apply All & Verified Skill PDF Export', () => {
  it('Apply all selects only rewording/reordering diffs and updates expected bullets', () => {
    const diffs: DiffRow[] = [
      {
        id: 'd-reword',
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built billing APIs in TypeScript',
        suggested_text: 'Architected TypeScript billing APIs with strict schema validation',
        rationale: 'Stronger action verb',
        diff_type: 'rewording',
        status: 'pending',
      },
      {
        id: 'd-reorder',
        section_path: 'projects[0].bullets[0]',
        original_text: 'Implemented deterministic JD keyword matching',
        suggested_text: 'Implemented deterministic JD keyword matching across PostgreSQL schemas',
        rationale: 'Reordering and framing improvement',
        diff_type: 'reordering',
        status: 'pending',
      },
      {
        id: 'd-missing',
        section_path: 'projects[0].bullets[1]',
        original_text: '(New verified bullet)',
        suggested_text: 'Containerized Trace Engine worker using Docker Compose — cut setup time by 60%',
        rationale: 'Candidate-verified evidence for Docker',
        diff_type: 'missing_skill',
        status: 'pending',
      },
    ];

    const safeIds = getSafeApplyAllIds(diffs);
    expect(safeIds).toEqual(['d-reword', 'd-reorder']);
    expect(safeIds).not.toContain('d-missing');

    const accepted = diffs
      .filter((d) => safeIds.includes(d.id))
      .map((d) => ({
        section_path: d.section_path,
        original_text: d.original_text,
        proposed_text: d.suggested_text,
      }));

    const finalDoc = normalizeResume(buildFinalResumeData(baseV1, accepted));
    expect(finalDoc.experience[0].bullets[0]).toBe(
      'Architected TypeScript billing APIs with strict schema validation'
    );
    expect(finalDoc.projects[0].bullets).toEqual([
      'Implemented deterministic JD keyword matching across PostgreSQL schemas',
    ]);
  });

  it('appends a verified missing-skill bullet under the named project and renders it in PDF text', async () => {
    const sectionPath = resolveVerifiedBulletSectionPath(baseV1, 'Trace Engine');
    expect(sectionPath).toBe('projects[0].bullets[1]');

    const verifiedBullet =
      'Containerized Trace Engine worker using Docker Compose — cut setup time by 60%';

    const finalDoc = normalizeResume(
      buildFinalResumeData(baseV1, [
        {
          section_path: sectionPath,
          original_text: '(New verified bullet)',
          proposed_text: verifiedBullet,
          isUserEdited: true,
        },
      ])
    );

    expect(finalDoc.projects[0].bullets).toHaveLength(2);
    expect(finalDoc.projects[0].bullets[1]).toBe(verifiedBullet);

    const pdfBuffer = await renderToBuffer(
      React.createElement(TraceA4PdfDocument, { data: finalDoc }) as Parameters<
        typeof renderToBuffer
      >[0]
    );
    const extracted = await extractText(new Uint8Array(pdfBuffer));
    const pdfText = Array.isArray(extracted.text)
      ? extracted.text.join('\n')
      : String(extracted.text);

    expect(pdfText).toContain('Containerized Trace Engine worker using Docker Compose');
    expect(pdfText).toContain('cut setup time by 60%');
  });

  it('editing the base resume later leaves an old application PDF unchanged when rendered from its snapshot', async () => {
    // Old application locked snapshot taken at ingest time
    const lockedSnapshot = structuredClone(baseV1);

    // Base resume is later mutated to v2
    const mutatedBaseV2 = structuredClone(baseV1);
    mutatedBaseV2.summary = 'Completely rewritten v2 base summary.';
    mutatedBaseV2.experience[0].company = 'NewCorp V2';
    mutatedBaseV2.experience[0].bullets[0] = 'Rewrote entire v2 platform in Rust';

    // Old application exports from lockedSnapshot (not mutatedBaseV2)
    const oldAppDoc = normalizeResume(
      buildFinalResumeData(lockedSnapshot, [
        {
          section_path: 'experience[0].bullets[0]',
          original_text: 'Built billing APIs in TypeScript',
          proposed_text: 'Engineered billing APIs in TypeScript for Acme Cloud',
        },
      ])
    );

    const pdfBuffer = await renderToBuffer(
      React.createElement(TraceA4PdfDocument, { data: oldAppDoc }) as Parameters<
        typeof renderToBuffer
      >[0]
    );
    const extracted = await extractText(new Uint8Array(pdfBuffer));
    const pdfText = Array.isArray(extracted.text)
      ? extracted.text.join('\n')
      : String(extracted.text);

    expect(pdfText).toContain('Original v1 backend summary.');
    expect(pdfText).toContain('Acme Cloud');
    expect(pdfText).toContain('Engineered billing APIs in TypeScript for Acme Cloud');
    expect(pdfText).not.toContain('Completely rewritten v2 base summary.');
    expect(pdfText).not.toContain('NewCorp V2');
    expect(pdfText).not.toContain('Rewrote entire v2 platform in Rust');
  });
});

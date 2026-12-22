import React from 'react';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect } from 'vitest';
import { renderToBuffer } from '@react-pdf/renderer';
import { extractText } from 'unpdf';
import { buildFinalResumeData } from '@/lib/tailoring/buildFinalResumeData';
import { TraceA4PdfDocument } from '@/components/resume/TraceA4PdfDocument';
import { normalizeResume } from '@/lib/schemas';

describe('Phase 2: One Renderer & buildFinalResumeData', () => {
  it('applies accepted diffs in order without duplicating or dropping bullets', () => {
    const profile = {
      full_name: 'Aarav Sharma',
      summary: 'Original summary',
      experience: [
        {
          company: 'Acme Corp',
          title: 'Backend Intern',
          bullets: ['First bullet', 'Second bullet'],
        },
      ],
    };

    const finalData = buildFinalResumeData(profile, [
      { section_path: 'summary', proposed_text: 'Updated summary' },
      { section_path: 'experience[0].bullets[1]', proposed_text: 'Updated second bullet' },
    ]);

    expect(finalData.summary).toBe('Updated summary');
    const exp = finalData.experience as Array<{ bullets: string[] }>;
    expect(exp[0].bullets).toEqual(['First bullet', 'Updated second bullet']);
    // Original object is not mutated
    expect(profile.summary).toBe('Original summary');
  });

  it('drops ungrounded saved AI diffs in buildFinalResumeData while keeping user-written edits', () => {
    const profile = {
      summary: 'Original summary',
      experience: [
        {
          company: 'Acme Corp',
          title: 'Backend Intern',
          bullets: ['Built REST APIs in Node.js.'],
        },
      ],
    };

    const finalData = buildFinalResumeData(profile, [
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built REST APIs in Node.js.',
        proposed_text: 'Built Kubernetes microservices, cutting latency by 40%.',
        canonical_evidence: 'Built REST APIs in Node.js.',
        isUserEdited: false,
      },
      {
        section_path: 'summary',
        proposed_text: 'User-edited summary with custom framing.',
        isUserEdited: true,
      },
    ]);

    const exp = finalData.experience as Array<{ bullets: string[] }>;
    expect(exp[0].bullets[0]).toBe('Built REST APIs in Node.js.');
    expect(finalData.summary).toBe('User-edited summary with custom framing.');
  });

  it('renders a 2-page resume with long links, ₹ symbol, and non-English characters to a valid PDF buffer', async () => {
    const longBullets = Array.from({ length: 45 }, (_, i) =>
      `Engineered distributed service #${i + 1} handling ₹18,00,000+ daily volume with Node.js and PostgreSQL`
    );

    const data = buildFinalResumeData(
      {
        full_name: 'Aarav Sharmā (आरव)',
        email: 'aarav@example.com',
        linkedin_url:
          'https://www.linkedin.com/in/aarav-sharma-backend-distributed-systems-engineer-bengaluru-2026',
        github_url:
          'https://github.com/aarav-sharma/very-long-repository-name-for-distributed-systems-benchmark',
        summary: 'Backend engineer focused on ₹ payment rails and PostgreSQL reliability.',
        experience: [
          {
            company: 'FinPay India',
            role: 'Software Engineer',
            duration: 'Jan 2025 – Present',
            bullets: longBullets,
          },
        ],
        skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'Docker'],
      },
      []
    );

    const buffer = await renderToBuffer(
      React.createElement(TraceA4PdfDocument, { data: normalizeResume(data) }) as Parameters<typeof renderToBuffer>[0]
    );
    expect(buffer.byteLength).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const scratchDir = path.join(os.tmpdir(), 'trace-pdf-test');
    fs.mkdirSync(scratchDir, { recursive: true });
    fs.writeFileSync(path.join(scratchDir, 'sample-2page-resume.pdf'), buffer);

    const extracted = await extractText(new Uint8Array(buffer));
    const fullText = Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text);
    expect(extracted.totalPages).toBeGreaterThanOrEqual(2);

    // Every bullet appears once in order
    let lastIdx = -1;
    for (let i = 0; i < longBullets.length; i++) {
      const marker = `Engineered distributed service #${i + 1} handling`;
      const idx = fullText.indexOf(marker);
      expect(idx).toBeGreaterThan(lastIdx);
      expect(fullText.indexOf(marker, idx + 1)).toBe(-1);
      lastIdx = idx;
    }

    // Long URLs, ₹, Sharmā, and आरव survive
    expect(fullText).toContain('github.com/aarav-sharma');
    expect(fullText).toContain('linkedin.com/in/aarav-sharma');
    expect(fullText).toContain('₹');
    expect(fullText).toContain('Sharmā');
    expect(fullText).toContain('आरव');
  });
});

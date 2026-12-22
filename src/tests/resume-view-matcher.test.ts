import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { extractText } from 'unpdf';
import {
  buildPlainAtsText,
  buildResumeView,
  containsRequirementToken,
  matchRequirement,
  normalizeResume,
} from '@/lib/schemas';
import { TraceA4PdfDocument } from '@/components/resume/TraceA4PdfDocument';

describe('Requirement Matcher & Shared Resume View', () => {
  it('enforces exact word-boundary matching for Java/JavaScript, React/React Native, Node.js/NodeJS, C++, and .NET', () => {
    // Java vs JavaScript
    expect(containsRequirementToken('Built apps with JavaScript and TypeScript', 'Java')).toBe(false);
    expect(containsRequirementToken('Built backend services in Java and Spring Boot', 'Java')).toBe(true);

    // React vs React Native
    expect(containsRequirementToken('Developed mobile apps in React Native', 'React')).toBe(false);
    expect(containsRequirementToken('Built web UIs with React and Next.js', 'React Native')).toBe(false);
    expect(containsRequirementToken('Built web UIs with React and Next.js', 'React')).toBe(true);
    expect(containsRequirementToken('Developed mobile apps in React Native', 'React Native')).toBe(true);

    // Node.js <-> NodeJS alias
    expect(containsRequirementToken('Designed REST APIs using NodeJS and Express', 'Node.js')).toBe(true);
    expect(containsRequirementToken('Designed REST APIs using Node.js and Express', 'NodeJS')).toBe(true);

    // C++ and .NET
    expect(containsRequirementToken('Implemented physics engine in C++, Python', 'C++')).toBe(true);
    expect(containsRequirementToken('Migrated enterprise services to .NET Core', '.NET')).toBe(true);
    expect(containsRequirementToken('Maintained internal network tooling', '.NET')).toBe(false);
  });

  it('grades requirements as Proven (bullet), Mentioned (summary/project_tech), Listed only (skills_list), or Missing', () => {
    const resume = normalizeResume({
      basics: { name: 'Aman Mahfuz', email: 'aman@example.com' },
      summary: 'Full-stack engineer experienced with **Next.js** and NodeJS.',
      skills: ['TypeScript', 'Docker', 'PostgreSQL'],
      experience: [
        {
          id: 'exp-aura',
          role: 'Full-Stack Developer',
          company: 'Aura Web Labs',
          bullets: ['Built **PostgreSQL** schemas and REST APIs with TypeScript.'],
        },
      ],
      projects: [
        {
          id: 'proj-trace',
          name: 'Trace',
          tech: ['Playwright', 'React'],
          bullets: ['Engineered automated **TypeScript** workflows.'],
        },
      ],
    });

    // Stored markdown ** must be stripped
    expect(resume.summary).not.toContain('**');
    expect(resume.experience[0].bullets[0]).not.toContain('**');

    const proven = matchRequirement(resume, 'PostgreSQL');
    expect(proven.grade).toBe('Proven');
    expect(
      proven.hits.some((h) => h.type === 'bullet' && h.id === resume.experience[0].bulletIds?.[0])
    ).toBe(true);

    const mentionedSummary = matchRequirement(resume, 'Node.js');
    expect(mentionedSummary.grade).toBe('Mentioned');
    expect(mentionedSummary.hits.some((h) => h.type === 'summary' && h.id === 'summary')).toBe(true);

    const mentionedTech = matchRequirement(resume, 'Playwright');
    expect(mentionedTech.grade).toBe('Mentioned');
    expect(mentionedTech.hits.some((h) => h.type === 'project_tech' && h.id === 'proj-trace-tech')).toBe(true);

    const listedOnly = matchRequirement(resume, 'Docker');
    expect(listedOnly.grade).toBe('Listed only');
    expect(listedOnly.hits.every((h) => h.type === 'skills_list')).toBe(true);

    const missing = matchRequirement(resume, 'Kubernetes');
    expect(missing.grade).toBe('Missing');
    expect(missing.hits).toHaveLength(0);
  });

  it('builds one shared view where preview ATS text matches generated PDF text including certifications and achievements without empty ()', async () => {
    const sample = normalizeResume({
      basics: {
        name: 'Aman Mahfuz',
        title: 'Full-Stack Developer',
        email: 'aman@example.com',
        location: 'Kochi, India',
      },
      summary: 'Ships fast, accessible web apps in TypeScript and Next.js.',
      skills: ['TypeScript', 'Next.js', 'PostgreSQL'],
      experience: [
        {
          role: 'Developer',
          company: 'Aura Web Labs',
          dates: '',
          bullets: ['Built multi-tenant PostgreSQL architecture.'],
        },
      ],
      projects: [
        {
          name: 'Trace',
          tech: ['React', 'Vitest'],
          dates: '2026',
          bullets: ['Implemented diff-checked resume tailoring.'],
        },
      ],
      education: [
        {
          degree: 'MCA',
          institution: 'MES AIMAT',
          dates: 'Aug 2025 – Present',
        },
      ],
      certifications: ['AWS Cloud Practitioner — Amazon — 2025'],
      achievements: ['Smart India Hackathon Finalist — 2025'],
    });

    const view = buildResumeView(sample);
    const previewText = buildPlainAtsText(sample);

    // No empty "()" when experience dates are empty
    expect(previewText).not.toContain('()');
    expect(previewText).toContain('AWS Cloud Practitioner');
    expect(previewText).toContain('Smart India Hackathon Finalist');
    expect(view.sections.map((s) => s.kind)).toContain('certifications');
    expect(view.sections.map((s) => s.kind)).toContain('achievements');

    const pdfBytes = await renderToBuffer(
      React.createElement(TraceA4PdfDocument, {
        data: sample,
        emphasizeKeywords: true,
        highlightKeywords: ['TypeScript', 'PostgreSQL'],
      }) as unknown as React.ReactElement<Record<string, unknown>>
    );
    const extracted = await extractText(new Uint8Array(pdfBytes), { mergePages: true });
    const pdfText = (Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text ?? ''))
      .replace(/\s+/g, ' ')
      .trim();

    // Every core line from the shared view / preview text appears identically in the PDF text
    expect(pdfText).toContain('Aman Mahfuz');
    expect(pdfText).toContain('Full-Stack Developer');
    expect(pdfText).toContain('Ships fast, accessible web apps in TypeScript and Next.js.');
    expect(pdfText).toContain('Built multi-tenant PostgreSQL architecture.');
    expect(pdfText).toContain('Implemented diff-checked resume tailoring.');
    expect(pdfText).toContain('AWS Cloud Practitioner');
    expect(pdfText).toContain('Smart India Hackathon Finalist');
    expect(pdfText).not.toContain('**');
    expect(pdfText).not.toContain('()');
  });
});

import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToBuffer } from '@react-pdf/renderer';
import { extractText } from 'unpdf';
import {
  lintBullet,
  normalizeResume,
  normalizeSkillEntry,
  parseSkillInputText,
} from '@/lib/schemas';
import { TraceA4PdfDocument } from '@/components/resume/TraceA4PdfDocument';

describe('Resume Builder Spec: Skills, Bullet Linter & PDF Export Controls', () => {
  it('parses skills without splitting inside brackets and fixes common spellings', () => {
    const tokens = parseSkillInputText('reactjs, AWS (S3, EC2); Node.js\npostgres');
    expect(tokens).toEqual(['reactjs', 'AWS (S3, EC2)', 'Node.js', 'postgres']);

    expect(normalizeSkillEntry('reactjs')).toEqual({
      skill: 'React',
      correctedFrom: 'reactjs',
      category: 'frameworks',
    });
    expect(normalizeSkillEntry('AWS (S3, EC2)')).toEqual({
      skill: 'AWS (S3, EC2)',
      correctedFrom: undefined,
      category: 'databases',
    });
  });

  it('flags weak openings, long bullets, and missing results in lintBullet', () => {
    const weak = lintBullet('Responsible for managing user login endpoints');
    expect(weak.weakOpening).toBe(true);
    expect(weak.missingResult).toBe(true);

    const strong = lintBullet('Cut API p95 latency by 42% using PostgreSQL partial indexes');
    expect(strong.weakOpening).toBe(false);
    expect(strong.missingResult).toBe(false);
  });

  it('respects hiddenSections, renamed headings, hideScore, and extraSections in PDF', async () => {
    const doc = normalizeResume({
      basics: {
        name: 'Ananya Deshmukh',
        title: 'Frontend Engineer',
        email: 'ananya@example.com',
        phone: '+91 98765 43210',
        location: 'Bengaluru, India',
        linkedin: 'linkedin.com/in/ananya',
        github: 'github.com/ananya',
      },
      summary: 'Frontend engineer building fast, accessible React applications.',
      skills: ['TypeScript', 'React', 'PostgreSQL'],
      projects: [
        {
          name: 'Trace UI',
          tech: ['React', 'TypeScript'],
          dates: '2025',
          liveUrl: 'trace.dev',
          bullets: ['Reduced bundle size by 30%'],
        },
      ],
      education: [
        {
          institution: 'NIT Trichy',
          degree: 'MCA',
          dates: '2025 – 2027',
          scoreType: 'CGPA',
          score: '8.90',
          hideScore: true,
        },
      ],
      certificationItems: [
        { name: 'AWS Cloud Practitioner', issuer: 'AWS', date: '2024', credential: 'ID-123' },
      ],
      achievementItems: [
        { title: 'SIH Winner', date: '2024', detail: '1st place out of 500 teams' },
      ],
      extraSections: {
        languages: ['English', 'Hindi'],
        volunteering: [],
        publications: [],
        positions: [],
        custom: [{ id: 'c1', heading: 'Open Source', bullets: ['Contributed to Vitest'] }],
      },
      meta: {
        sectionsOrder: ['basics', 'summary', 'projects', 'skills', 'education', 'certifications', 'achievements'],
        hiddenSections: ['certifications'],
        sectionTitles: { projects: 'Selected Builds' },
        layout: { fontSize: 10.5, lineHeight: 1.35, margin: 40 },
      },
    });

    const buffer = await renderToBuffer(
      React.createElement(TraceA4PdfDocument, { data: doc }) as Parameters<typeof renderToBuffer>[0]
    );
    const extracted = await extractText(new Uint8Array(buffer));
    const text = Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text);

    expect(text).toContain('Ananya Deshmukh');
    expect(text).toContain('Frontend Engineer');
    expect(text).toContain('linkedin.com/in/ananya');
    expect(text).toContain('SELECTED BUILDS');
    expect(text).not.toContain('8.90'); // hideScore = true
    expect(text).not.toContain('AWS Cloud Practitioner'); // hiddenSections includes certifications
    expect(text).toContain('SIH Winner');
    expect(text).toContain('OPEN SOURCE');
    expect(text).toContain('Contributed to Vitest');
  });
});

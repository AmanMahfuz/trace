import { describe, it, expect } from 'vitest';
import { buildAtsDiagnosticCards, runAtsResumeLint } from '@/lib/ats/resumeLint';

describe('runAtsResumeLint', () => {
  it('flags missing GitHub, passive phrases, missing dates, buzzwords, and skill parity', () => {
    const issues = runAtsResumeLint({
      github: '',
      summary: 'Hardworking team player seeking a challenging role.',
      skills: ['TypeScript', 'Next.js'],
      experiences: [
        {
          company: 'Acme',
          role: 'Intern',
          startDate: 'May',
          endDate: '',
          bullets: ['Worked on backend APIs'],
        },
      ],
      projects: [
        {
          title: 'Trace',
          tech: 'Next.js, PostgreSQL',
          description: 'Responsible for database schema',
          result: 'Reduced query time by 40%',
        },
      ],
    });

    const ids = issues.map((i) => i.id);
    expect(ids).toContain('missing-github');
    expect(ids).toContain('generic-summary');
    expect(ids).toContain('exp-date-0');
    expect(ids).toContain('exp-passive-0-0');
    expect(ids).toContain('proj-passive-0');
    expect(ids).toContain('skills-parity');
  });

  it('passes cleanly when all ATS rules are satisfied', () => {
    const issues = runAtsResumeLint({
      github: 'https://github.com/amanmahfuz',
      summary: 'Final-year MCA student specializing in Next.js, TypeScript, and PostgreSQL.',
      skills: ['Next.js', 'TypeScript', 'PostgreSQL'],
      experiences: [
        {
          company: 'Acme',
          role: 'Backend Intern',
          startDate: '05/2025',
          endDate: '08/2025',
          bullets: ['Implemented row-level security policies in PostgreSQL'],
        },
      ],
      projects: [
        {
          title: 'Trace',
          tech: 'Next.js, PostgreSQL',
          description: 'Built deterministic ATS scoring pipeline',
          result: '100% parseability across legacy portals',
        },
      ],
    });

    expect(issues).toEqual([]);
  });
});

describe('buildAtsDiagnosticCards', () => {
  it('flags long sentences, low metric density, and missing sections', () => {
    const cards = buildAtsDiagnosticCards(
      'Full-Stack & AI Developer engineering responsive web applications commercial operational tools and local LLM pipelines using Next.js TypeScript Python PostgreSQL and Supabase across multiple projects.',
      ['Built a web app with Next.js and PostgreSQL'],
      {
        hasContact: true,
        hasSkills: true,
        hasExperienceOrProjects: true,
        hasEducation: false,
      }
    );

    expect(cards.find((c) => c.id === 'sentence-length')?.status).toBe('critical');
    expect(cards.find((c) => c.id === 'quantified-metrics')?.status).toBe('critical');
    expect(cards.find((c) => c.id === 'essential-sections')?.status).toBe('critical');
  });
});

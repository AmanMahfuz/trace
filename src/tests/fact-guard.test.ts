import { describe, it, expect } from 'vitest';
import { validateTailoringDiff, validateRefinedOption } from '@/lib/tailoring/factGuard';

const CANONICAL_PROFILE = {
  experience: [
    {
      company: 'Acme Corp',
      title: 'Backend Intern',
      bullets: ['Built REST APIs in Node.js and PostgreSQL for order tracking.'],
    },
    {
      company: 'Beta Labs',
      title: 'Software Intern',
      bullets: ['Automated CI pipelines using GitHub Actions and Docker.'],
    },
  ],
  projects: [
    {
      name: 'Trace',
      bullets: ['Implemented TypeScript matching engine with 95% test coverage.'],
    },
  ],
};

describe('Phase 1: Deterministic Fact Guard', () => {
  it('rejects empty canonical_evidence', () => {
    const res = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
        proposed_text: 'Built REST APIs in Node.js and PostgreSQL.',
        canonical_evidence: '   ',
      },
      CANONICAL_PROFILE
    );
    expect(res.valid).toBe(false);
    expect(res.reasons).toContain('empty_evidence');
  });

  it('rejects real evidence paired with an invented number', () => {
    const res = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
        proposed_text: 'Built REST APIs in Node.js and PostgreSQL, reducing latency by 40%.',
        canonical_evidence: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
      },
      CANONICAL_PROFILE
    );
    expect(res.valid).toBe(false);
    expect(res.reasons).toContain('invented_number');
  });

  it('rejects an invented skill, tool, employer, or title', () => {
    const res = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
        proposed_text: 'Architected Kubernetes microservices at Google as Staff Engineer.',
        canonical_evidence: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
      },
      CANONICAL_PROFILE
    );
    expect(res.valid).toBe(false);
    expect(res.reasons).toContain('invented_entity_or_tool');
  });

  it('rejects evidence copied from a different job entry', () => {
    const res = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
        proposed_text: 'Automated CI pipelines using GitHub Actions and Docker.',
        canonical_evidence: 'Automated CI pipelines using GitHub Actions and Docker.',
      },
      CANONICAL_PROFILE
    );
    expect(res.valid).toBe(false);
    expect(res.reasons).toContain('cross_entry_evidence');
  });

  it('accepts truthful diff grounded in the same entry', () => {
    const res = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
        proposed_text: 'Engineered Node.js and PostgreSQL REST APIs for order tracking.',
        canonical_evidence: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
      },
      CANONICAL_PROFILE
    );
    expect(res.valid).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('rejects refined bullet option with invented numbers or tools', () => {
    const res = validateRefinedOption(
      {
        rewritten_text: 'Engineered Node.js APIs with Redis caching, cutting latency by 35%.',
      },
      'Built Node.js APIs for order tracking.',
      ['PostgreSQL']
    );
    expect(res.valid).toBe(false);
  });

  it('rejects invented lowercase "docker" case-insensitively', () => {
    const res = validateTailoringDiff(
      {
        section_path: 'experience[0].bullets[0]',
        original_text: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
        proposed_text: 'Built REST APIs in Node.js, PostgreSQL, and docker.',
        canonical_evidence: 'Built REST APIs in Node.js and PostgreSQL for order tracking.',
      },
      CANONICAL_PROFILE
    );
    expect(res.valid).toBe(false);
    expect(res.reasons).toContain('invented_entity_or_tool');
  });
});

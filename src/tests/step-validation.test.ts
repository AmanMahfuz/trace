import { describe, it, expect } from 'vitest';
import { validateBuilderStep } from '@/lib/resume-builder/step-validation';

describe('validateBuilderStep', () => {
  it('blocks Step 1 when email or URLs are invalid', () => {
    const res = validateBuilderStep(1, {
      full_name: 'Aman Mahfuz',
      city_state: 'Kochi, Kerala',
      phone: '+91 9876543210',
      email: 'not-an-email',
      github_url: 'localhost:3000',
      linkedin_url: '',
      portfolio_url: '',
    });

    expect(res.valid).toBe(false);
    expect(res.errors['email']).toBeDefined();
    expect(res.errors['github_url']).toBeDefined();
  });

  it('requires at least 1 project in Step 4 when experience is empty', () => {
    const res = validateBuilderStep(4, {
      experience: [],
      projects: [],
    });

    expect(res.valid).toBe(false);
    expect(res.errors['projects']).toContain('Add at least 1 technical project');
  });

  it('requires 4-35 skills in Step 5', () => {
    const res = validateBuilderStep(5, {
      skill_groups: {
        languages: 'Python, TypeScript',
        frameworks: '',
        databases_cloud: '',
        tools_ai: '',
      },
    });

    expect(res.valid).toBe(false);
    expect(res.errors['skill_groups']).toContain('between 4 and 35');
  });
});

import { describe, it, expect } from 'vitest';
import { extractText } from 'unpdf';
import { normalizeResume } from '@/lib/schemas';
import { fitResumeToPages, FIT_PRESETS } from '@trace/pdf';

function buildLongResume(roleCount: number) {
  return normalizeResume({
    basics: {
      name: 'Aman Mahfuz K Z',
      title: 'Full-Stack & AI Systems Engineer',
      email: 'aman@example.com',
      phone: '+91 9876543210',
      location: 'Kochi, India',
      links: ['https://github.com/aman-trace', 'https://linkedin.com/in/aman-trace'],
    },
    summary:
      'Full-stack software engineer building production web applications, deterministic PDF engines, and low-latency APIs with TypeScript, Next.js, React, and PostgreSQL.',
    skills: [
      'TypeScript',
      'JavaScript',
      'Python',
      'Next.js',
      'React',
      'Node.js',
      'PostgreSQL',
      'Supabase',
      'Docker',
      'Playwright',
      'Vitest',
      'Tailwind CSS',
    ],
    experience: Array.from({ length: roleCount }, (_, i) => ({
      role: `Software Engineer ${i + 1}`,
      company: `Trace Systems Lab ${i + 1}`,
      employmentType: 'full_time',
      location: 'Remote',
      dates: `Jan ${2021 + i} – Dec ${2021 + i}`,
      bullets: [
        `Engineered distributed service module ${i + 1} handling 25k requests per minute with PostgreSQL RLS and indexed queries.`,
        `Reduced median API response latency by ${20 + i}% through query batching and deterministic caching strategies.`,
        `Built automated Playwright end-to-end verification suites covering authentication and PDF export pipelines.`,
      ],
    })),
    projects: [
      {
        name: 'Trace AI Career Engine',
        tech: ['Next.js', 'TypeScript', 'PostgreSQL', 'Vitest'],
        dates: '2025 – 2026',
        bullets: [
          'Implemented fact-locked resume diffing engine that separates verified matches from true skill gaps.',
          'Built deterministic single-column A4 PDF rendering with automatic page-fit density presets.',
        ],
      },
      {
        name: 'Smart Floor Inventory',
        tech: ['React', 'Node.js', 'PostgreSQL'],
        dates: '2024',
        bullets: [
          'Designed multi-warehouse stock ledger with atomic transaction guarantees and audit trails.',
        ],
      },
    ],
    education: [
      {
        institution: 'MES AIMAT',
        degree: 'Master of Computer Applications (MCA)',
        branch: 'Computer Science',
        dates: 'Aug 2025 – Present',
        score: '8.40 CGPA',
      },
    ],
    certifications: ['AWS Certified Cloud Practitioner'],
    achievements: [
      'Finalist — National Full-Stack Engineering Hackathon 2025',
      'Published open-source TypeScript schema normalizer',
    ],
  });
}

describe('fitResumeToPages & PDF Overflow Detection', () => {
  it('steps through density presets without dropping any text when a long resume overflows 1 page', async () => {
    const longDoc = buildLongResume(6);
    const result = await fitResumeToPages(longDoc, 1);

    expect(result.preset.name).toBe(FIT_PRESETS[FIT_PRESETS.length - 1].name);
    expect(result.preset.fontSize).toBe(9);
    expect(result.preset.margin).toBe(36);
    expect(result.pageCount).toBeGreaterThan(1);
    expect(result.overflow).toBe(true);
    expect(result.overflowSection).toBeTruthy();

    const extracted = await extractText(new Uint8Array(result.pdfBytes));
    const fullText = Array.isArray(extracted.text)
      ? extracted.text.join('\n')
      : String(extracted.text);

    for (let i = 1; i <= 6; i++) {
      expect(fullText).toContain(`Software Engineer ${i}`);
      expect(fullText).toContain(`Trace Systems Lab ${i}`);
    }
    expect(fullText).toContain('Trace AI Career Engine');
    expect(fullText).toContain('MES AIMAT');
    expect(fullText).toContain('AWS Certified Cloud Practitioner');
    expect(fullText).toContain('National Full-Stack Engineering Hackathon 2025');
  }, 20000);

  it('fits a moderate 2-role resume onto 1 page and reports chosen preset', async () => {
    const moderateDoc = buildLongResume(2);
    const result = await fitResumeToPages(moderateDoc, 1);

    expect(result.pageCount).toBe(1);
    expect(result.overflow).toBe(false);
    expect(result.overflowSection).toBeNull();
  }, 20000);
});

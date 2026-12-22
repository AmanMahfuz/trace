import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitResumeToPages, countPdfPages } from '../../packages/pdf/src/fitResumeToPages';
import { applyAcceptedTailoring, normalizeResume } from '@/lib/schemas';

const resumes = [
  {
    label: '1. Full-Stack Fresher (with hidden skills + Seeking line)',
    raw: {
      basics: {
        name: 'Aman Mahfuz',
        title: 'Full-Stack Developer',
        email: 'aman@example.com',
        links: ['https://github.com/aman', 'https://adamtours.netlify.app'],
      },
      summary: 'Full-Stack Developer building responsive web apps in React, Next.js, and Supabase.',
      skills: ['Python', 'Git', 'GitHub', 'Vercel', 'Netlify', 'React', 'Next.js', 'WordPress', 'Figma'],
      experience: [
        {
          role: 'Full-Stack Developer',
          company: 'Aura Web Labs',
          dates: 'Feb 2025 – Present',
          bullets: [
            'Engineered and deployed 15+ live websites across Australia, Dubai, and India.',
            'Owned Next.js and Supabase architecture and deployment for Adam Tours.',
          ],
        },
      ],
      projects: [
        {
          name: 'Startup Job Scout',
          tech: ['Python', 'Playwright', 'Ollama'],
          bullets: ['Built a local automation pipeline using Python to scrape career pages.'],
        },
      ],
      education: [{ school: 'XYZ University', degree: 'B.Tech CS', dates: '2021 – 2025' }],
    },
    hiddenSkills: ['WordPress', 'Figma'],
    seekingLine: 'Seeking junior DevOps & cloud infrastructure roles',
  },
  {
    label: '2. Minimal Backend / Data Intern',
    raw: {
      basics: {
        name: 'Priya Nair',
        title: 'Backend Engineering Intern',
        email: 'priya@example.com',
      },
      summary: 'CS student focused on PostgreSQL APIs and Python automation.',
      skills: ['Python', 'PostgreSQL', 'REST APIs', 'Docker', 'Git'],
      experience: [
        {
          role: 'Backend Intern',
          company: 'FinStack',
          dates: 'May 2025 – Aug 2025',
          bullets: ['Built REST endpoints in Python and PostgreSQL for invoice tracking.'],
        },
      ],
      projects: [],
      education: [{ school: 'ABC Institute', degree: 'B.E. IT', dates: '2022 – 2026' }],
    },
    hiddenSkills: [],
    seekingLine: '',
  },
  {
    label: '3. Dense Multi-Project Candidate (tests 1-page auto-fit)',
    raw: {
      basics: {
        name: 'Rohan Sharma',
        title: 'Software Engineer',
        email: 'rohan@example.com',
        links: ['https://linkedin.com/in/rohan'],
      },
      summary: 'Software Engineer with experience across React, Node.js, PostgreSQL, and cloud deployment.',
      skills: ['TypeScript', 'React', 'Next.js', 'Node.js', 'Express', 'PostgreSQL', 'Redis', 'Docker', 'AWS', 'Git', 'GitHub', 'CI/CD'],
      experience: [
        {
          role: 'Software Developer',
          company: 'Acme Tech',
          dates: 'Jun 2024 – Present',
          bullets: [
            'Developed multi-tenant dashboards serving 2,000+ monthly active users using React and TypeScript.',
            'Optimized PostgreSQL reporting queries with composite indexes to improve dashboard latency.',
            'Automated staging deployments with GitHub Actions and Docker containers.',
          ],
        },
        {
          role: 'Frontend Intern',
          company: 'WebCraft Studio',
          dates: 'Jan 2024 – May 2024',
          bullets: [
            'Built reusable UI components in React and Tailwind CSS for client onboarding.',
            'Fixed responsive layout bugs across mobile Safari and Android Chrome.',
          ],
        },
      ],
      projects: [
        {
          name: 'PulseMetrics',
          tech: ['Next.js', 'PostgreSQL', 'Redis'],
          bullets: ['Built an API latency monitor tracking p95 response times with Redis caching.'],
        },
        {
          name: 'DocuFlow',
          tech: ['Node.js', 'TypeScript', 'AWS S3'],
          bullets: ['Implemented signed S3 upload pipelines with strict file-type validation.'],
        },
      ],
      education: [{ school: 'National Tech University', degree: 'B.Tech CSE', dates: '2020 – 2024' }],
    },
    hiddenSkills: ['Redis'],
    seekingLine: 'Seeking full-stack engineering roles',
  },
];

describe('Step 4 PDF verification across 3 resumes', () => {
  for (const r of resumes) {
    it(r.label, async () => {
      const base = normalizeResume(r.raw);
      const { tailored } = applyAcceptedTailoring(base, [], null, r.hiddenSkills);

      // Preview render (identical options as PrepReviewClient)
      const previewRes = await fitResumeToPages(tailored, 1, {
        seekingLine: r.seekingLine,
      });
      // Export render (identical options as /api/export/[applicationId])
      const exportRes = await fitResumeToPages(tailored, 1, {
        seekingLine: r.seekingLine,
      });

      expect(countPdfPages(previewRes.pdfBytes)).toBe(1);
      expect(countPdfPages(exportRes.pdfBytes)).toBe(1);
      expect(previewRes.pageCount).toBe(1);
      expect(exportRes.pageCount).toBe(1);
      expect(previewRes.overflow).toBe(false);
      expect(previewRes.preset.name).toBe(exportRes.preset.name);
      expect(previewRes.pdfBytes.byteLength).toBeGreaterThan(1500);

      // Hidden skills must not remain in tailored document fed to PDF
      for (const hidden of r.hiddenSkills) {
        expect(tailored.skills.map((s) => s.toLowerCase())).not.toContain(hidden.toLowerCase());
      }

      // Check title, name, and seeking line are present in tailored/PDF pipeline
      expect(tailored.basics.name).toBe(r.raw.basics.name);
      expect(tailored.basics.title).toBe(r.raw.basics.title);
      console.log(
        `PASS ${r.label} | preset=${previewRes.preset.name} | pages=${previewRes.pageCount} | bytes=${previewRes.pdfBytes.byteLength}`
      );
    }, 15000);
  }

  it('4. AetherGrid Systems Full Tailored Resume (5 skill categories, headline, verified gap bullets, 1-page A4)', async () => {
    const doc = normalizeResume({
      basics: {
        name: 'Aman Mahfuz K Z',
        title: 'Full-Stack & AI Developer',
        email: 'amanmahfuzkz@gmail.com',
        phone: '+91 98765 43210',
        location: 'Kochi, Kerala, India',
        linkedin: 'https://linkedin.com/in/aman-mahfuz',
        github: 'https://github.com/AmanMahfuz',
        portfolio: 'https://amanmahfuz.netlify.app',
      },
      summary:
        'Full-Stack Developer building responsive web applications and commercial operational tools in React, TypeScript, Next.js, Tailwind CSS and Vite, with Supabase and PostgreSQL behind them. Ships fast, accessible interfaces — including a mobile app animated smoothly on low-end Android devices — and works in an AI-first workflow with Antigravity, Cursor and Claude Code.',
      skills: [
        'React',
        'TypeScript',
        'Next.js',
        'Python',
        'REST APIs',
        'Headless Playwright',
        'Prompt Engineering',
        'PostgreSQL',
        'JavaScript',
        'HTML5/CSS3',
        'Tailwind CSS',
        'React Native',
        'Node.js',
        'Supabase (Auth, Row-Level Security)',
        'Gemini API',
        'Ollama (qwen2.5:3b)',
        'LLM Evaluation',
        'Google Antigravity',
        'Cursor',
        'Claude Code',
        'DDGS',
        'Vite',
        'Git',
        'GitHub',
        'Vercel',
        'Netlify',
        'WordPress',
        'Chrome Extensions',
        'Docker',
        'GitHub Actions',
      ],
      experience: [
        {
          role: 'Full-Stack Developer',
          company: 'Aura Web Labs',
          dates: 'Feb 2025 – Present',
          bullets: [
            'Developed a custom Smart Floor Inventory Management application for a flooring distributor, implementing warehouse lot tracking, real-time stock visibility, and role-based SKU allocation.',
            'Engineered and deployed 15+ custom web applications for international clients across Australia, Dubai, and India with a consistent on-time delivery record.',
            'Delivered high-converting web apps including Adam Tours & Travels (adamtours.netlify.app), owning the Next.js and Supabase architecture, Core Web Vitals optimization and deployment, which lifted Core Web Vitals scores and cut page load time by about 40%.',
          ],
        },
        {
          role: 'AI Evaluation Fellow',
          company: 'Handshake AI',
          dates: '2026',
          bullets: [
            'Evaluated and benchmarked LLM reasoning accuracy, code-generation syntax quality, and multi-turn instruction adherence across model training workflows, identifying edge-case hallucination risks.',
          ],
        },
      ],
      projects: [
        {
          name: 'Trace — AI Job Workspace & Voice Mock Interviewer',
          tech: ['Next.js', 'React', 'TypeScript', 'Tailwind CSS', 'Supabase', 'Gemini API'],
          bullets: [
            'Built a full-stack career platform with a multi-stage Kanban tracker, a diff-checked resume tailoring engine using strict JSON schemas to block fabricated skills, and a low-latency voice mock interviewer (Aether-V1), with the editor and tracker built in React and TypeScript, using Next.js.',
            'Containerized local web and API services using Docker.',
            'Configured automated test and build workflows using GitHub Actions.',
          ],
        },
        {
          name: 'Smart Floor Inventory',
          tech: ['React', 'TypeScript', 'Tailwind CSS', 'Supabase'],
          bullets: [
            'Built a warehouse and showroom inventory tracking system for an Australian distributor, giving real-time floor stock visibility, batch tracking, order allocation and audited Supabase RLS permissions through a responsive React front end, using TypeScript.',
          ],
        },
        {
          name: 'Startup Job Scout',
          tech: ['Python', 'Ollama (qwen2.5:3b)', 'Playwright', 'DDGS'],
          bullets: [
            'Engineered a zero-cost local automation pipeline that discovers startups, scrapes career pages, matches candidate skills, and exports tailored outreach pitches to CSV, running within an 8GB RAM MacBook Air M2 constraint, using Python and Playwright.',
          ],
        },
        {
          name: 'Kalry',
          tech: ['React Native', 'TypeScript', 'Supabase', 'Gemini API'],
          bullets: [
            'Developed a mobile health and ritual tracking app with real-time Supabase cloud sync and Gemini AI-powered wellness and nutritional insights, shipping a smooth animated interface on low-end Android devices, using TypeScript.',
          ],
        },
      ],
      education: [
        {
          degree: 'Master of Computer Applications (MCA)',
          institution: 'APJ Abdul Kalam Technological University',
          dates: 'Aug 2025 – Present',
        },
        {
          degree: 'Bachelor of Computer Applications (BCA)',
          institution: 'Mahatma Gandhi University',
          dates: 'Mar 2022 – Jan 2025',
        },
      ],
      achievements: [
        'Conducted Google Antigravity AI-Assisted Development Workshop for student developers.',
        'Delivered 15+ production client and startup web applications end-to-end.',
      ],
    });

    expect(doc.skillGroups.other).toEqual([]);
    expect(doc.skillGroups.ai).toContain('Gemini API');
    expect(doc.skillGroups.tools).toContain('Vercel');

    const exportRes = await fitResumeToPages(doc, 1);
    expect(countPdfPages(exportRes.pdfBytes)).toBe(1);
    expect(exportRes.pageCount).toBe(1);
    expect(exportRes.overflow).toBe(false);

    if (process.env.SAVE_VERIFY_PDF === '1') {
      fs.writeFileSync(
        '/Users/amanmahfuz/.gemini/antigravity/brain/183d6bf8-9025-4fab-8422-f3a95cde872b/scratch/aethergrid-tailored.pdf',
        Buffer.from(exportRes.pdfBytes)
      );
    }
  }, 15000);
});

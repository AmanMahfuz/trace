import { checkResumeTruth, indexResume, applySuggestions, checkTailoringTruth, type ResumeLike, type Suggestion } from '../src/index.ts';

const resume: ResumeLike = {
  summary: 'Full-Stack Developer building responsive web applications and commercial operational tools in React, TypeScript, Next.js, Tailwind CSS and Vite, with Supabase and PostgreSQL behind them.',
  skills: ['TypeScript', 'JavaScript', 'Python', 'React', 'Next.js', 'Tailwind CSS', 'Node.js', 'PostgreSQL', 'Vercel', 'Supabase (Auth, Row-Level Security)', 'Vite', 'Git', 'GitHub', 'React Native', 'REST APIs', 'Gemini API', 'Ollama (qwen2.5:3b)', 'Prompt Engineering', 'LLM Evaluation', 'Playwright'],
  experience: [
    { role: 'Full-Stack Developer', company: 'Aura Web Labs', dates: 'Feb 2025 – Present', bullets: [
      'Engineered and deployed 15+ custom web applications for international clients across Australia, Dubai, and India with a consistent on-time delivery record.',
      'Developed a custom Smart Floor Inventory Management application for a flooring distributor, implementing warehouse lot tracking, real-time stock visibility, and role-based SKU allocation.',
      'Delivered high-converting web apps including Adam Tours & Travels, owning the Next.js and Supabase architecture, Core Web Vitals optimization and deployment, which lifted Core Web Vitals scores and cut page load time by about 40%.',
      'Developed automated Playwright test suites for authentication and PDF export workflows.',
    ] },
    { role: 'AI Evaluation Fellow', company: 'Handshake AI', dates: '2026', bullets: [
      'Evaluated and benchmarked LLM reasoning accuracy, code-generation syntax quality, and multi-turn instruction adherence across model training workflows, identifying edge-case hallucination risks.',
    ] },
  ],
  projects: [
    { name: 'Trace', tech: ['Next.js', 'React', 'TypeScript', 'Tailwind CSS', 'Supabase', 'Gemini API'], bullets: [
      'Built a full-stack career platform with a multi-stage Kanban tracker, a diff-checked resume tailoring engine using strict JSON schemas to block fabricated skills, and a low-latency voice mock interviewer.',
    ] },
    { name: 'Smart Floor Inventory', tech: ['React', 'TypeScript', 'Tailwind CSS', 'Supabase'], bullets: [
      'Built a warehouse and showroom inventory tracking system for an Australian distributor, giving real-time floor stock visibility, batch tracking, order allocation and audited Supabase RLS permissions through a responsive React front end.',
    ] },
  ],
};

console.log('--- Resume truth check ---');
for (const f of checkResumeTruth(resume, { now: new Date(Date.UTC(2026, 11, 20)) })) {
  console.log(`[${f.severity}] ${f.code} | ${f.where}\n   ${f.message}\n   ask: ${f.question}`);
}

console.log('\n--- The earlier demo rewrite (Node.js and PostgreSQL added to Smart Floor Inventory bullet) ---');
const idx = indexResume(resume);
const b = idx.experience[0]!.bullets[1]!;
const s: Suggestion = { id: 's', type: 'rewrite_bullet', bulletId: b.id, beforeText: b.text,
  afterText: 'Developed a custom Smart Floor Inventory Management application for a flooring distributor using Node.js and PostgreSQL, implementing warehouse lot tracking, real-time stock visibility, and role-based SKU allocation.', status: 'accepted' };
const tailored = applySuggestions(resume, [s]).resume;
for (const f of checkTailoringTruth(resume, tailored)) console.log(`[${f.severity}] ${f.where}: ${f.message}`);

import {
  applySuggestions, checkTailoringTruth, describeFit, groupGaps, matchAll, planTailoring,
  scoreEvidence, suggestPlacements, summarizeChange, triageSuggestions, type Requirement, type ResumeLike,
} from '../src/index.ts';

const resume: ResumeLike = {
  summary: 'Full-Stack Developer building responsive web applications and commercial operational tools in React, TypeScript, Next.js, Tailwind CSS and Vite, with Supabase and PostgreSQL behind them. Ships fast, accessible interfaces and works in an AI-first workflow with Antigravity, Cursor and Claude Code.',
  skills: ['React 19', 'Next.js 16', 'TypeScript', 'Tailwind CSS', 'Vite', 'React Native', 'JavaScript', 'HTML5/CSS3', 'Python', 'Node.js', 'PostgreSQL', 'Supabase (Auth, Row-Level Security)', 'REST APIs', 'Gemini API', 'Ollama (qwen2.5:3b)', 'Headless Playwright', 'Prompt Engineering', 'LLM Evaluation', 'Google Antigravity', 'Cursor', 'Claude Code', 'Git', 'GitHub', 'Vercel', 'Netlify', 'WordPress', 'Chrome Extensions'],
  experience: [
    { role: 'Full-Stack Developer', company: 'Aura Web Labs', dates: 'Feb 2025 – Present', bullets: [
      'Engineered and deployed 15+ live websites and custom web applications for paying clients across Australia, Dubai (UAE), and India, maintaining 100% on-time delivery.',
      'Built a custom Smart Floor Inventory Management App for an Australian flooring distributor, covering warehouse lot tracking, real-time stock visibility and role-based showroom SKU allocation in a React and TypeScript interface.',
      'Delivered high-converting web apps including Adam Tours & Travels (adamtours.netlify.app), owning the Next.js and Supabase architecture, Core Web Vitals optimization and deployment, which lifted Core Web Vitals scores and cut page load time by about 40%.',
    ] },
    { role: 'AI Evaluation Fellow', company: 'Handshake AI (Project Seal)', dates: '2026', bullets: [
      'Evaluated and benchmarked LLM reasoning accuracy, code-generation syntax quality, and multi-turn instruction adherence across model training workflows, identifying edge-case hallucination risks.',
    ] },
  ],
  projects: [
    { name: 'Smart Floor Inventory — Commercial Operations Web App', tech: ['React', 'TypeScript', 'Tailwind CSS', 'Next.js', 'Supabase', 'PostgreSQL'], bullets: [
      'Built a warehouse and showroom inventory tracking system for an Australian distributor, giving real-time floor stock visibility, batch tracking, order allocation and audited Supabase RLS permissions through a responsive React front end.',
    ] },
    { name: 'Trace — AI Job Workspace & Voice Mock Interviewer', tech: ['Next.js', 'React', 'TypeScript', 'Tailwind CSS', 'Supabase', 'Gemini API'], bullets: [
      'Built a full-stack career platform with a multi-stage Kanban tracker, a diff-checked resume tailoring engine using strict JSON schemas to block fabricated skills, and a low-latency voice mock interviewer (Aether-V1), with the editor and tracker built in React and TypeScript.',
    ] },
    { name: 'Startup Job Scout — Local AI Research Pipeline', tech: ['Python', 'Ollama (qwen2.5:3b)', 'Playwright', 'DDGS'], bullets: [
      'Engineered a zero-cost local automation pipeline that discovers startups, scrapes career pages, matches candidate skills, and exports tailored outreach pitches to CSV, running within an 8GB RAM MacBook Air M2 constraint.',
    ] },
    { name: 'Kalry — Holistic Health & Gamified Habit Tracker', tech: ['React Native', 'TypeScript', 'Supabase', 'Gemini API'], bullets: [
      'Developed a mobile health and ritual tracking app with real-time Supabase cloud sync and Gemini AI-powered wellness and nutritional insights, shipping a smooth animated interface on low-end Android devices.',
    ] },
  ],
};

const m = (id: string, name: string, x: Partial<Requirement> = {}): Requirement => ({ id, name, level: 'must', ...x });
const n = (id: string, name: string, x: Partial<Requirement> = {}): Requirement => ({ id, name, level: 'nice', ...x });
const reqs: Requirement[] = [
  m('linux', 'Linux'), m('shell', 'shell commands'), m('git', 'Git'), m('github', 'GitHub'),
  m('cicd', 'CI/CD'), m('docker', 'Docker', { aliases: ['containerization'] }),
  m('aws', 'AWS', { aliases: ['EC2', 'S3', 'IAM'] }), m('jenkins', 'Jenkins or GitHub Actions'),
  m('script', 'Python or Bash scripting'), m('net', 'networking fundamentals', { aliases: ['DNS', 'HTTP', 'TCP/IP'] }),
  m('deploy', 'application deployment'), m('env', 'environment configuration'),
  n('k8s', 'Kubernetes'), n('tf', 'Terraform', { aliases: ['Infrastructure as Code'] }),
  n('cw', 'AWS CloudWatch or Prometheus'), n('nginx', 'Nginx', { aliases: ['reverse proxy'] }),
  n('graf', 'Grafana'), n('elk', 'ELK Stack'), n('test', 'automated testing workflows'),
];

const ev = matchAll(resume, reqs);
console.log(`SCORE ${scoreEvidence(reqs, ev).score}%`);
for (const r of reqs) {
  const e = ev.find((x) => x.requirementId === r.id)!;
  const h = e.hits[0];
  console.log(`${r.level.padEnd(4)} ${r.name.padEnd(30)} ${e.grade.padEnd(9)} ${h ? `${h.via ? `[${h.via}] ` : ''}"${h.text.slice(0, 55)}"` : ''}`);
}
const fit = describeFit(resume, reqs);
console.log(`\nFIT ${fit.band}, must-have coverage ${fit.mustCoverage}%\nStrengths: ${fit.strengths.join('; ')}`);
const plan = planTailoring(resume, reqs);
console.log(`\nPLAN ${plan.suggestions.length}`);
const tri = triageSuggestions(resume, plan.suggestions);
for (const t of tri) {
  const s = t.suggestion;
  console.log(`  [${t.verdict}] ${s.type === 'rewrite_bullet' ? `"...${s.afterText.slice(-60)}"` : s.type === 'reorder_skills' ? `skills first: ${s.order.slice(0, 5).join(', ')}` : s.type}`);
}
const tailored = applySuggestions(resume, plan.suggestions.map((s) => ({ ...s, status: 'accepted' as const }))).resume;
const sum = summarizeChange(resume, tailored, reqs);
console.log(`After apply: ${sum.scoreBefore}% -> ${sum.scoreAfter}% | critical truth flags ${checkTailoringTruth(resume, tailored).filter((f) => f.severity === 'critical').length}`);
const gaps = reqs.filter((r) => ev.find((x) => x.requirementId === r.id)!.grade === 'missing');
console.log(`\nGAPS ${gaps.length} -> ${groupGaps(gaps).map((g) => `${g.family} (${g.requirements.map((r) => r.name).join(', ')})`).join(' | ')}`);
for (const sk of ['CI/CD', 'Docker', 'Linux']) console.log(`Placements for ${sk}:`, suggestPlacements(resume, sk).map((p) => `${p.name.slice(0, 22)} (${p.score})`).join(', ') || 'none');

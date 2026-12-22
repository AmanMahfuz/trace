import {
  applySuggestions, checkResumeTruth, checkTailoringTruth, checkTitleTruth, describeFit, groupGaps,
  indexResume, matchAll, planTailoring, scoreEvidence, summarizeChange, triageSuggestions,
  type Requirement, type ResumeLike,
} from '../src/index.ts';

export const resume: ResumeLike = {
  summary: 'Full-Stack Developer building responsive web applications and commercial operational tools in React, TypeScript, Next.js, Tailwind CSS and Vite, with Supabase and PostgreSQL behind them. Ships fast, accessible interfaces — including a mobile app animated smoothly on low-end Android devices — and works in an AI-first workflow with Antigravity, Cursor and Claude Code.',
  skills: ['TypeScript', 'JavaScript', 'Python', 'React', 'Next.js', 'Tailwind CSS', 'Node.js', 'PostgreSQL', 'Vercel', 'Supabase (Auth, Row-Level Security)', 'Vite', 'Git', 'GitHub', 'React Native', 'HTML5/CSS3', 'REST APIs', 'Gemini API', 'Ollama (qwen2.5:3b)', 'Headless Playwright', 'Prompt Engineering', 'LLM Evaluation', 'Google Antigravity', 'Cursor', 'Claude Code', 'Netlify', 'WordPress', 'Chrome Extensions', 'DDGS'],
  experience: [
    { role: 'Full-Stack Developer', company: 'Aura Web Labs', dates: 'Feb 2025 – Present', bullets: [
      'Engineered and deployed 15+ custom web applications for international clients across Australia, Dubai, and India with a consistent on-time delivery record.',
      'Developed a custom Smart Floor Inventory Management application for a flooring distributor, implementing warehouse lot tracking, real-time stock visibility, and role-based SKU allocation.',
      'Delivered high-converting web apps including Adam Tours & Travels (adamtours.netlify.app), owning the Next.js and Supabase architecture, Core Web Vitals optimization and deployment, which lifted Core Web Vitals scores and cut page load time by about 40%.',
    ] },
    { role: 'AI Evaluation Fellow', company: 'Handshake AI', dates: '2026', bullets: [
      'Evaluated and benchmarked LLM reasoning accuracy, code-generation syntax quality, and multi-turn instruction adherence across model training workflows, identifying edge-case hallucination risks.',
    ] },
  ],
  projects: [
    { name: 'Smart Floor Inventory', tech: ['React', 'TypeScript', 'Tailwind CSS', 'Supabase'], bullets: [
      'Built a warehouse and showroom inventory tracking system for an Australian distributor, giving real-time floor stock visibility, batch tracking, order allocation and audited Supabase RLS permissions through a responsive React front end.',
    ] },
    { name: 'Trace — AI Job Workspace & Voice Mock Interviewer', tech: ['Next.js', 'React', 'TypeScript', 'Tailwind CSS', 'Supabase', 'Gemini API'], bullets: [
      'Built a full-stack career platform with a multi-stage Kanban tracker, a diff-checked resume tailoring engine using strict JSON schemas to block fabricated skills, and a low-latency voice mock interviewer (Aether-V1), with the editor and tracker built in React and TypeScript.',
    ] },
    { name: 'Startup Job Scout', tech: ['Python', 'Ollama (qwen2.5:3b)', 'Playwright', 'DDGS'], bullets: [
      'Engineered a zero-cost local automation pipeline that discovers startups, scrapes career pages, matches candidate skills, and exports tailored outreach pitches to CSV, running within an 8GB RAM MacBook Air M2 constraint.',
    ] },
    { name: 'Kalry', tech: ['React Native', 'TypeScript', 'Supabase', 'Gemini API'], bullets: [
      'Developed a mobile health and ritual tracking app with real-time Supabase cloud sync and Gemini AI-powered wellness and nutritional insights, shipping a smooth animated interface on low-end Android devices.',
    ] },
  ],
};

const must = (id: string, name: string, extra: Partial<Requirement> = {}): Requirement => ({ id, name, level: 'must', ...extra });
const nice = (id: string, name: string, extra: Partial<Requirement> = {}): Requirement => ({ id, name, level: 'nice', ...extra });

// what a good JD extractor returns for the Junior Cybersecurity Analyst job
export const requirements: Requirement[] = [
  must('net', 'networking fundamentals (TCP/IP, DNS, HTTP, HTTPS)', { aliases: ['TCP/IP', 'DNS', 'HTTP', 'HTTPS'] }),
  must('linux', 'Linux'),
  must('windows', 'Windows'),
  must('sec', 'cybersecurity concepts'),
  must('auth', 'authentication and authorization'),
  must('script', 'Python or Bash scripting'),
  must('tools', 'Wireshark, Nmap, or Burp Suite'),
  must('websec', 'web application security'),
  must('git', 'Git'),
  must('cli', 'command-line operations'),
  nice('owasp', 'OWASP Top 10'),
  nice('siem', 'Splunk or Wazuh'),
  nice('pentest', 'penetration testing'),
  nice('vuln', 'vulnerability management'),
  nice('cert', 'CompTIA Security+ or Google Cybersecurity Certificate'),
];

if (process.argv[1]?.endsWith('user-case.ts')) {
  const ev = matchAll(resume, requirements);
  const score = scoreEvidence(requirements, ev);
  console.log(`SCORE ${score.score}%\n`);
  for (const r of requirements) {
    const e = ev.find((x) => x.requirementId === r.id)!;
    const h = e.hits[0];
    console.log(`${r.level.padEnd(4)} ${r.name.slice(0, 44).padEnd(44)} ${e.grade.padEnd(9)} ${h ? `${h.via ? `[${h.via}] ` : ''}"${h.text.slice(0, 60)}"` : ''}`);
  }
  const fit = describeFit(resume, requirements);
  console.log(`\nFIT: ${fit.band} (must-have coverage ${fit.mustCoverage}%)\n${fit.headline}`);
  console.log('Strengths:', fit.strengths.join('; '));
  console.log('Advice:', fit.advice.join(' | '));

  const plan = planTailoring(resume, requirements);
  console.log(`\nPLAN: ${plan.suggestions.length} suggestions`);
  const triage = triageSuggestions(resume, plan.suggestions);
  for (const t of triage) {
    const s = t.suggestion;
    const label = s.type === 'rewrite_bullet' ? `rewrite: "${s.afterText.slice(-70)}"` : s.type === 'reorder_skills' ? `skills first: ${s.order.slice(0, 4).join(', ')}` : s.type;
    console.log(`  [${t.verdict}] ${label}`);
  }
  const accepted = plan.suggestions.map((s) => ({ ...s, status: 'accepted' as const }));
  const tailored = applySuggestions(resume, accepted).resume;
  const sum = summarizeChange(resume, tailored, requirements);
  console.log(`\nAfter applying all: ${sum.scoreBefore}% -> ${sum.scoreAfter}%  newly proven: ${sum.newlyProven.join(', ') || 'none'}`);
  console.log('Truth flags on the tailored resume (critical):', checkTailoringTruth(resume, tailored).filter((f) => f.severity === 'critical').length);
  console.log('Emphasis:', JSON.stringify(Object.values(plan.emphasis)));
  console.log('Summary facts:', plan.summaryFacts.length, '| trim candidates:', plan.trimCandidates.length);

  console.log('\nGAPS grouped:', groupGaps(requirements.filter((r) => ev.find((x) => x.requirementId === r.id)!.grade === 'missing')).map((g) => `${g.family} (${g.requirements.length})`).join(', '));
  console.log('\nTITLE CHECKS');
  for (const t of ['Junior Cybersecurity Analyst', 'Software Developer · Git, PostgreSQL, Python', 'Full-Stack AI Engineer']) {
    const f = checkTitleTruth('Full-Stack AI Engineer', t, ['Full-Stack Developer', 'AI Evaluation Fellow'], 'Junior Cybersecurity Analyst');
    console.log(`  "${t}" ->`, f.length ? f.map((x) => `${x.severity}:${x.code}`).join(', ') : 'ok');
  }
  console.log('\nRESUME TRUTH FLAGS');
  for (const f of checkResumeTruth(resume, { now: new Date(Date.UTC(2026, 11, 20)) })) console.log(`  [${f.severity}] ${f.code}: ${f.message.slice(0, 110)}`);
  void indexResume;
}

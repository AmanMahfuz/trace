import {
  applySuggestions, checkSuggestionFacts, dedupeRequirements, indexResume,
  matchAll, scoreEvidence, summarizeChange, type Requirement, type ResumeLike, type Suggestion,
} from '../src/index.ts';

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

// what a JD extractor should return: atomic terms plus aliases, duplicates allowed
const raw: Requirement[] = [
  { id: 'r1', name: 'TypeScript', level: 'must' },
  { id: 'r2', name: 'React', level: 'must' },
  { id: 'r3', name: 'Next.js', level: 'must' },
  { id: 'r4', name: 'REST APIs', level: 'must' },
  { id: 'r5', name: 'PostgreSQL', level: 'must' },
  { id: 'r6', name: 'LLM application development', aliases: ['LLM', 'large language models'], level: 'must' },
  { id: 'r7', name: 'LLMs', level: 'nice' },
  { id: 'r8', name: 'Node.js', level: 'must' },
  { id: 'r9', name: 'Docker', level: 'nice' },
  { id: 'r10', name: 'Playwright', level: 'nice' },
];
const reqs = dedupeRequirements(raw);

console.log(`Requirements: ${raw.length} extracted -> ${reqs.length} after dedupe\n`);
const ev = matchAll(resume, reqs);
const before = scoreEvidence(reqs, ev);
for (const r of before.rows) {
  const req = reqs.find((x) => x.id === r.requirementId)!;
  const e = ev.find((x) => x.requirementId === r.requirementId)!;
  const proof = e.hits[0] ? `  proof: "${e.hits[0].text.slice(0, 70)}..."` : '';
  console.log(`${req.level.padEnd(4)} ${req.name.padEnd(30)} ${r.grade.padEnd(9)}${proof}`);
}
console.log(`\nScore before: ${before.score}%\n`);

// one candidate rewrite: surface Node.js and PostgreSQL (both proven elsewhere) in a bullet that fits
const idx = indexResume(resume);
const target = idx.experience[0]!.bullets[1]!;
const afterText = 'Developed a custom Smart Floor Inventory Management application for a flooring distributor with Node.js and PostgreSQL, implementing warehouse lot tracking, real-time stock visibility, and role-based SKU allocation.';
const guard = checkSuggestionFacts({ before: target.text, after: afterText, allowedTerms: ['Node.js', 'PostgreSQL'] });
console.log('Guard on the Node.js/PostgreSQL rewrite:', guard.ok ? 'OK' : guard.reasons.join(', '), guard.details);

const bad = checkSuggestionFacts({ before: target.text, after: afterText.replace('with Node.js', 'with Docker and 60% faster'), allowedTerms: ['Node.js'] });
console.log('Guard on an invented rewrite:', bad.reasons.join(', '));

const suggestion: Suggestion = {
  id: 'sg1', type: 'rewrite_bullet', bulletId: target.id,
  beforeText: target.text, afterText, status: guard.ok ? 'accepted' : 'pending',
};
const res = applySuggestions(resume, [suggestion]);
const sum = summarizeChange(resume, res.resume, reqs);
console.log(`\nApplied: ${res.applied.join(',') || 'none'}   skipped: ${JSON.stringify(res.skipped)}`);
console.log(`Score: ${sum.scoreBefore}% -> ${sum.scoreAfter}%  (newly proven: ${sum.newlyProven.join(', ') || 'none'})`);
const first = res.changes[0];
if (first && first.type === 'rewrite_bullet') {
  console.log('Changed words:', first.words.filter((w) => w.op !== 'same').map((w) => `${w.op === 'add' ? '+' : '-'}${w.text.trim()}`).join(' '));
}

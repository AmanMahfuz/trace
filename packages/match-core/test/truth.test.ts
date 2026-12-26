import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySuggestions,
  checkResumeTruth,
  checkTailoringTruth,
  indexResume,
  parseRange,
  termsProvenInItem,
  type ResumeLike,
  type Suggestion,
} from '../src/index.ts';

const NOW = new Date(Date.UTC(2026, 11, 20));

function base(): ResumeLike {
  return {
    summary: 'Full-Stack Developer using React, TypeScript and Supabase.',
    skills: ['TypeScript', 'React', 'Node.js', 'Docker', 'Supabase (Auth, Row-Level Security)'],
    experience: [
      { role: 'Full-Stack Developer', company: 'Aura Web Labs', dates: 'Feb 2025 – Present',
        bullets: ['Delivered web apps with Next.js and Supabase, which cut page load time by about 40%.'] },
      { role: 'AI Evaluation Fellow', company: 'Handshake AI', dates: '2026',
        bullets: ['Evaluated LLM reasoning accuracy across training workflows.'] },
    ],
    projects: [
      { name: 'Smart Floor Inventory', tech: ['React', 'TypeScript', 'Supabase'],
        bullets: ['Built an inventory tracking system with a responsive React front end.'] },
    ],
  };
}

const codes = (r: ResumeLike) => checkResumeTruth(r, { now: NOW }).map((f) => f.code);

test('parseRange understands months, present, single years and bad input', () => {
  const a = parseRange('Feb 2025 – Present', NOW)!;
  assert.equal(a.end - a.start, (2026 - 2025) * 12 + (11 - 1));
  assert.ok(parseRange('2026', NOW)!.end > parseRange('2026', NOW)!.start);
  assert.equal(parseRange('no dates here', NOW), null);
  assert.equal(parseRange(undefined, NOW), null);
});

test('clean resume has no critical flags', () => {
  const flags = checkResumeTruth(base(), { now: NOW });
  assert.equal(flags.filter((f) => f.severity === 'critical').length, 0);
});

test('end date before start date is critical', () => {
  const r = base();
  r.experience[0]!.dates = 'Aug 2025 – Jan 2025';
  const f = checkResumeTruth(r, { now: NOW }).find((x) => x.code === 'date_order');
  assert.equal(f?.severity, 'critical');
});

test('a role that starts in the future is flagged', () => {
  const r = base();
  r.experience[0]!.dates = 'Jan 2027 – Present';
  assert.ok(codes(r).includes('date_future'));
});

test('overlapping full-time roles are a warning, overlapping internships or freelance are info', () => {
  const r = base();
  r.experience = [
    { role: 'Developer', company: 'A Ltd', dates: 'Jan 2025 – Dec 2025', bullets: ['Built things.'] },
    { role: 'Developer', company: 'B Ltd', dates: 'Jun 2025 – Dec 2025', bullets: ['Built other things.'] },
  ];
  assert.equal(checkResumeTruth(r, { now: NOW }).find((f) => f.code === 'date_overlap')?.severity, 'warning');
  r.experience[1]!.role = 'Freelance Developer';
  assert.equal(checkResumeTruth(r, { now: NOW }).find((f) => f.code === 'date_overlap')?.severity, 'info');
});

test('superlatives and ownership that does not fit an intern title are flagged', () => {
  const r = base();
  r.experience[1]!.bullets = ['Spearheaded an expert team to deliver a flawless evaluation pipeline.'];
  const flags = checkResumeTruth(r, { now: NOW });
  assert.ok(flags.some((f) => f.code === 'superlative'));
  assert.ok(flags.some((f) => f.code === 'ownership_vs_title'));
});

test('numbers get a defend-it question, with the exact quote', () => {
  const f = checkResumeTruth(base(), { now: NOW }).find((x) => x.code === 'metric_to_defend');
  assert.ok(f);
  assert.match(f!.question!, /measure/i);
  assert.ok(base().experience[0]!.bullets.includes(f!.quote!));
});

test('padded skills and listed-only skills are reported', () => {
  const r = base();
  r.skills = Array.from({ length: 31 }, (_, i) => `Skill${i}`).concat(['Docker', 'React']);
  const flags = checkResumeTruth(r, { now: NOW });
  assert.ok(flags.some((f) => f.code === 'padded_skills'));
  const listed = flags.find((f) => f.code === 'listed_only_skills')!;
  assert.match(listed.message, /Docker/);
  assert.doesNotMatch(listed.message, /React,/); // React is shown in a project, so it is not listed-only
});

test('flags are sorted critical first', () => {
  const r = base();
  r.experience[0]!.dates = 'Aug 2025 – Jan 2025';
  const sev = checkResumeTruth(r, { now: NOW }).map((f) => f.severity);
  assert.equal(sev[0], 'critical');
});

test('termsProvenInItem uses only that item', () => {
  const r = base();
  const idx = indexResume(r);
  const proj = termsProvenInItem(r, idx.projects[0]!.id);
  assert.ok(proj.includes('React') && proj.includes('Supabase'));
  assert.ok(!proj.includes('Node.js'));
  assert.ok(!proj.includes('Docker'));
});

test('tailoring: a keyword added to an item that does not show it is critical', () => {
  const snap = base();
  const idx = indexResume(snap);
  const s: Suggestion = {
    id: 's', type: 'rewrite_bullet', bulletId: idx.projects[0]!.bullets[0]!.id,
    beforeText: snap.projects[0]!.bullets[0]!,
    afterText: 'Built an inventory tracking system with Node.js services and a responsive React front end.',
    status: 'accepted',
  };
  const tailored = applySuggestions(snap, [s]).resume;
  const flags = checkTailoringTruth(snap, tailored);
  assert.equal(flags.length, 1);
  assert.equal(flags[0]!.code, 'unsupported_keyword');
  assert.match(flags[0]!.message, /Node\.js/);
});

test('tailoring: the same keyword passes once the user confirms it for that item', () => {
  const snap = base();
  const idx = indexResume(snap);
  const itemId = idx.projects[0]!.id;
  const s: Suggestion = {
    id: 's', type: 'rewrite_bullet', bulletId: idx.projects[0]!.bullets[0]!.id,
    beforeText: snap.projects[0]!.bullets[0]!,
    afterText: 'Built an inventory tracking system with Node.js services and a responsive React front end.',
    status: 'accepted',
  };
  const tailored = applySuggestions(snap, [s]).resume;
  assert.deepEqual(checkTailoringTruth(snap, tailored, { [itemId]: ['Node.js'] }), []);
});

test('tailoring: a keyword the project already lists may be surfaced in its bullet', () => {
  const snap = base();
  const idx = indexResume(snap);
  const s: Suggestion = {
    id: 's', type: 'rewrite_bullet', bulletId: idx.projects[0]!.bullets[0]!.id,
    beforeText: snap.projects[0]!.bullets[0]!,
    afterText: 'Built an inventory tracking system on Supabase with a responsive React front end.',
    status: 'accepted',
  };
  assert.deepEqual(checkTailoringTruth(snap, applySuggestions(snap, [s]).resume), []);
});

test('tailoring: a summary keyword that no project or job shows is critical', () => {
  const snap = base();
  const s: Suggestion = {
    id: 'sum', type: 'rewrite_summary', beforeText: snap.summary!,
    afterText: 'Full-Stack Developer using React, TypeScript, Supabase and Docker.', status: 'accepted',
  };
  const flags = checkTailoringTruth(snap, applySuggestions(snap, [s]).resume);
  assert.ok(flags.some((f) => f.code === 'unsupported_keyword' && /Docker/.test(f.message)));
});

test('numbers written as words and numbers in the summary are flagged to defend', () => {
  const r = base();
  r.summary = 'Evaluated LLM outputs, cutting hallucination risks by about a third in the outputs reviewed.';
  const f = checkResumeTruth(r, { now: NOW }).find((x) => x.code === 'metric_to_defend' && x.where === 'Summary');
  assert.ok(f);
  assert.match(f!.message, /third/);
  r.summary = 'Full-Stack Developer using React.';
  assert.ok(!checkResumeTruth(r, { now: NOW }).some((x) => x.where === 'Summary' && x.code === 'metric_to_defend'));
});

import { evaluateHeadline, suggestBridgeHeadline } from '../src/index.ts';

test('evaluateHeadline is score-independent and blocks unproven domains', () => {
  const r = base();
  const blockedSec = evaluateHeadline('Junior Cybersecurity Analyst', r, 'Full-Stack Developer');
  assert.equal(blockedSec.tier, 'blocked');
  assert.ok(blockedSec.missingDomains.includes('cybersecurity'));

  const blockedCloud = evaluateHeadline('Junior Cloud & Backend Engineer', r, 'Full-Stack Developer');
  assert.equal(blockedCloud.tier, 'blocked');
  assert.ok(blockedCloud.missingDomains.includes('cloud'));

  // Bridge headline never stuffs tool lists
  const bridge = suggestBridgeHeadline('Full-Stack Developer', r);
  assert.doesNotMatch(bridge, /PostgreSQL|Python|Docker|\(|\)/i);

  // Seniority upgrade warns (bridge) instead of silently passing as safe
  const senior = evaluateHeadline('Senior Full-Stack Developer', r, 'Full-Stack Developer');
  assert.equal(senior.tier, 'bridge');
  assert.ok(senior.warnings.some((w) => /senior/i.test(w)));

  // Seniority downgrade is always safe when domain is proven
  const junior = evaluateHeadline('Junior Full-Stack Developer', r, 'Full-Stack Developer');
  assert.equal(junior.tier, 'safe');
});

test('excessive_bullets warns when a role has more than 7 bullets', () => {
  const crowded = base();
  crowded.experience[0]!.bullets = Array.from({ length: 8 }, (_, i) => `Shipped feature ${i + 1} with React.`);
  const crowdedFlags = checkResumeTruth(crowded, { now: NOW });
  const volFlag = crowdedFlags.find((f) => f.code === 'excessive_bullets');
  assert.ok(volFlag);
  assert.equal(volFlag!.severity, 'warning');
  assert.match(volFlag!.message, /8 bullets/);

  const normal = base();
  normal.experience[0]!.bullets = ['Built app with React.', 'Tested API.', 'Deployed to Vercel.'];
  assert.ok(!checkResumeTruth(normal, { now: NOW }).some((f) => f.code === 'excessive_bullets'));
});

test('flags student, team, and people counts as metrics to defend', () => {
  const r = base();
  r.projects[0]!.bullets = ['Deployed the API to support 25 students in a project lab.'];
  const flags = checkResumeTruth(r, { now: NOW });
  const metric = flags.find((f) => f.code === 'metric_to_defend' && /25 students/i.test(f.message));
  assert.ok(metric);
});

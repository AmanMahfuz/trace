import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySuggestions,
  checkSuggestionFacts,
  checkTailoringTruth,
  gapBulletOptions,
  groupGaps,
  indexResume,
  suggestPlacements,
  validateBrainDump,
  type Requirement,
  type ResumeLike,
  type Suggestion,
} from '../src/index.ts';

function resume(): ResumeLike {
  return {
    summary: 'Full-Stack Developer using React and Supabase.',
    skills: ['React', 'Supabase', 'TypeScript'],
    experience: [
      { role: 'Full-Stack Developer', company: 'Aura Web Labs', dates: 'Feb 2025 – Present',
        bullets: ['Delivered web apps with Next.js, Supabase and PostgreSQL for international clients.'] },
      { role: 'AI Evaluation Fellow', company: 'Handshake AI', dates: '2026',
        bullets: ['Evaluated LLM reasoning accuracy.'] },
    ],
    projects: [
      { name: 'Smart Floor Inventory', tech: ['React', 'TypeScript', 'Tailwind CSS'],
        bullets: ['Built an inventory tracking system with a responsive React front end.'] },
    ],
  };
}

const gap = (name: string, level: 'must' | 'nice' = 'must'): Requirement => ({ id: name, name, level });

test('seven gaps become a few questions', () => {
  const groups = groupGaps([gap('Docker'), gap('Kubernetes', 'nice'), gap('AWS'), gap('PostgreSQL'), gap('Redis', 'nice'), gap('Python'), gap('Figma', 'nice')]);
  assert.ok(groups.length <= 5);
  const cloud = groups.find((g) => g.family === 'Cloud and containers')!;
  assert.deepEqual(cloud.requirements.map((r) => r.name).sort(), ['AWS', 'Docker', 'Kubernetes']);
  assert.equal(groups[0]!.family, 'Cloud and containers'); // heaviest group first
  assert.ok(groups.find((g) => g.family === 'Databases')!.requirements.length === 2);
});

test('placements rank the plausible jobs and projects first, and never invent one', () => {
  const p = suggestPlacements(resume(), 'Docker');
  assert.ok(p.length > 0);
  assert.equal(p[0]!.name, 'Aura Web Labs'); // backend and data work, not the front-end-only project
  assert.ok(p.every((x) => x.reason.length > 0));
  assert.deepEqual(suggestPlacements(resume(), 'Some Unknown Tool'), []);
});

test('bullet options are plain, contain no numbers, and pass the fact guard', () => {
  const options = gapBulletOptions({ skill: 'Docker', itemName: 'Smart Floor Inventory', itemKind: 'project', use: 'deployed', detail: 'run the API in containers' });
  assert.ok(options.length >= 2);
  for (const o of options) {
    assert.match(o, /Docker/);
    assert.doesNotMatch(o, /\d/);
    const g = checkSuggestionFacts({ before: '', after: o, allowedTerms: ['Docker'] });
    assert.ok(g.ok, g.details.join(';'));
  }
});

test('append: a confirmed bullet is added at the end and the truth check passes only with confirmation', () => {
  const snap = resume();
  const itemId = indexResume(snap).projects[0]!.id;
  const s: Suggestion = { id: 'g1', type: 'append_bullet', itemId, text: 'Deployed the Smart Floor Inventory project using Docker.', status: 'accepted' };
  const res = applySuggestions(snap, [s]);
  assert.deepEqual(res.applied, ['g1']);
  const bullets = res.resume.projects[0]!.bullets;
  assert.equal(bullets[bullets.length - 1], 'Deployed the Smart Floor Inventory project using Docker.');
  assert.equal(checkTailoringTruth(snap, res.resume).length, 1);
  assert.deepEqual(checkTailoringTruth(snap, res.resume, { [itemId]: ['Docker'] }), []);
});

test('append: twice changes nothing, two different appends both appear, edited text wins', () => {
  const snap = resume();
  const itemId = indexResume(snap).experience[0]!.id;
  const a: Suggestion = { id: 'a', type: 'append_bullet', itemId, text: 'Containerised services using Docker.', status: 'accepted' };
  const b: Suggestion = { id: 'b', type: 'append_bullet', itemId, text: 'Wrote CI pipelines using GitHub.', status: 'edited', editedText: 'Set up CI/CD with GitHub Actions.' };
  const both = applySuggestions(snap, [a, a, b]).resume.experience[0]!.bullets;
  assert.equal(both.length, 3);
  assert.equal(both[2], 'Set up CI/CD with GitHub Actions.');
});

test('append and reorder in the same batch both apply', () => {
  const snap = resume();
  snap.experience[0]!.bullets.push('Second bullet about React.');
  const idx = indexResume(snap);
  const item = idx.experience[0]!;
  const ids = item.bullets.map((b) => b.id);
  const reorder: Suggestion = { id: 'r', type: 'reorder_bullets', itemId: item.id, order: [ids[1]!, ids[0]!], status: 'accepted' };
  const append: Suggestion = { id: 'p', type: 'append_bullet', itemId: item.id, text: 'Added Docker setup.', status: 'accepted' };
  const res = applySuggestions(snap, [append, reorder]);
  assert.deepEqual(res.applied.sort(), ['p', 'r']);
  assert.deepEqual(res.resume.experience[0]!.bullets, ['Second bullet about React.', snap.experience[0]!.bullets[0], 'Added Docker setup.']);
});

test('add_skill adds once, ignores case duplicates, and pending is ignored', () => {
  const snap = resume();
  const add: Suggestion = { id: 'k', type: 'add_skill', skill: 'Docker', status: 'accepted' };
  const dup: Suggestion = { id: 'd', type: 'add_skill', skill: 'react', status: 'accepted' };
  const pend: Suggestion = { id: 'p', type: 'add_skill', skill: 'Kubernetes', status: 'pending' };
  const res = applySuggestions(snap, [add, dup, pend]);
  assert.deepEqual(res.resume.skills, ['React', 'Supabase', 'TypeScript', 'Docker']);
  assert.deepEqual(res.skipped.map((s) => s.reason).sort(), ['already_applied', 'not_accepted']);
});

test('one paragraph: only claims whose quote is in the text and mentions a real gap are accepted', () => {
  const text = 'I used Docker to run the Trace API locally and I also deployed on AWS for my college project.';
  const gaps = [gap('Docker'), gap('Kubernetes'), gap('AWS')];
  const out = validateBrainDump(text, [
    { skill: 'Docker', quote: 'I used Docker to run the Trace API locally' },
    { skill: 'AWS', quote: 'deployed on AWS for my college project' },
    { skill: 'Kubernetes', quote: 'orchestrated clusters with Kubernetes' }, // invented quote
    { skill: 'React', quote: 'I used Docker' },                               // not a gap
    { skill: 'AWS', quote: 'I used Docker to run the Trace API locally' },    // quote does not mention AWS
  ], gaps);
  assert.deepEqual(out.valid.map((c) => c.skill), ['Docker', 'AWS']);
  assert.deepEqual(out.rejected.map((r) => r.reason), ['quote_not_in_text', 'not_a_gap', 'quote_does_not_mention_skill']);
});

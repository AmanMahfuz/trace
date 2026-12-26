import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySuggestions,
  checkEnriched,
  checkEnrichmentFacts,
  checkSuggestionFacts,
  dedupeRequirements,
  diffWords,
  indexResume,
  matchAll,
  matchRequirement,
  scoreEvidence,
  scoreResume,
  summarizeChange,
  type Requirement,
  type ResumeLike,
  type Suggestion,
} from '../src/index.ts';

interface Doc extends ResumeLike {
  basics: { name: string };
  education: { degree: string }[];
}

function sample(): Doc {
  return {
    basics: { name: 'Aman' },
    education: [{ degree: 'MCA' }],
    summary: 'Full-Stack Developer building web apps with React and TypeScript.',
    skills: ['TypeScript', 'JavaScript', 'React', 'Node.js', 'PostgreSQL', 'Playwright', 'Supabase (Auth, Row-Level Security)'],
    experience: [
      {
        role: 'Full-Stack Developer',
        company: 'Aura Web Labs',
        dates: 'Feb 2025 - Present',
        bullets: [
          'Engineered and deployed 15+ custom web applications for international clients.',
          'Built a Smart Floor Inventory app with React and Supabase.',
          'Developed automated Playwright test suites for authentication workflows.',
        ],
      },
      {
        role: 'AI Evaluation Fellow',
        company: 'Handshake AI',
        dates: '2026',
        bullets: ['Evaluated LLM reasoning accuracy and code generation quality.'],
      },
    ],
    projects: [
      {
        name: 'Trace',
        tech: ['Next.js', 'React Native', 'Supabase'],
        bullets: ['Built a career platform with a resume tailoring engine.'],
      },
      {
        name: 'Kalry',
        tech: ['React Native', 'Gemini API'],
        bullets: ['Developed a mobile health tracking app.'],
      },
    ],
  };
}

const req = (name: string, level: 'must' | 'nice' = 'must', id = name): Requirement => ({ id, name, level });

// ---------------- matching ----------------

test('Java does not match JavaScript, JavaScript does not match Java', () => {
  const r = sample();
  assert.equal(matchRequirement(r, req('Java')).grade, 'missing');
  assert.notEqual(matchRequirement(r, req('JavaScript')).grade, 'missing');
});

test('SQL does not match PostgreSQL', () => {
  assert.equal(matchRequirement(sample(), req('SQL')).grade, 'missing');
  assert.notEqual(matchRequirement(sample(), req('PostgreSQL')).grade, 'missing');
});

test('React and React Native are separate', () => {
  const r = sample();
  r.summary = '';
  r.skills = ['React Native'];
  r.experience = [];
  r.projects = [];
  assert.equal(matchRequirement(r, req('React')).grade, 'missing');
  assert.equal(matchRequirement(r, req('React Native')).grade, 'listed');
  r.skills = ['React, React Native'];
  assert.equal(matchRequirement(r, req('React')).grade, 'listed');
});

test('Node.js matches NodeJS, node js and Node.js; node inside a data structure does not', () => {
  for (const text of ['Built APIs with NodeJS.', 'Used node js daily', 'Node.js services']) {
    const r: ResumeLike = { skills: [], experience: [{ bullets: [text] }], projects: [] };
    assert.equal(matchRequirement(r, req('Node.js')).grade, 'proven', text);
  }
  const r: ResumeLike = { skills: [], experience: [{ bullets: ['Implemented a linked list node structure'] }], projects: [] };
  assert.equal(matchRequirement(r, req('Node.js')).grade, 'missing');
});

test('C++, C# and .NET are matched as whole terms; plain C does not match C++', () => {
  const r: ResumeLike = {
    skills: ['C++'],
    experience: [{ bullets: ['Wrote services in C# and .NET.'] }],
    projects: [],
  };
  assert.equal(matchRequirement(r, req('C++')).grade, 'listed');
  assert.equal(matchRequirement(r, req('C#')).grade, 'proven');
  assert.equal(matchRequirement(r, req('.NET')).grade, 'proven');
  assert.equal(matchRequirement(r, req('C')).grade, 'missing');
});

test('Go only matches Go as a word, not Google or Django', () => {
  const r: ResumeLike = { skills: [], experience: [{ bullets: ['Integrated Google Maps in Django'] }], projects: [] };
  assert.equal(matchRequirement(r, req('Go')).grade, 'missing');
});

test('grades: bullet is proven, project tech is mentioned, skills only is listed, absent is missing', () => {
  const r = sample();
  assert.equal(matchRequirement(r, req('Playwright')).grade, 'proven');
  assert.equal(matchRequirement(r, req('Gemini API')).grade, 'mentioned');
  assert.equal(matchRequirement(r, req('Node.js')).grade, 'listed');
  assert.equal(matchRequirement(r, req('Docker')).grade, 'missing');
});

test('every hit carries a real proof text that exists in the resume', () => {
  const r = sample();
  const all = JSON.stringify(r);
  for (const e of matchAll(r, [req('React'), req('Supabase'), req('LLM'), req('Playwright')])) {
    for (const h of e.hits) assert.ok(all.includes(JSON.stringify(h.text).slice(1, -1)), h.text);
  }
});

test('one status per requirement and duplicates merge', () => {
  const merged = dedupeRequirements([
    req('LLM', 'nice', 'a'),
    req('LLMs', 'must', 'b'),
    req('large language models', 'nice', 'c'),
    req('LLM application development', 'must', 'd'),
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0]!.level, 'must');
  const ev = matchAll(sample(), merged);
  assert.equal(new Set(ev.map((e) => e.requirementId)).size, ev.length);
});

test('plural and singular both match', () => {
  const r: ResumeLike = { skills: [], experience: [{ bullets: ['Designed microservices at scale'] }], projects: [] };
  assert.equal(matchRequirement(r, req('microservice')).grade, 'proven');
});


test('"js" does not match inside Node.js, Next.js or React.js', () => {
  const r: ResumeLike = { skills: [], experience: [{ bullets: ['Built services with Node.js and Next.js.'] }], projects: [] };
  assert.equal(matchRequirement(r, req('JavaScript')).grade, 'missing');
  assert.equal(matchRequirement({ ...r, skills: ['JS'] }, req('JavaScript')).grade, 'listed');
});

test('dedupe merges a phrase requirement with a duplicate that is one of its aliases', () => {
  const merged = dedupeRequirements([
    { id: 'a', name: 'LLM application development', aliases: ['LLM'], level: 'must' },
    { id: 'b', name: 'LLMs', level: 'nice' },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.level, 'must');
});

test('a phrase requirement matched only through a loose alias is never proven', () => {
  const r: ResumeLike = { skills: ['Python'], experience: [{ bullets: ['Evaluated LLM reasoning accuracy.'] }], projects: [] };
  const ev = matchRequirement(r, { id: 'x', name: 'LLM application development', aliases: ['LLM'], level: 'must' });
  assert.equal(ev.grade, 'mentioned');
  assert.equal(ev.hits[0]!.weak, true);
  const exact: ResumeLike = { skills: [], experience: [{ bullets: ['Led LLM application development for support tooling.'] }], projects: [] };
  assert.equal(matchRequirement(exact, { id: 'x', name: 'LLM application development', aliases: ['LLM'], level: 'must' }).grade, 'proven');
});

test('hits are sorted so the strongest proof comes first', () => {
  const r: ResumeLike = { summary: 'React developer', skills: ['React'], experience: [{ bullets: ['Built a dashboard in React.'] }], projects: [] };
  const ev = matchRequirement(r, req('React'));
  assert.equal(ev.hits[0]!.where, 'bullet');
  assert.equal(ev.hits[ev.hits.length - 1]!.where, 'skills');
});

// ---------------- score ----------------

test('score is weighted and reproducible', () => {
  const reqs = [req('Playwright', 'must'), req('Docker', 'must'), req('Node.js', 'nice')];
  const s1 = scoreResume(sample(), reqs);
  const s2 = scoreEvidence(reqs, matchAll(sample(), reqs));
  assert.deepEqual(s1, s2);
  // earned = 2*1 + 2*0 + 1*0.4 = 2.4 ; possible = 5
  assert.equal(s1.score, Math.round((2.4 / 5) * 100));
});

test('empty requirement list scores 0 instead of crashing', () => {
  assert.equal(scoreResume(sample(), []).score, 0);
});

// ---------------- apply ----------------

function bulletIds() {
  return indexResume(sample()).experience[0]!.bullets.map((b) => b.id);
}

function rewrite(id: string, bulletId: string, before: string, after: string, status: Suggestion['status'] = 'accepted'): Suggestion {
  return { id, type: 'rewrite_bullet', bulletId, beforeText: before, afterText: after, status };
}

test('apply: rewrite changes only the target bullet and does not mutate inputs', () => {
  const snap = sample();
  const frozen = JSON.stringify(snap);
  const ids = bulletIds();
  const before = snap.experience[1 - 1]!.bullets[1]!;
  const s = rewrite('s1', ids[1]!, before, 'Built a Smart Floor Inventory app using React and Supabase for a distributor.');
  const res = applySuggestions(snap, [s]);
  assert.deepEqual(res.applied, ['s1']);
  assert.equal(res.resume.experience[0]!.bullets[1], s.type === 'rewrite_bullet' ? s.afterText : '');
  assert.equal(res.resume.experience[0]!.bullets[0], snap.experience[0]!.bullets[0]);
  assert.equal(JSON.stringify(snap), frozen);
  assert.deepEqual(res.resume.education, snap.education);
  assert.deepEqual(res.resume.basics, snap.basics);
});

test('apply: pending and rejected are ignored', () => {
  const ids = bulletIds();
  const snap = sample();
  const b = snap.experience[0]!.bullets[0]!;
  const res = applySuggestions(snap, [rewrite('p', ids[0]!, b, 'X', 'pending'), rewrite('r', ids[0]!, b, 'Y', 'rejected')]);
  assert.deepEqual(res.resume, snap);
  assert.deepEqual(res.skipped.map((s) => s.reason), ['not_accepted', 'not_accepted']);
});

test('apply: stale suggestion is skipped, never forced', () => {
  const ids = bulletIds();
  const snap = sample();
  const res = applySuggestions(snap, [rewrite('s', ids[0]!, 'text that is no longer there', 'New text')]);
  assert.deepEqual(res.skipped, [{ id: 's', reason: 'stale' }]);
  assert.deepEqual(res.resume, snap);
});

test('apply: same suggestion twice changes nothing the second time', () => {
  const ids = bulletIds();
  const snap = sample();
  const s = rewrite('s', ids[0]!, snap.experience[0]!.bullets[0]!, 'Engineered 15+ custom web applications for clients abroad.');
  const once = applySuggestions(snap, [s]);
  const twice = applySuggestions(once.resume, [s]);
  assert.deepEqual(twice.resume, once.resume);
  assert.equal(twice.skipped[0]!.reason, 'already_applied');
  const both = applySuggestions(snap, [s, s]);
  assert.deepEqual(both.resume, once.resume);
});

test('apply: edited status uses the edited text', () => {
  const ids = bulletIds();
  const snap = sample();
  const s: Suggestion = { ...rewrite('e', ids[2]!, snap.experience[0]!.bullets[2]!, 'AI text'), status: 'edited', editedText: 'My own wording' };
  assert.equal(applySuggestions(snap, [s]).resume.experience[0]!.bullets[2], 'My own wording');
});

test('apply: reorder still works when a bullet in the same list was rewritten in the same batch', () => {
  const idx = indexResume(sample());
  const ids = idx.experience[0]!.bullets.map((b) => b.id);
  const snap = sample();
  const rw = rewrite('rw', ids[0]!, snap.experience[0]!.bullets[0]!, 'Engineered and shipped 15+ custom web applications for clients.');
  const ro: Suggestion = { id: 'ro', type: 'reorder_bullets', itemId: idx.experience[0]!.id, order: [ids[2]!, ids[0]!, ids[1]!], status: 'accepted' };
  const res = applySuggestions(snap, [ro, rw]);
  assert.deepEqual(res.applied.sort(), ['ro', 'rw']);
  assert.equal(res.resume.experience[0]!.bullets[1], 'Engineered and shipped 15+ custom web applications for clients.');
  assert.match(res.resume.experience[0]!.bullets[0]!, /Playwright/);
});

test('apply: reorder items, skills and stale reorder', () => {
  const idx = indexResume(sample());
  const snap = sample();
  const items: Suggestion = { id: 'i', type: 'reorder_items', section: 'projects', order: [idx.projects[1]!.id, idx.projects[0]!.id], status: 'accepted' };
  const skills: Suggestion = { id: 'k', type: 'reorder_skills', order: [...snap.skills].reverse(), status: 'accepted' };
  const bad: Suggestion = { id: 'b', type: 'reorder_skills', order: ['only one'], status: 'accepted' };
  const res = applySuggestions(snap, [items, skills, bad]);
  assert.equal(res.resume.projects[0]!.name, 'Kalry');
  assert.equal(res.resume.skills[0], snap.skills[snap.skills.length - 1]);
  assert.deepEqual(res.skipped, [{ id: 'b', reason: 'stale' }]);
});

test('apply: summary rewrite', () => {
  const snap = sample();
  const s: Suggestion = {
    id: 'sum', type: 'rewrite_summary', beforeText: snap.summary!, afterText: 'Full-Stack Developer shipping web apps with React, TypeScript and Playwright.', status: 'accepted',
  };
  const res = applySuggestions(snap, [s]);
  assert.equal(res.resume.summary, s.type === 'rewrite_summary' ? s.afterText : '');
  assert.ok(res.changes[0]!.type === 'rewrite_summary');
});

test('ids stay stable when the same resume is indexed twice, even with duplicate bullets', () => {
  const r = sample();
  r.experience[0]!.bullets.push(r.experience[0]!.bullets[0]!);
  const a = indexResume(r).experience[0]!.bullets.map((b) => b.id);
  const b = indexResume(r).experience[0]!.bullets.map((x) => x.id);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, a.length);
});

test('applying safe suggestions never lowers the score and the summary reports newly proven terms', () => {
  const snap = sample();
  const reqs = [req('PostgreSQL'), req('Node.js'), req('Playwright')];
  const ids = bulletIds();
  const s = rewrite('s', ids[1]!, snap.experience[0]!.bullets[1]!, 'Built a Smart Floor Inventory app with React, Node.js and PostgreSQL.');
  const res = applySuggestions(snap, [s]);
  const sum = summarizeChange(snap, res.resume, reqs);
  assert.ok(sum.scoreAfter >= sum.scoreBefore);
  assert.deepEqual(sum.newlyProven.sort(), ['Node.js', 'PostgreSQL']);
});

// ---------------- diff ----------------

test('diffWords marks removed and added words only and rebuilds both texts', () => {
  const before = 'Built an app with React';
  const after = 'Built an app using React and TypeScript';
  const ops = diffWords(before, after);
  const rebuiltBefore = ops.filter((o) => o.op !== 'add').map((o) => o.text).join('');
  const rebuiltAfter = ops.filter((o) => o.op !== 'del').map((o) => o.text).join('');
  assert.equal(rebuiltBefore, before);
  assert.equal(rebuiltAfter, after);
  assert.ok(ops.some((o) => o.op === 'del' && o.text.includes('with')));
  assert.ok(ops.some((o) => o.op === 'add' && o.text.includes('using')));
  assert.deepEqual(diffWords('same text', 'same text'), [{ op: 'same', text: 'same text' }]);
});

// ---------------- guard ----------------

const guard = checkSuggestionFacts;

test('guard accepts a clean rewrite that surfaces a keyword already proven elsewhere', () => {
  const r = guard({
    before: 'Built a Smart Floor Inventory app with React and Supabase.',
    after: 'Built a Smart Floor Inventory app with React, Supabase and PostgreSQL.',
    allowedTerms: ['PostgreSQL'],
  });
  assert.deepEqual(r.reasons, []);
  assert.ok(r.ok);
});

test('guard rejects an invented number', () => {
  const r = guard({ before: 'Improved page load time.', after: 'Improved page load time by 40%.' });
  assert.ok(r.reasons.includes('new_number'));
});

test('guard allows a number that is in the original or in confirmed facts', () => {
  assert.ok(guard({ before: 'Deployed 15+ apps for clients.', after: 'Deployed 15+ client apps.' }).ok);
  assert.ok(guard({ before: 'Improved page load time across the client websites.', after: 'Improved page load time across the client websites by about 40%.', extraFacts: ['load time dropped about 40%'] }).ok);
});

test('guard rejects a tool that is not proven for the item', () => {
  const r = guard({ before: 'Built an inventory app.', after: 'Built an inventory app with Docker.' });
  assert.ok(r.reasons.includes('new_tool'));
});

test('guard rejects stronger ownership (helped to led)', () => {
  const r = guard({ before: 'Helped build the checkout flow for customers.', after: 'Led the checkout flow for customers.' });
  assert.ok(r.reasons.includes('stronger_ownership'));
});

test('guard rejects markdown, no-ops, empty and big length changes', () => {
  assert.ok(guard({ before: 'Built an app.', after: 'Built an **app**.' }).reasons.includes('markdown'));
  assert.ok(guard({ before: 'Built an app.', after: 'Built an app.' }).reasons.includes('no_change'));
  assert.ok(guard({ before: 'Built an app.', after: '  ' }).reasons.includes('empty'));
  assert.ok(guard({ before: 'Built an app for a client in Dubai.', after: 'Built an app.' }).reasons.includes('length_out_of_range'));
});

test('guard caps new keywords per bullet', () => {
  const r = guard({
    before: 'Built a web application for a distributor with a dashboard.',
    after: 'Built a web application for a distributor with React, TypeScript and PostgreSQL.',
    allowedTerms: ['React', 'TypeScript', 'PostgreSQL'],
    maxRatio: 1.5,
  });
  assert.ok(r.reasons.includes('too_many_keywords'));
});

test('a generic label like "Databases" is shown by PostgreSQL or Supabase, with the tool named', () => {
  const r: ResumeLike = { skills: [], experience: [{ bullets: ['Designed schemas in PostgreSQL for the inventory app.'] }], projects: [] };
  const ev = matchRequirement(r, req('Databases'));
  assert.equal(ev.grade, 'proven');
  assert.equal(ev.hits[0]!.via, 'PostgreSQL');
  assert.equal(matchRequirement(r, req('Cloud platforms')).grade, 'missing');
  assert.equal(matchRequirement(r, req('Docker')).grade, 'missing');
});

test('PostgreSQL or MySQL in experience/projects counts as mentioned (never proven) for SQL, while NoSQL stays missing', () => {
  const withPgBullet: ResumeLike = {
    skills: [],
    experience: [{ bullets: ['Designed relational schemas in PostgreSQL for an inventory platform.'] }],
    projects: [],
  };
  const ev = matchRequirement(withPgBullet, req('SQL'));
  assert.equal(ev.grade, 'mentioned');
  assert.equal(ev.hits[0]!.via, 'PostgreSQL');
  assert.equal(ev.hits[0]!.weak, true);

  const withLiteralSql: ResumeLike = {
    skills: [],
    experience: [{ bullets: ['Wrote complex SQL queries for analytics reporting.'] }],
    projects: [],
  };
  assert.equal(matchRequirement(withLiteralSql, req('SQL')).grade, 'proven');

  const withNoSqlOnly: ResumeLike = {
    skills: [],
    experience: [{ bullets: ['Stored session documents in a NoSQL MongoDB store.'] }],
    projects: [],
  };
  assert.equal(matchRequirement(withNoSqlOnly, req('SQL')).grade, 'missing');
});

test('checkEnrichmentFacts accepts a clean bullet built from user words and tools', () => {
  const r = checkEnrichmentFacts({
    candidateLine: 'Built a task tracker API with JWT login and role-based access using Node.js and PostgreSQL.',
    sourceWords: 'i made a task tracker api with jwt login and role based access for my college team',
    allowedTools: ['Node.js', 'PostgreSQL'],
  });
  assert.deepEqual(r.reasons, []);
  assert.ok(r.ok);
});

test('checkEnrichmentFacts rejects invented numbers, tools, stronger ownership, weak openers, markdown, and long lines', () => {
  assert.ok(
    checkEnrichmentFacts({
      candidateLine: 'Built a task API used by 500 students.',
      sourceWords: 'built a task api for students',
    }).reasons.includes('new_number')
  );
  assert.ok(
    checkEnrichmentFacts({
      candidateLine: 'Deployed the API using Docker and Kubernetes.',
      sourceWords: 'deployed the api on a server',
      allowedTools: ['Node.js'],
    }).reasons.includes('new_tool')
  );
  assert.ok(
    checkEnrichmentFacts({
      candidateLine: 'Led the backend API design for the class project.',
      sourceWords: 'helped build the backend api for the class project',
    }).reasons.includes('stronger_ownership')
  );
  assert.ok(
    checkEnrichmentFacts({
      candidateLine: 'Worked on building the login page.',
      sourceWords: 'built the login page',
    }).reasons.includes('weak_opener')
  );
  assert.ok(
    checkEnrichmentFacts({
      candidateLine: 'Built the **login** page.',
      sourceWords: 'built the login page',
    }).reasons.includes('markdown')
  );
  assert.ok(
    checkEnrichmentFacts({
      candidateLine: 'Built '.padEnd(230, 'a'),
      sourceWords: 'built an app',
    }).reasons.includes('length_out_of_range')
  );
  assert.ok(
    checkEnrichmentFacts({
      candidateLine: 'Built the login page.',
      sourceWords: 'built the login page',
      originalBullet: 'Built the login page.',
    }).reasons.includes('no_change')
  );
  assert.ok(
    checkEnriched({
      candidateLine: 'Optimized distributed financial ledger throughput.',
      sourceWords: 'made a todo app',
    }).reasons.includes('ungrounded')
  );
});

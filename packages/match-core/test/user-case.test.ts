import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applySuggestions, checkTailoringTruth, checkTitleTruth, describeFit, groupGaps, indexResume,
  matchAll, matchRequirement, planTailoring, scoreEvidence, summarizeChange, triageSuggestions,
  type Suggestion,
} from '../src/index.ts';
import { requirements, resume } from '../scripts/user-case.ts';

const ev = () => matchAll(resume, requirements);
const grade = (id: string) => ev().find((e) => e.requirementId === id)!.grade;

test('Junior Cybersecurity Analyst: grades match what the resume really shows', () => {
  assert.equal(grade('script'), 'mentioned');   // Python in Startup Job Scout (any of Python or Bash)
  assert.equal(grade('auth'), 'mentioned');     // Supabase Auth, RLS permissions, role-based
  assert.equal(grade('websec'), 'mentioned');   // audited RLS permissions
  assert.equal(grade('git'), 'listed');         // Git only in the skills list
  for (const id of ['net', 'linux', 'windows', 'sec', 'tools', 'cli', 'owasp', 'siem', 'pentest', 'vuln', 'cert']) {
    assert.equal(grade(id), 'missing', id);
  }
});

test('the proof shown for authorization is the line that really mentions RLS permissions', () => {
  const e = matchRequirement(resume, requirements.find((r) => r.id === 'auth')!);
  assert.match(e.hits[0]!.text, /RLS permissions/);
  assert.equal(e.hits[0]!.weak, true);
  assert.deepEqual(e.hits[0]!.matched!.sort(), ['RLS', 'permissions']);
});

test('the fit is reported as weak and says so plainly', () => {
  assert.equal(scoreEvidence(requirements, ev()).score, 20);
  const fit = describeFit(resume, requirements);
  assert.equal(fit.band, 'weak');
  assert.ok(fit.mustCoverage < 40);
  assert.match(fit.headline, /cannot create experience/);
  assert.ok(fit.strengths.includes('Python or Bash scripting'));
  assert.ok(fit.missingMustHaves.includes('Linux'));
});

test('11 gaps become 3 questions', () => {
  const gaps = requirements.filter((r) => grade(r.id) === 'missing');
  assert.equal(gaps.length, 11);
  const groups = groupGaps(gaps);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map((g) => g.family).sort(), ['Linux, Windows and command line', 'Networking and security tools', 'Security knowledge and certificates']);
});

test('plan: only necessary, honest changes, never the headline, nothing invented', () => {
  const plan = planTailoring(resume, requirements);
  assert.ok(plan.suggestions.length >= 2 && plan.suggestions.length <= 4);
  // the one rewrite surfaces Python in the project that already lists it
  const rewrites = plan.suggestions.filter((s) => s.type === 'rewrite_bullet');
  assert.equal(rewrites.length, 1);
  assert.match((rewrites[0] as Extract<Suggestion, { type: 'rewrite_bullet' }>).afterText, /using Python\.$/);
  // no weak, related line is pushed above a strong opening line
  assert.ok(!plan.suggestions.some((s) => s.type === 'reorder_bullets'));
  // nothing mentions the target role or any tool the resume does not show
  const text = JSON.stringify(plan.suggestions);
  for (const bad of ['Cybersecurity Analyst', 'Linux', 'Wireshark', 'Nmap', 'Splunk', 'Burp']) assert.ok(!text.includes(bad), bad);
});

test('plan: every suggestion is safe, applying all adds no unsupported claim, and Python becomes proven', () => {
  const plan = planTailoring(resume, requirements);
  const triage = triageSuggestions(resume, plan.suggestions);
  assert.ok(triage.every((t) => t.verdict === 'safe'), JSON.stringify(triage.map((t) => [t.verdict, t.reasons])));
  const tailored = applySuggestions(resume, plan.suggestions.map((s) => ({ ...s, status: 'accepted' as const }))).resume;
  assert.equal(checkTailoringTruth(resume, tailored).filter((f) => f.severity === 'critical').length, 0);
  const sum = summarizeChange(resume, tailored, requirements);
  assert.deepEqual(sum.newlyProven, ['script']);
  assert.ok(sum.scoreAfter >= sum.scoreBefore);
  // jobs stay newest first, and no text outside the one rewritten line changed
  assert.deepEqual(tailored.experience.map((e) => e.company), resume.experience.map((e) => e.company));
  assert.deepEqual(tailored.experience, resume.experience);
});

test('plan: emphasis points at the exact words, including related wording', () => {
  const plan = planTailoring(resume, requirements);
  const all = Object.values(plan.emphasis).flat();
  assert.ok(all.includes('RLS') && all.includes('permissions'));
});

test('triage rejects the unsafe edits seen in the old output', () => {
  const idx = indexResume(resume);
  const summary: Suggestion = {
    id: 'sum', type: 'rewrite_summary', beforeText: resume.summary!,
    afterText: `${resume.summary!.replace(/\.$/, '')}, alongside hands-on experience in Git.`, status: 'pending',
  };
  const smart = idx.projects[0]!;
  const docker: Suggestion = {
    id: 'dk', type: 'rewrite_bullet', bulletId: smart.bullets[0]!.id, beforeText: resume.projects[0]!.bullets[0]!,
    afterText: `${resume.projects[0]!.bullets[0]!.replace(/\.$/, '')}, deployed with Docker.`, status: 'pending',
  };
  const t = triageSuggestions(resume, [summary, docker]);
  assert.equal(t[1]!.verdict, 'reject');            // Docker is not shown by that project
  assert.notEqual(t[0]!.verdict, 'safe');           // Git is only in the skills list, never in a job or project
});

test('headline checks: never the target role, never stuffed with tools', () => {
  const held = ['Full-Stack Developer', 'AI Evaluation Fellow'];
  const target = 'Junior Cybersecurity Analyst';
  assert.equal(checkTitleTruth('Full-Stack AI Engineer', target, held, target)[0]!.severity, 'critical');
  assert.ok(checkTitleTruth('Full-Stack AI Engineer', 'Software Developer · Git, PostgreSQL, Python', held, target).some((f) => f.code === 'title_stuffing'));
  assert.deepEqual(checkTitleTruth('Full-Stack AI Engineer', 'Full-Stack AI Engineer', held, target), []);
});

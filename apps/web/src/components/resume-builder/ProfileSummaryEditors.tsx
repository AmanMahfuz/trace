'use client';

import { useMemo, useState } from 'react';
import { formatShortUrlLabel, type ResumeDocument } from '@/lib/schemas';
import { Field, Textarea, TextInput } from '@/components/ui/FormControls';
import { isValidEmailFormat, isValidUrlFormat, toMatchCoreResume } from './sectionHelpers';
import { evaluateHeadline, suggestBridgeHeadline } from '@trace/match-core';

function buildHeadlineSuggestions(doc: ResumeDocument): string[] {
  const matchResume = toMatchCoreResume(doc);
  const bulletText = [
    ...doc.experience.flatMap((e) => e.bullets),
    ...doc.projects.flatMap((p) => [...p.bullets, ...p.tech]),
  ].join(' \n ');

  const candidates: string[] = [suggestBridgeHeadline(undefined, matchResume)];

  const hasFrontend = /\b(react|next\.?js|ui|interface|front[- ]?end|responsive|tailwind|css)\b/i.test(bulletText);
  const hasBackend = /\b(api|apis|rest|backend|fastapi|node\.?js|express|django|postgresql|mysql|mongodb|database|supabase|server|python)\b/i.test(bulletText);
  const hasAi = /\b(llm|gemini|ollama|ai[- ]powered|ai[- ]first|prompt|rag|evaluation)\b/i.test(bulletText);
  const hasMobile = /\b(react native|android|ios|mobile|flutter|expo)\b/i.test(bulletText);

  if (hasFrontend && hasBackend && hasAi) candidates.push('Full-Stack & AI Developer');
  if (hasFrontend && hasBackend) candidates.push('Full-Stack Developer');
  if (hasAi) candidates.push('Applied AI Developer');
  if (hasBackend) candidates.push('Backend Software Developer');
  if (hasFrontend) candidates.push('Frontend Developer');
  if (hasMobile) candidates.push('Mobile App Developer');

  for (const exp of doc.experience) {
    const role = exp.role.trim();
    if (role) candidates.push(role);
  }

  const edu = doc.education[0];
  if (doc.experience.length === 0 && edu?.degree.trim()) {
    const studentLabel = [edu.degree.trim(), edu.branch.trim(), 'Student']
      .filter(Boolean)
      .join(' ');
    candidates.push(studentLabel);
  }

  candidates.push('Software Developer');

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of candidates) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    if (evaluateHeadline(clean, matchResume).tier !== 'safe') continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 3) break;
  }
  return out;
}

export function ProfileEditor({
  doc,
  onChange,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
}) {
  const b = doc.basics;
  const [showSuggestions, setShowSuggestions] = useState(false);
  const headlineEval = useMemo(
    () => evaluateHeadline(b.title, toMatchCoreResume(doc)),
    [b.title, doc]
  );
  const headlineSuggestions = useMemo(() => buildHeadlineSuggestions(doc), [doc]);
  const updateBasics = (patch: Partial<ResumeDocument['basics']>) => {
    const nextBasics = { ...b, ...patch };
    const links = Array.from(
      new Set(
        [
          nextBasics.linkedin,
          nextBasics.github,
          nextBasics.portfolio,
          ...(nextBasics.otherLinks ?? []).map((o) => o.url),
        ]
          .map((u) => u.trim())
          .filter(Boolean)
      )
    );
    onChange({ ...doc, basics: { ...nextBasics, links } });
  };

  return (
    <div className="flex flex-col gap-space-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
        <Field label="Full name" required>
          <TextInput
            type="text"
            value={b.name}
            onChange={(e) => updateBasics({ name: e.target.value })}
            placeholder="Ananya Deshmukh"
          />
        </Field>

        <Field label="Professional title">
          <TextInput
            type="text"
            value={b.title}
            onChange={(e) => updateBasics({ title: e.target.value })}
            placeholder="Software Engineer"
          />
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSuggestions((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-primary/30 bg-primary-container/30 text-[11px] font-medium text-primary hover:bg-primary-container"
            >
              {showSuggestions ? 'Hide suggestions' : 'Suggest from my facts'}
            </button>
            {b.title.trim() && headlineEval.tier === 'safe' && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                ✓ Verified headline
              </span>
            )}
          </div>
          {showSuggestions && (
            <div className="mt-1.5 rounded-lg border border-outline bg-surface-subtle p-2 flex flex-col gap-1.5">
              <span className="text-[10.5px] text-muted">
                Based on your projects, experience &amp; education:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {headlineSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      updateBasics({ title: s });
                      setShowSuggestions(false);
                    }}
                    className="px-2.5 py-1 rounded-full bg-surface border border-primary/35 text-[11.5px] font-medium text-obsidian hover:bg-primary-container/40 hover:text-primary"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {b.title.trim() && headlineEval.tier === 'blocked' ? (
            <div className="mt-1 rounded border border-error/40 bg-error-container/50 px-2.5 py-1.5 text-[11.5px] text-on-error-container flex flex-wrap items-center justify-between gap-2">
              <span>
                Unproven in your projects/experience: {headlineEval.missingDomains.join(', ')}.
              </span>
              <button
                type="button"
                onClick={() => updateBasics({ title: headlineEval.suggestedBridge })}
                className="font-semibold underline shrink-0"
              >
                Use suggested: {headlineEval.suggestedBridge}
              </button>
            </div>
          ) : b.title.trim() && headlineEval.tier === 'bridge' ? (
            <div className="mt-1 rounded border border-warning/40 bg-warning-container/50 px-2.5 py-1.5 text-[11.5px] text-on-warning-container flex flex-wrap items-center justify-between gap-2">
              <span>{headlineEval.warnings[0]}</span>
              <button
                type="button"
                onClick={() => updateBasics({ title: headlineEval.suggestedBridge })}
                className="font-semibold underline shrink-0"
              >
                Use suggested: {headlineEval.suggestedBridge}
              </button>
            </div>
          ) : null}
        </Field>

        <Field
          label="Email"
          required
          error={!isValidEmailFormat(b.email) ? 'Check email format (example@domain.com).' : null}
        >
          <TextInput
            type="email"
            error={!isValidEmailFormat(b.email)}
            value={b.email}
            onChange={(e) => updateBasics({ email: e.target.value })}
            placeholder="name@example.com"
          />
        </Field>

        <Field label="Phone (with country code)" required>
          <TextInput
            type="text"
            value={b.phone}
            onChange={(e) => updateBasics({ phone: e.target.value })}
            placeholder="+91 98765 43210"
          />
        </Field>

        <Field label="City, state, country" className="sm:col-span-2">
          <TextInput
            type="text"
            value={b.location}
            onChange={(e) => updateBasics({ location: e.target.value })}
            placeholder="Bengaluru, Karnataka, India"
          />
        </Field>
      </div>

      <div className="pt-space-3 border-t border-outline flex flex-col gap-[12px]">
        <span className="font-mono text-mono-xs uppercase tracking-wider text-muted">
          Clickable Links (accepts URLs without https://)
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
          <Field
            label="LinkedIn"
            hint={
              b.linkedin
                ? isValidUrlFormat(b.linkedin)
                  ? `Prints: ${formatShortUrlLabel(b.linkedin)}`
                  : 'Check URL format'
                : undefined
            }
          >
            <TextInput
              type="text"
              value={b.linkedin}
              onChange={(e) => updateBasics({ linkedin: e.target.value })}
              placeholder="linkedin.com/in/username"
            />
          </Field>

          <Field
            label="GitHub"
            hint={
              b.github
                ? isValidUrlFormat(b.github)
                  ? `Prints: ${formatShortUrlLabel(b.github)}`
                  : 'Check URL format'
                : undefined
            }
          >
            <TextInput
              type="text"
              value={b.github}
              onChange={(e) => updateBasics({ github: e.target.value })}
              placeholder="github.com/username"
            />
          </Field>

          <Field
            label="Portfolio"
            hint={
              b.portfolio
                ? isValidUrlFormat(b.portfolio)
                  ? `Prints: ${formatShortUrlLabel(b.portfolio)}`
                  : 'Check URL format'
                : undefined
            }
          >
            <TextInput
              type="text"
              value={b.portfolio}
              onChange={(e) => updateBasics({ portfolio: e.target.value })}
              placeholder="yoursite.dev"
            />
          </Field>
        </div>

        {/* Repeatable Other Links */}
        <div className="flex flex-col gap-space-2">
          <div className="flex items-center justify-between">
            <span className="font-label text-caption-xs text-on-surface-variant">Other links</span>
            <button
              type="button"
              onClick={() =>
                updateBasics({
                  otherLinks: [...(b.otherLinks ?? []), { label: '', url: '' }],
                })
              }
              className="font-label text-label-sm text-primary hover:underline"
            >
              + Add link
            </button>
          </div>
          {(b.otherLinks ?? []).map((link, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-space-2 items-center">
              <TextInput
                type="text"
                placeholder="Label (e.g. LeetCode)"
                value={link.label}
                onChange={(e) =>
                  updateBasics({
                    otherLinks: b.otherLinks.map((item, i) =>
                      i === idx ? { ...item, label: e.target.value } : item
                    ),
                  })
                }
                containerClassName="sm:col-span-4"
                className="sm:col-span-4"
              />
              <TextInput
                type="text"
                placeholder="URL (e.g. leetcode.com/u/name)"
                value={link.url}
                onChange={(e) =>
                  updateBasics({
                    otherLinks: b.otherLinks.map((item, i) =>
                      i === idx ? { ...item, url: e.target.value } : item
                    ),
                  })
                }
                containerClassName="sm:col-span-7"
                className="sm:col-span-7"
              />
              <button
                type="button"
                aria-label="Remove link"
                onClick={() =>
                  updateBasics({
                    otherLinks: b.otherLinks.filter((_, i) => i !== idx),
                  })
                }
                className="sm:col-span-1 h-8 rounded border border-outline text-muted hover:text-error"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SummaryEditor({
  doc,
  onChange,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
}) {
  const [aiLoading, setAiLoading] = useState<'write' | 'improve' | 'shorten' | null>(null);
  const [proposed, setProposed] = useState<string | null>(null);
  const [aiErr, setAiErr] = useState<string | null>(null);

  const charCount = doc.summary.trim().length;

  const handleWriteForMe = () => {
    setAiErr(null);
    const facts: string[] = [];
    const role = doc.basics.title || doc.experience[0]?.role || 'Software Engineer';
    const topEdu = doc.education[0];
    const topSkills = doc.skills.slice(0, 5);
    const topProj = doc.projects[0];
    if (topEdu?.degree) {
      const isPursuing =
        Boolean(topEdu.pursuing) || /\b(present|expected|ongoing|current)\b/i.test(topEdu.dates || '');
      const degreeText = [topEdu.degree, topEdu.branch].filter(Boolean).join(' in ');
      const instText = topEdu.institution ? ` at ${topEdu.institution}` : '';
      facts.push(
        isPursuing
          ? `${role} pursuing ${degreeText}${instText}.`
          : `${role} with a ${degreeText}${instText}.`
      );
    } else {
      facts.push(`${role} focused on building reliable, measurable software.`);
    }
    if (topSkills.length > 0) {
      facts.push(`Experienced with ${topSkills.join(', ')}.`);
    }
    if (doc.experience[0]?.company) {
      facts.push(
        `Previously ${doc.experience[0].role || 'worked'} at ${doc.experience[0].company}.`
      );
    } else if (topProj?.name) {
      facts.push(`Built ${topProj.name}${topProj.tech.length ? ` using ${topProj.tech.slice(0, 3).join(', ')}` : ''}.`);
    }
    setProposed(facts.join(' '));
  };

  const handleRefineSummary = async (mode: 'improve' | 'shorten') => {
    if (doc.summary.trim().length < 20) {
      setAiErr('Write a short draft first, or click "Write for me" to generate one from your resume facts.');
      return;
    }
    setAiErr(null);
    setAiLoading(mode);
    try {
      const res = await fetch('/api/resumes/refine-bullet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: doc.summary.trim(),
          sectionType: 'summary',
          mode: mode === 'shorten' ? 'tighten' : 'action_impact',
          techStackContext: doc.skills.slice(0, 6),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        options?: Array<{ rewritten_text?: string }>;
        error?: string;
      };
      const rewritten = data.options?.[0]?.rewritten_text?.trim();
      if (!res.ok || !rewritten) {
        setAiErr(data.error || 'Could not refine summary right now.');
        return;
      }
      setProposed(rewritten);
    } catch {
      setAiErr('Network error while refining summary.');
    } finally {
      setAiLoading(null);
    }
  };

  return (
    <div className="flex flex-col gap-space-3">
      <div className="flex flex-wrap items-center justify-between gap-space-2">
        <span className="font-label text-label-sm text-obsidian">2–4 line professional summary</span>
        <span
          className={`font-mono text-mono-xs tabular-nums ${
            charCount >= 250 && charCount <= 450 ? 'text-success' : 'text-muted'
          }`}
        >
          {charCount} chars (suggested: 250–450)
        </span>
      </div>

      <Textarea
        rows={4}
        value={doc.summary}
        onChange={(e) => onChange({ ...doc, summary: e.target.value })}
        placeholder="Concise 2–4 line summary grounded strictly in your projects, experience, and skills..."
      />

      <div className="flex flex-wrap items-center gap-space-2">
        <button
          type="button"
          onClick={handleWriteForMe}
          className="h-8 px-space-3 rounded-full border border-primary/40 bg-primary-container/50 text-primary hover:bg-primary-container font-label text-caption-xs font-semibold"
        >
          Write for me (facts only)
        </button>
        <button
          type="button"
          disabled={aiLoading !== null}
          onClick={() => handleRefineSummary('improve')}
          className="h-8 px-space-3 rounded-full border border-outline bg-surface hover:bg-surface-hover font-label text-caption-xs text-obsidian disabled:opacity-50"
        >
          {aiLoading === 'improve' ? 'Improving…' : 'Improve'}
        </button>
        <button
          type="button"
          disabled={aiLoading !== null}
          onClick={() => handleRefineSummary('shorten')}
          className="h-8 px-space-3 rounded-full border border-outline bg-surface hover:bg-surface-hover font-label text-caption-xs text-obsidian disabled:opacity-50"
        >
          {aiLoading === 'shorten' ? 'Shortening…' : 'Shorten'}
        </button>
      </div>

      {aiErr && <p className="text-body-sm text-error">{aiErr}</p>}

      {proposed && (
        <div className="rounded-lg border border-primary/40 bg-surface-subtle p-space-3 flex flex-col gap-space-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-3">
            <div className="rounded bg-error-container/50 p-2.5">
              <div className="font-mono text-[10px] uppercase text-on-error-container mb-1">Current</div>
              <p className="text-body-sm text-on-surface-variant">{doc.summary || '(Empty)'}</p>
            </div>
            <div className="rounded bg-success-container/60 p-2.5">
              <div className="font-mono text-[10px] uppercase text-on-success-container mb-1">Proposed</div>
              <p className="text-body-sm text-obsidian">{proposed}</p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-space-2">
            <button
              type="button"
              onClick={() => setProposed(null)}
              className="h-8 px-space-3 rounded-full border border-outline bg-surface text-label-sm"
            >
              Reject
            </button>
            <button
              type="button"
              onClick={() => {
                onChange({ ...doc, summary: proposed });
                setProposed(null);
              }}
              className="h-8 px-space-4 rounded-full bg-primary text-on-primary text-label-sm font-semibold"
            >
              Accept
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

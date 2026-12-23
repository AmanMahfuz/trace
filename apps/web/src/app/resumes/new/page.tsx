'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Field, TextInput } from '@/components/ui/FormControls';
import { normalizeResume } from '@/lib/schemas';

export default function NewResumeBuilderPage() {
  const router = useRouter();
  const [title, setTitle] = useState('My Resume');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [headline, setHeadline] = useState('');
  const [degree, setDegree] = useState('');
  const [college, setCollege] = useState('');
  const [dates, setDates] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    setSaving(true);
    try {
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const doc = normalizeResume({
        basics: {
          name: fullName.trim(),
          title: headline.trim(),
          email: email.trim(),
        },
        education:
          degree.trim() || college.trim()
            ? [{ degree: degree.trim(), institution: college.trim(), dates: dates.trim() }]
            : [],
        skills,
        experience: [],
        projects: [],
        achievements: [],
      });

      const res = await fetch('/api/resumes/master', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || 'My Resume',
          content_json: doc,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        resume?: { id?: string };
        error?: string;
      };
      const newId = data.id ?? data.resume?.id;
      if (!res.ok || !newId) {
        setError(data.error || 'Could not create resume. Please try again.');
        setSaving(false);
        return;
      }
      router.push(`/resumes/${newId}`);
    } catch {
      setError('Network error while creating resume.');
      setSaving(false);
    }
  };

  return (
    <AppShell active="resume">
      <main className="flex-1 min-h-screen bg-surface-subtle px-space-4 sm:px-space-8 py-space-6 flex flex-col gap-space-5">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-4 pb-space-3 border-b border-outline">
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-mono-xs text-primary uppercase tracking-wider">
              RESUME STUDIO • START FROM SCRATCH
            </span>
            <h1 className="font-headline text-headline-lg text-obsidian tracking-tight">
              Create a blank resume
            </h1>
          </div>
          <Link
            href="/resumes"
            className="h-9 px-space-4 rounded-full border border-outline bg-surface hover:border-outline-strong font-label text-label-sm text-obsidian inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            ← Back to Resumes
          </Link>
        </header>

        <form
          onSubmit={handleCreate}
          className="max-w-2xl w-full bg-surface border border-outline rounded-lg p-space-6 flex flex-col gap-space-4"
        >
          {error && (
            <p className="rounded-md border border-error/40 bg-error-container px-3 py-2 text-[13px] text-on-error-container">
              {error}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Resume Label" htmlFor="new-resume-title">
              <TextInput
                id="new-resume-title"
                name="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Base Resume"
              />
            </Field>
            <Field label="Full Name *" htmlFor="new-resume-name">
              <TextInput
                id="new-resume-name"
                name="fullName"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
              />
            </Field>
            <Field label="Email" htmlFor="new-resume-email">
              <TextInput
                id="new-resume-email"
                name="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <Field label="Headline (optional)" htmlFor="new-resume-headline">
              <TextInput
                id="new-resume-headline"
                name="headline"
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Full-Stack Developer"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-outline">
            <Field label="Degree (optional)" htmlFor="new-resume-degree">
              <TextInput
                id="new-resume-degree"
                name="degree"
                type="text"
                value={degree}
                onChange={(e) => setDegree(e.target.value)}
                placeholder="e.g. B.Tech CS"
              />
            </Field>
            <Field label="College / University" htmlFor="new-resume-college">
              <TextInput
                id="new-resume-college"
                name="college"
                type="text"
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                placeholder="Institution name"
              />
            </Field>
            <Field label="Dates" htmlFor="new-resume-dates">
              <TextInput
                id="new-resume-dates"
                name="dates"
                type="text"
                value={dates}
                onChange={(e) => setDates(e.target.value)}
                placeholder="2021 – 2025"
              />
            </Field>
          </div>

          <Field label="Skills (comma-separated, optional)" htmlFor="new-resume-skills">
            <TextInput
              id="new-resume-skills"
              name="skills"
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="e.g. TypeScript, React, Python, PostgreSQL"
            />
          </Field>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-outline">
            <Link
              href="/onboarding?new=1"
              className="text-[13px] text-on-surface-variant hover:text-obsidian"
            >
              Upload PDF instead
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-space-5 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm font-semibold disabled:opacity-50"
            >
              {saving ? 'Creating…' : 'Create & Open Studio →'}
            </button>
          </div>
        </form>
      </main>
    </AppShell>
  );
}

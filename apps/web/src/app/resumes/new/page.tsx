'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { Textarea, TextInput } from '@/components/ui/FormControls';

const STEPS = ['Basics', 'Education', 'Projects', 'Experience', 'Skills'] as const;

export default function NewResumeBuilderPage() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('Aarav Sharma');
  const [email, setEmail] = useState('aarav@example.com');
  const [education, setEducation] = useState('B.Tech CS, NIT Trichy (2021–2025)');
  const [project, setProject] = useState('Campus Ride Share — Node.js & PostgreSQL REST API');
  const [experience, setExperience] = useState('Backend Intern, FinPay (Summer 2024)');
  const [skills, setSkills] = useState('Node.js, TypeScript, PostgreSQL, REST APIs');

  return (
    <AppShell active="resume">
      <main className="flex-1 min-h-screen bg-surface-subtle px-space-4 sm:px-space-8 py-space-6 flex flex-col gap-space-5">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-4 pb-space-3 border-b border-outline">
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-mono-xs text-primary uppercase tracking-wider">
              RESUME STUDIO • STEP {step + 1} OF {STEPS.length}
            </span>
            <h1 className="font-headline text-headline-lg text-obsidian tracking-tight">
              Build your Master Resume
            </h1>
          </div>
          <Link
            href="/jobs/new"
            className="h-9 px-space-4 rounded-full border border-outline bg-surface hover:border-outline-strong font-label text-label-sm text-obsidian inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            ← Back to New Job
          </Link>
        </header>

        <div className="max-w-3xl w-full bg-surface border border-outline flex flex-col divide-y divide-outline">
          {/* Hairline-divided Step Strip */}
          <div className="grid grid-cols-5 divide-x divide-outline bg-surface-subtle">
            {STEPS.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setStep(idx)}
                className={`py-space-3 px-space-2 font-label text-caption-xs transition-colors ${
                  idx === step
                    ? 'bg-primary-container text-on-primary-container font-semibold'
                    : 'text-muted hover:text-obsidian hover:bg-surface'
                }`}
              >
                <span className="font-mono mr-1">0{idx + 1}</span>
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>

          <div className="p-space-6 flex flex-col gap-space-4">
            <h2 className="font-title text-title-sm text-obsidian">{STEPS[step]}</h2>

            {step === 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
                <TextInput
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                />
                <TextInput
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                />
              </div>
            )}
            {step === 1 && (
              <TextInput
                type="text"
                value={education}
                onChange={(e) => setEducation(e.target.value)}
                placeholder="Degree, College, Years"
              />
            )}
            {step === 2 && (
              <Textarea
                rows={4}
                value={project}
                onChange={(e) => setProject(e.target.value)}
              />
            )}
            {step === 3 && (
              <Textarea
                rows={4}
                value={experience}
                onChange={(e) => setExperience(e.target.value)}
              />
            )}
            {step === 4 && (
              <TextInput
                type="text"
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
                placeholder="Comma-separated skills"
              />
            )}
          </div>

          <div className="p-space-5 bg-surface-subtle flex items-center justify-between">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="h-9 px-space-4 rounded-full border border-outline bg-surface text-obsidian font-label text-label-sm disabled:opacity-40"
            >
              Back
            </button>
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                className="h-9 px-space-5 rounded-full bg-obsidian text-on-obsidian hover:bg-primary font-label text-label-sm transition-colors"
              >
                Next →
              </button>
            ) : (
              <Link
                href="/jobs/new"
                className="h-9 px-space-5 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm inline-flex items-center transition-colors"
              >
                Save &amp; Return to New Job →
              </Link>
            )}
          </div>
        </div>
      </main>
    </AppShell>
  );
}

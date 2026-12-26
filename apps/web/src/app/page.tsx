'use client';

import Link from 'next/link';
import { useState } from 'react';

type StageStep = 1 | 2 | 3 | 4;

const WORKFLOW_STEPS: Array<{
  id: StageStep;
  num: string;
  title: string;
  description: string;
}> = [
  {
    id: 1,
    num: '01',
    title: 'Upload resume',
    description: 'Import your PDF or DOCX once to lock in your verified Master Resume baseline.',
  },
  {
    id: 2,
    num: '02',
    title: 'Understand gaps',
    description: 'Paste any job description to separate verified matches from true skill gaps.',
  },
  {
    id: 3,
    num: '03',
    title: 'Improve resume',
    description: 'Approve truthful bullet diffs side-by-side and export an ATS-clean A4 PDF.',
  },
  {
    id: 4,
    num: '04',
    title: 'Practise interview',
    description: 'Defend your exact resume claims live in voice or text with quote-backed scoring.',
  },
];

export default function HomePage() {
  const [activeStep, setActiveStep] = useState<StageStep>(1);

  return (
    <div className="min-h-screen bg-[#F7FAF8] text-[#181C1C] font-body antialiased">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#BDC9C6]">
        <div className="max-w-[1200px] mx-auto border-x border-[#EBEFED] px-5 sm:px-8 h-16 flex items-center justify-between gap-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-[#005C55] text-white inline-flex items-center justify-center font-display text-sm font-bold">
              T
            </span>
            <span className="font-display text-[20px] font-semibold tracking-tight text-[#181C1C]">
              Trace
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-8" aria-label="Primary">
            <a
              href="#problem"
              className="text-[14px] font-medium text-[#3E4947] hover:text-[#181C1C] transition-colors"
            >
              The Gap
            </a>
            <a
              href="#workflow"
              className="text-[14px] font-medium text-[#3E4947] hover:text-[#181C1C] transition-colors"
            >
              Workflow
            </a>
            <a
              href="#proof"
              className="text-[14px] font-medium text-[#3E4947] hover:text-[#181C1C] transition-colors"
            >
              Real Outputs
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="text-[14px] font-medium text-[#3E4947] hover:text-[#181C1C] px-3.5 py-2 rounded-lg hover:bg-[#F1F4F3] transition-colors"
            >
              Log in
            </Link>
            <Link
              href="/onboarding"
              className="inline-flex items-center gap-2 bg-[#005C55] text-white hover:bg-[#0F766E] rounded-lg px-4 py-2 text-[14px] font-medium transition-colors"
            >
              <span className="sm:hidden">Start</span>
              <span className="hidden sm:inline">Start Preparing</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Section 1: Asymmetric Editorial Split Hero */}
        <section className="bg-white border-b border-[#BDC9C6]">
          <div className="max-w-[1200px] mx-auto border-x border-[#EBEFED] grid grid-cols-1 lg:grid-cols-12">
            {/* Left Editorial Copy Column */}
            <div className="lg:col-span-6 px-6 py-8 sm:p-10 lg:p-12 flex flex-col justify-between gap-8">
              <div className="flex flex-col gap-5">
                <div className="inline-flex items-center gap-2 self-start px-3 py-1 rounded-full bg-[#E8F3F0] border border-[#005C55]/25">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#005C55]" />
                  <span className="font-mono text-[11px] text-[#003733] uppercase tracking-wider font-medium">
                    Fact-Locked Resume &amp; Interview Arena
                  </span>
                </div>

                <h1 className="font-display text-[32px] sm:text-[40px] lg:text-[44px] leading-[1.12] font-bold tracking-tight text-[#181C1C] text-balance">
                  A better resume gets attention.{' '}
                  <span className="text-[#005C55]">Proving your skills</span> gets you hired.
                </h1>

                <p className="text-[15px] sm:text-[16px] leading-[24px] text-[#3E4947] text-pretty max-w-prose">
                  Trace tailors your resume to any job description without fabricating a single claim—then drills you in an adaptive mock interview until you can defend every line.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href="/onboarding"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#005C55] text-white hover:bg-[#0F766E] rounded-lg px-5 py-2.5 text-[14px] font-medium transition-colors"
                  >
                    <span>Upload Resume &amp; Start</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </Link>
                  <a
                    href="#workflow"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white text-[#181C1C] border border-[#BDC9C6] hover:bg-[#F1F4F3] rounded-lg px-5 py-2.5 text-[14px] font-medium transition-colors"
                  >
                    <span>Inspect Workflow</span>
                  </a>
                </div>
              </div>

              {/* Micro Proof Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6 border-t border-[#EBEFED]">
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[20px] sm:text-[24px] font-semibold text-[#181C1C] tabular-nums">
                    0%
                  </span>
                  <span className="text-[12px] text-[#3E4947]">Fabricated skills</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[20px] sm:text-[24px] font-semibold text-[#181C1C] tabular-nums">
                    A4
                  </span>
                  <span className="text-[12px] text-[#3E4947]">ATS-clean PDF export</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-[20px] sm:text-[24px] font-semibold text-[#181C1C] tabular-nums">
                    1:1
                  </span>
                  <span className="text-[12px] text-[#3E4947]">Claim-to-drill link</span>
                </div>
              </div>
            </div>

            {/* Right Tactile Two-Layer Desk Stage */}
            <div className="lg:col-span-6 bg-[#F1F4F3] border-t lg:border-t-0 lg:border-l border-[#BDC9C6] px-6 py-8 sm:p-10 flex flex-col justify-center gap-4">
              {/* Layer 1: Physical A4 Resume Sheet */}
              <div className="bg-white border border-[#BDC9C6] rounded-xl shadow-paper p-5 sm:p-6 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-4 border-b border-[#EBEFED] pb-3.5">
                  <div className="flex flex-col gap-1">
                    <span className="font-display text-[15px] font-semibold text-[#181C1C] tracking-tight">
                      ANANYA DESHMUKH
                    </span>
                    <span className="font-mono text-[11px] text-[#3E4947]">
                      Full-Stack Engineer · Next.js · TypeScript · PostgreSQL
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#CCFBF1] text-[#115E59] font-mono text-[11px] tabular-nums shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E]" />
                    <span>84% ATS</span>
                  </span>
                </div>

                <div className="flex flex-col gap-2.5">
                  <span className="font-mono text-[11px] text-[#6E7977] uppercase tracking-wider">
                    Verified Project Claims
                  </span>
                  <div className="bg-[#E8F3F0] border-l-2 border-[#005C55] px-3.5 py-2.5 rounded-r-md">
                    <p className="text-[13px] text-[#003733]">
                      Engineered multi-tenant career platform with Next.js, TypeScript, and PostgreSQL Row-Level Security.
                    </p>
                  </div>
                  <p className="text-[13px] text-[#3E4947] px-3.5">
                    • Built live A4 PDF typesetting engine with deterministic ATS parser verification.
                  </p>
                </div>
              </div>

              {/* Layer 2: Floating Live Interview Probe */}
              <div className="bg-white border border-[#BDC9C6] rounded-xl shadow-popover p-5 sm:p-6 lg:ml-8 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-[#005C55]" aria-hidden="true">
                      graphic_eq
                    </span>
                    <span className="font-mono text-[11px] text-[#005C55] uppercase tracking-wider font-medium">
                      Live Voice Probe
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#3E4947] bg-[#F1F4F3] border border-[#BDC9C6] px-2.5 py-0.5 rounded-full">
                    Claim #1 · PostgreSQL RLS
                  </span>
                </div>

                <p className="text-[14px] text-[#181C1C] text-pretty leading-relaxed">
                  &ldquo;You listed PostgreSQL Row-Level Security—how did you prevent cross-tenant data leaks in your API?&rdquo;
                </p>

                <div className="flex items-center justify-between gap-4 pt-2.5 border-t border-[#EBEFED]">
                  <div className="flex items-center gap-1 h-5" aria-hidden="true">
                    <span className="w-1 h-3 bg-[#005C55] rounded-full wave-bar" />
                    <span className="w-1 h-5 bg-[#005C55] rounded-full wave-bar wave-bar-2" />
                    <span className="w-1 h-4 bg-[#005C55] rounded-full wave-bar wave-bar-3" />
                    <span className="w-1 h-5 bg-[#005C55] rounded-full wave-bar wave-bar-4" />
                    <span className="w-1 h-3 bg-[#005C55] rounded-full wave-bar wave-bar-5" />
                    <span className="w-1 h-4 bg-[#005C55] rounded-full wave-bar wave-bar-6" />
                    <span className="w-1 h-2 bg-[#BDC9C6] rounded-full" />
                    <span className="w-1 h-3 bg-[#BDC9C6] rounded-full" />
                  </div>
                  <span className="text-[12px] text-[#3E4947]">
                    Quote-backed rubric active
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: The Problem (Editorial Contrast Split) */}
        <section id="problem" className="bg-white border-b border-[#BDC9C6]">
          <div className="max-w-[1200px] mx-auto border-x border-[#EBEFED] grid grid-cols-1 lg:grid-cols-12">
            <div className="lg:col-span-5 px-6 py-8 sm:p-10 bg-[#F1F4F3] border-b lg:border-b-0 lg:border-r border-[#BDC9C6] flex flex-col gap-4">
              <span className="font-mono text-[11px] text-[#3E4947] uppercase tracking-wider">
                The Problem
              </span>
              <h2 className="font-display text-[24px] leading-[32px] font-semibold text-[#181C1C] text-balance">
                Applying is easy. Knowing why you&apos;re not progressing is hard.
              </h2>
              <p className="text-[14px] leading-[22px] text-[#3E4947] text-pretty">
                Most candidates get stuck between two broken loops: inflated resumes that fail technical screens, and generic practice that never tests their real projects.
              </p>
            </div>

            <div className="lg:col-span-7 divide-y divide-[#EBEFED] bg-white">
              <div className="px-6 py-7 sm:p-8 flex items-start gap-5">
                <span className="font-mono text-[13px] font-semibold text-[#005C55] tabular-nums pt-0.5">
                  01
                </span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="font-display text-[17px] font-semibold text-[#181C1C]">
                    Generic AI rewrites destroy trust
                  </h3>
                  <p className="text-[14px] leading-[22px] text-[#3E4947] text-pretty">
                    Blindly stuffing missing keywords onto your resume gets you rejected by technical reviewers—or exposed in the first 5 minutes of an interview.
                  </p>
                </div>
              </div>

              <div className="px-6 py-7 sm:p-8 flex items-start gap-5">
                <span className="font-mono text-[13px] font-semibold text-[#005C55] tabular-nums pt-0.5">
                  02
                </span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="font-display text-[17px] font-semibold text-[#181C1C]">
                    Blind interview prep wastes hours
                  </h3>
                  <p className="text-[14px] leading-[22px] text-[#3E4947] text-pretty">
                    Memorizing generic trivia doesn&apos;t prepare you when an engineer probes your own database schema, API security, or missing stack trade-offs.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Interactive 4-Step Pipeline (Left Rail + Right Live Stage) */}
        <section id="workflow" className="bg-white border-b border-[#BDC9C6]">
          <div className="max-w-[1200px] mx-auto border-x border-[#EBEFED]">
            <div className="px-6 py-8 sm:p-10 border-b border-[#EBEFED] flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="flex flex-col gap-2">
                <span className="font-mono text-[11px] text-[#005C55] uppercase tracking-wider font-semibold">
                  How Trace Works
                </span>
                <h2 className="font-display text-[22px] sm:text-[26px] leading-[1.25] font-semibold text-[#181C1C] text-balance">
                  Upload resume → Understand gaps → Improve resume → Practise interview.
                </h2>
              </div>
              <span className="text-[12px] text-[#3E4947] shrink-0">
                Select a stage to inspect the output
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left Step Rail */}
              <div
                className="lg:col-span-5 divide-y divide-[#EBEFED] border-b lg:border-b-0 lg:border-r border-[#BDC9C6] bg-white"
                role="tablist"
                aria-label="Trace workflow stages"
              >
                {WORKFLOW_STEPS.map((step) => {
                  const isSelected = activeStep === step.id;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setActiveStep(step.id)}
                      className={`w-full text-left px-6 py-5 sm:p-6 flex items-start gap-4 border-l-2 transition-colors ${
                        isSelected
                          ? 'bg-[#E8F3F0] border-[#005C55]'
                          : 'hover:bg-[#F7FAF8] border-transparent'
                      }`}
                    >
                      <span
                        className={`font-mono text-[13px] tabular-nums pt-0.5 ${
                          isSelected ? 'text-[#005C55] font-semibold' : 'text-[#6E7977]'
                        }`}
                      >
                        {step.num}
                      </span>
                      <div className="flex flex-col gap-1">
                        <span className="font-display text-[15px] font-semibold text-[#181C1C]">
                          {step.title}
                        </span>
                        <span className="text-[13px] text-[#3E4947] leading-[19px]">
                          {step.description}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Live Artifact Stage */}
              <div className="lg:col-span-7 bg-[#F1F4F3] px-6 py-8 sm:p-10 flex items-center justify-center">
                {activeStep === 1 && (
                  <div className="w-full bg-white border border-[#BDC9C6] rounded-xl shadow-paper p-6 flex flex-col gap-5">
                    <div className="flex items-center justify-between border-b border-[#EBEFED] pb-3.5">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[18px] text-[#005C55]" aria-hidden="true">
                          description
                        </span>
                        <span className="font-display text-[15px] font-semibold text-[#181C1C]">
                          Ananya_Master_2026.pdf
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#115E59] bg-[#CCFBF1] px-2.5 py-1 rounded-full">
                        Baseline Locked
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-4 flex flex-col gap-1">
                        <span className="font-mono text-[11px] text-[#3E4947] uppercase">
                          Verified Projects
                        </span>
                        <span className="font-display text-[18px] font-semibold text-[#181C1C] tabular-nums">
                          4 Projects · 14 Bullets
                        </span>
                      </div>
                      <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-4 flex flex-col gap-1">
                        <span className="font-mono text-[11px] text-[#3E4947] uppercase">
                          Core Stack
                        </span>
                        <span className="font-display text-[18px] font-semibold text-[#181C1C]">
                          Next.js, TS, Postgres
                        </span>
                      </div>
                    </div>
                    <p className="text-[13px] text-[#3E4947]">
                      Every tailored branch references this single source of truth—so no bullet can ever drift from your real engineering history.
                    </p>
                  </div>
                )}

                {activeStep === 2 && (
                  <div className="w-full bg-white border border-[#BDC9C6] rounded-xl shadow-paper p-6 flex flex-col gap-5">
                    <div className="flex items-center justify-between border-b border-[#EBEFED] pb-3.5">
                      <span className="font-display text-[15px] font-semibold text-[#181C1C]">
                        JD Alignment Audit · Full-Stack Engineer
                      </span>
                      <span className="font-mono text-[12px] font-semibold text-[#005C55] tabular-nums">
                        ATS Match: 58% → 84%
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-4 flex flex-col gap-3">
                        <span className="font-mono text-[11px] text-[#0F766E] uppercase font-medium">
                          Matched &amp; Verified (8)
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {['Next.js', 'TypeScript', 'PostgreSQL', 'RLS'].map((skill) => (
                            <span
                              key={skill}
                              className="px-2.5 py-1 rounded bg-[#CCFBF1] text-[#115E59] font-mono text-[11px]"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="bg-[#FEF3C7] border border-[#B45309]/30 rounded-lg p-4 flex flex-col gap-3">
                        <span className="font-mono text-[11px] text-[#78350F] uppercase font-medium">
                          True Gaps (2 — Never Invented)
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {['Docker', 'Redis'].map((skill) => (
                            <span
                              key={skill}
                              className="px-2.5 py-1 rounded bg-white border border-[#B45309]/30 text-[#78350F] font-mono text-[11px]"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeStep === 3 && (
                  <div className="w-full bg-white border border-[#BDC9C6] rounded-xl shadow-paper p-6 flex flex-col gap-4">
                    <div className="flex items-center justify-between border-b border-[#EBEFED] pb-3.5">
                      <span className="font-display text-[15px] font-semibold text-[#181C1C]">
                        Fact-Locked Bullet Diff
                      </span>
                      <span className="font-mono text-[11px] text-[#0F766E]">
                        Grounded in Master
                      </span>
                    </div>
                    <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-4 flex flex-col gap-2">
                      <span className="font-mono text-[12px] text-[#6E7977] line-through">
                        &ldquo;Built a web app using Next.js and Supabase to help students practice interviews.&rdquo;
                      </span>
                      <span className="text-[14px] font-medium text-[#181C1C]">
                        &ldquo;Engineered a full-stack career platform with Next.js, TypeScript, and Supabase PostgreSQL, implementing Row-Level Security and REST APIs.&rdquo;
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] text-[#3E4947]">
                        Ready for single-column A4 PDF export
                      </span>
                      <span className="font-mono text-[12px] text-[#005C55] font-medium">
                        Approved ✓
                      </span>
                    </div>
                  </div>
                )}

                {activeStep === 4 && (
                  <div className="w-full bg-white border border-[#BDC9C6] rounded-xl shadow-paper p-6 flex flex-col gap-4">
                    <div className="flex items-center justify-between border-b border-[#EBEFED] pb-3.5">
                      <span className="font-display text-[15px] font-semibold text-[#181C1C]">
                        Post-Interview Evidence Scorecard
                      </span>
                      <span className="font-mono text-[13px] font-semibold text-[#005C55] tabular-nums">
                        8.5 / 10
                      </span>
                    </div>
                    <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-4 flex flex-col gap-2">
                      <span className="font-mono text-[11px] text-[#6E7977] uppercase">
                        Verbatim Transcript Citation
                      </span>
                      <p className="text-[13px] text-[#181C1C] italic">
                        &ldquo;We enforced tenant isolation via Supabase RLS policies keyed to auth.uid() rather than filtering in application middleware.&rdquo;
                      </p>
                    </div>
                    <div className="flex items-center justify-between bg-[#FEF3C7] border border-[#B45309]/30 rounded-lg px-4 py-3">
                      <span className="text-[13px] font-medium text-[#78350F]">
                        Next Study Drill: Redis cache invalidation
                      </span>
                      <span className="font-mono text-[11px] text-[#78350F]">Gap Priority</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Bento Grid (Real Outputs & Differentiators) */}
        <section id="proof" className="bg-white border-b border-[#BDC9C6]">
          <div className="max-w-[1200px] mx-auto border-x border-[#EBEFED]">
            <div className="px-6 py-8 sm:p-10 border-b border-[#EBEFED] flex flex-col gap-2">
              <span className="font-mono text-[11px] text-[#3E4947] uppercase tracking-wider">
                What Makes Trace Different
              </span>
              <h2 className="font-display text-[24px] leading-[32px] font-semibold text-[#181C1C] text-balance">
                Honest improvements, job-specific branches, and evidence-based feedback.
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-px bg-[#EBEFED]">
              {/* Cell 1 */}
              <div className="lg:col-span-7 bg-white px-6 py-7 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-[#005C55]">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      verified_user
                    </span>
                    <span className="font-display text-[18px] font-semibold text-[#181C1C]">
                      Honest improvements
                    </span>
                  </div>
                  <p className="text-[14px] leading-[22px] text-[#3E4947] max-w-prose">
                    Every resume edit is fact-locked to your real projects. Missing skills are surfaced as transparent gaps, never quietly invented.
                  </p>
                </div>

                <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-4 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-[#6E7977] uppercase">Diff Preview</span>
                    <span className="font-mono text-[11px] text-[#0F766E]">100% Fact-Locked</span>
                  </div>
                  <p className="font-mono text-[12px] text-[#6E7977] line-through">
                    - Improved backend speed and added security.
                  </p>
                  <p className="text-[13px] text-[#181C1C]">
                    + Reduced p95 query latency by 42% using indexed PostgreSQL views and Row-Level Security.
                  </p>
                </div>
              </div>

              {/* Cell 2 */}
              <div className="lg:col-span-5 bg-white px-6 py-7 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-[#005C55]">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      account_tree
                    </span>
                    <span className="font-display text-[18px] font-semibold text-[#181C1C]">
                      Job-specific preparation
                    </span>
                  </div>
                  <p className="text-[14px] leading-[22px] text-[#3E4947]">
                    Each application gets an isolated branch and an interview syllabus built from that exact role&apos;s stack.
                  </p>
                </div>

                <div className="border border-[#BDC9C6] rounded-lg divide-y divide-[#EBEFED]">
                  <div className="px-4 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-medium text-[#181C1C]">Stripe · Frontend</span>
                    <span className="font-mono text-[12px] text-[#0F766E] tabular-nums">84% ATS</span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-medium text-[#181C1C]">Razorpay · SDE-1</span>
                    <span className="font-mono text-[12px] text-[#005C55] tabular-nums">79% ATS</span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between">
                    <span className="text-[13px] font-medium text-[#181C1C]">Atlassian · UI Eng</span>
                    <span className="font-mono text-[12px] text-[#0F766E] tabular-nums">88% ATS</span>
                  </div>
                </div>
              </div>

              {/* Cell 3 */}
              <div className="lg:col-span-5 bg-white px-6 py-7 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-[#005C55]">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      article
                    </span>
                    <span className="font-display text-[18px] font-semibold text-[#181C1C]">
                      Deterministic A4 PDF
                    </span>
                  </div>
                  <p className="text-[14px] leading-[22px] text-[#3E4947]">
                    Export crisp, single-column A4 PDFs with selectable text and zero layout drift across ATS parsers.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-3 flex flex-col gap-1">
                    <span className="font-mono text-[11px] text-[#6E7977]">Columns</span>
                    <span className="text-[13px] font-medium text-[#181C1C]">Single</span>
                  </div>
                  <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-3 flex flex-col gap-1">
                    <span className="font-mono text-[11px] text-[#6E7977]">Text</span>
                    <span className="text-[13px] font-medium text-[#181C1C]">Selectable</span>
                  </div>
                  <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-3 flex flex-col gap-1">
                    <span className="font-mono text-[11px] text-[#6E7977]">Format</span>
                    <span className="text-[13px] font-medium text-[#181C1C]">210×297</span>
                  </div>
                </div>
              </div>

              {/* Cell 4 */}
              <div className="lg:col-span-7 bg-white px-6 py-7 sm:p-8 flex flex-col justify-between gap-6">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-[#005C55]">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      fact_check
                    </span>
                    <span className="font-display text-[18px] font-semibold text-[#181C1C]">
                      Evidence-based feedback
                    </span>
                  </div>
                  <p className="text-[14px] leading-[22px] text-[#3E4947] max-w-prose">
                    Post-interview scorecards cite your verbatim transcript quotes alongside concrete study drills—never vague encouragement.
                  </p>
                </div>

                <div className="bg-[#F7FAF8] border border-[#BDC9C6] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex flex-col gap-1">
                    <span className="font-mono text-[11px] text-[#6E7977] uppercase">
                      Transcript Evidence
                    </span>
                    <span className="text-[13px] text-[#181C1C]">
                      &ldquo;Clear explanation of auth.uid() policy enforcement; missed Redis TTL trade-offs.&rdquo;
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[16px] font-semibold text-[#003733] tabular-nums bg-[#E8F3F0] px-3.5 py-2 rounded-lg">
                    8.5 / 10
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Final CTA */}
        <section className="bg-[#003733] text-white">
          <div className="max-w-[1200px] mx-auto border-x border-[#0F766E]/40 px-6 py-10 sm:p-12 flex flex-col md:flex-row md:items-center justify-between gap-8">
            <div className="flex flex-col gap-3 max-w-prose">
              <h2 className="font-display text-[28px] sm:text-[32px] leading-[1.2] font-bold text-white text-balance">
                Start preparing for your next opportunity.
              </h2>
              <p className="text-[15px] leading-[22px] text-[#A3FAEF] text-pretty">
                Upload your resume, see your real fit against any job description, and practice defending your work before the interview.
              </p>
            </div>

            <Link
              href="/onboarding"
              className="shrink-0 inline-flex items-center justify-center gap-2 bg-white text-[#003733] hover:bg-[#CCFBF1] rounded-lg px-6 py-3 text-[14px] font-semibold transition-colors"
            >
              <span>Upload Resume &amp; Start</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </Link>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-[#BDC9C6]">
        <div className="max-w-[1200px] mx-auto border-x border-[#EBEFED] px-6 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded bg-[#005C55] text-white inline-flex items-center justify-center font-display text-xs font-bold">
              T
            </span>
            <span className="font-display text-[15px] font-semibold text-[#181C1C]">Trace</span>
          </div>
          <span className="text-[12px] text-[#3E4947]">
            Honest resume tailoring &amp; adaptive interview prep.
          </span>
        </div>
      </footer>
    </div>
  );
}

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { SavedResumeOption } from '@/components/dashboard/AnalyzeJobModal';

const SAMPLE_JD = `Software Engineer (AI / Full-Stack) — Acme AI Labs (Bengaluru / Remote)
Batch: 2025 / 2026 B.Tech CSE, IT, or MCA graduates.
Eligibility: Minimum 7.5 CGPA (or 75%), 0 active backlogs.
Requirements:
- Strong hands-on experience with Next.js, TypeScript, and React.
- Relational database modeling with PostgreSQL and Row-Level Security.
- Experience integrating LLM APIs (structured JSON outputs, RAG, or tool calling).
- Bonus: Production Docker deployment or Kubernetes orchestration.`;

const SAMPLE_PDF_BYTES = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length 220 >> stream
BT /F1 11 Tf 72 720 Td (Aarav Menon - B.Tech CSE 2026 | CGPA: 8.4 | 0 Backlogs | Skills: Next.js, TypeScript, React, Python, PostgreSQL, Supabase, Tailwind CSS, Gemini API | Projects: Built Trace full-stack Next.js and PostgreSQL app with RLS.) Tj ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000512 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
580
%%EOF`;

type ProofTab = 'eligibility' | 'ats' | 'diffs' | 'arena';

export function LandingClient({
  isAuthenticated,
  credits,
  savedResumes,
}: {
  isAuthenticated: boolean;
  credits: number | null;
  savedResumes: SavedResumeOption[];
}) {
  const router = useRouter();
  const hasSaved = isAuthenticated && savedResumes.length > 0;

  // Hero Workbench State
  const [resumeMode, setResumeMode] = useState<'saved' | 'upload' | 'sample'>(
    hasSaved ? 'saved' : 'upload'
  );
  const [selectedSavedId, setSelectedSavedId] = useState<string>('auto');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [jobText, setJobText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Interactive Proof Strip State
  const [activeTab, setActiveTab] = useState<ProofTab>('eligibility');
  const [sampleDiffDecision, setSampleDiffDecision] = useState<'pending' | 'accepted' | 'rejected'>('pending');

  const handleLoadSampleResume = () => {
    setResumeMode('sample');
    setResumeFile(null);
    setError(null);
  };

  const handleAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!jobText.trim()) {
      setError('Paste a target job description or click "Load sample AI Engineer JD".');
      return;
    }

    if (resumeMode === 'upload' && !resumeFile) {
      setError('Upload a PDF/DOCX resume or click "Try sample fresher resume".');
      return;
    }

    // Logged-out visitor: stash payload for seamless post-auth handoff
    if (!isAuthenticated) {
      try {
        sessionStorage.setItem(
          'trace_pending_ingest',
          JSON.stringify({
            rawJd: jobText.trim(),
            useSampleResume: resumeMode === 'sample',
            fileName: resumeFile?.name ?? 'Aarav_Menon_2026_CSE.pdf',
          })
        );
      } catch {
        // Ignore storage quota issues
      }
      router.push('/login?next=/onboarding');
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('rawJd', jobText.trim());

      if (resumeMode === 'saved' && hasSaved) {
        formData.append('canonicalProfileId', selectedSavedId);
      } else if (resumeMode === 'upload' && resumeFile) {
        formData.append('resume', resumeFile);
      } else {
        formData.append(
          'resume',
          new File([SAMPLE_PDF_BYTES], 'Aarav_Menon_2026_CSE.pdf', {
            type: 'application/pdf',
          })
        );
      }

      const res = await fetch('/api/ingest', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to analyze job');

      router.push(`/prep/${data.applicationId}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-page text-content-primary antialiased">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface-raised/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-lg font-bold tracking-tight text-content-primary">
              trace
            </Link>
            <span className="hidden rounded-full border border-border-subtle bg-surface-sunken px-2.5 py-0.5 text-xs font-medium text-content-secondary sm:inline-block">
              Pre-Application Verification Engine
            </span>
          </div>

          <nav className="hidden items-center gap-6 text-xs font-medium text-content-secondary md:flex">
            <a href="#proof" className="hover:text-content-primary">
              Live Proof
            </a>
            <a href="#workflow" className="hover:text-content-primary">
              How It Works
            </a>
            <a href="#pledge" className="hover:text-content-primary">
              Trace Pledge
            </a>
            <a href="#pricing" className="hover:text-content-primary">
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            {isAuthenticated ? (
              <>
                <span className="rounded-full bg-surface-sunken px-2.5 py-1 text-xs font-semibold text-content-secondary">
                  {credits ?? 3} credits
                </span>
                <Link
                  href="/dashboard"
                  className="rounded-xl bg-action-primary px-4 py-2 text-xs font-semibold text-content-on-action transition hover:opacity-95"
                >
                  Dashboard →
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="rounded-xl px-3 py-2 text-xs font-medium text-content-secondary hover:bg-surface-sunken hover:text-content-primary"
                >
                  Sign in
                </Link>
                <Link
                  href="/login?next=/onboarding"
                  className="rounded-xl bg-action-primary px-4 py-2 text-xs font-semibold text-content-on-action transition hover:opacity-95"
                >
                  Get Started →
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main-content">
        {/* Hero Split Workbench */}
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 lg:pt-16">
          <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
            {/* Left Positioning Column (7 cols) */}
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface-raised px-3 py-1 text-xs font-semibold tracking-wide text-action-primary uppercase">
                Built for Software &amp; AI Freshers • Zero Fabricated Bullets
              </div>

              <h1 className="text-3xl font-bold tracking-tight text-content-primary sm:text-5xl sm:leading-tight">
                Stop getting filtered out—or exposed in interviews.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-content-secondary">
                Check campus and startup eligibility cutoffs, run an instant ATS format diagnostic, approve line-by-line bullet diffs grounded in your real work, and practice out loud before you apply.
              </p>

              {/* 3 Concrete Verification Pillars */}
              <div className="flex flex-wrap gap-2.5 pt-1">
                {[
                  'Grad Year, CGPA & Backlog Gate',
                  'Deterministic ATS Format Check',
                  'Git-Style Bullet Diffs',
                ].map((pill) => (
                  <span
                    key={pill}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-raised px-3 py-1.5 text-xs font-medium text-content-primary"
                  >
                    <span className="text-status-strong-content">✓</span>
                    {pill}
                  </span>
                ))}
              </div>

              {/* Dual-Track No-Resume Fork */}
              <div className="rounded-2xl border border-border-subtle bg-surface-raised p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-content-primary">
                      Don’t have a resume yet?
                    </p>
                    <p className="mt-0.5 text-xs text-content-secondary">
                      Build a single-column, selectable-text A4 PDF in 7 minutes with guided fact prompts.
                    </p>
                  </div>
                  <Link
                    href={isAuthenticated ? '/resumes/new' : '/login?next=/onboarding'}
                    className="shrink-0 rounded-xl border border-border-subtle bg-surface-sunken px-3.5 py-2 text-xs font-semibold text-content-primary transition hover:bg-surface-page"
                  >
                    Open ATS Resume Studio →
                  </Link>
                </div>
              </div>

              {/* 5-Stage Lifecycle Strip */}
              <div className="pt-2">
                <p className="text-xs font-semibold tracking-wider text-content-secondary uppercase">
                  Application Lifecycle
                </p>
                <div className="mt-2.5 grid grid-cols-5 gap-2 text-center">
                  {[
                    ['01', 'Analyze'],
                    ['02', 'Prep'],
                    ['03', 'Practice'],
                    ['04', 'Report'],
                    ['05', 'Outcome'],
                  ].map(([num, label]) => (
                    <div
                      key={num}
                      className="rounded-xl border border-border-subtle bg-surface-raised px-2 py-2.5"
                    >
                      <span className="block font-mono text-xs font-bold text-action-primary">
                        {num}
                      </span>
                      <span className="mt-0.5 block text-xs font-medium text-content-primary">
                        {label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Interactive "Paste to Package" Card (5 cols) */}
            <div className="rounded-2xl border border-border-subtle bg-surface-raised p-6 shadow-sm lg:col-span-5">
              <form onSubmit={handleAnalyzeSubmit} className="space-y-5">
                {/* STEP 01: Resume Input */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold tracking-wider text-action-primary uppercase">
                      Step 01 • Your Resume
                    </span>
                    <div className="flex items-center gap-2">
                      {hasSaved && (
                        <button
                          type="button"
                          onClick={() => setResumeMode('saved')}
                          className={`text-xs font-medium cursor-pointer ${
                            resumeMode === 'saved'
                              ? 'font-semibold text-action-primary underline'
                              : 'text-content-secondary hover:text-content-primary'
                          }`}
                        >
                          Saved ({savedResumes.length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleLoadSampleResume}
                        className="text-xs font-medium text-action-primary hover:underline cursor-pointer"
                      >
                        Try sample fresher resume
                      </button>
                    </div>
                  </div>

                  {resumeMode === 'saved' && hasSaved ? (
                    <div className="space-y-2">
                      <select
                        value={selectedSavedId}
                        onChange={(e) => setSelectedSavedId(e.target.value)}
                        className="w-full rounded-xl border border-border-subtle bg-surface-sunken px-3 py-2.5 text-xs font-medium text-content-primary focus:border-action-primary focus:outline-none"
                      >
                        <option value="auto">
                          Auto-pick highest ATS fit across {savedResumes.length} saved resumes
                        </option>
                        {savedResumes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title} ({r.skill_count} skills)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setResumeMode('upload')}
                        className="text-xs font-medium text-content-secondary hover:text-content-primary cursor-pointer"
                      >
                        Or upload a different PDF/DOCX →
                      </button>
                    </div>
                  ) : resumeMode === 'sample' ? (
                    <div className="flex items-center justify-between rounded-xl border border-border-subtle bg-surface-sunken px-3.5 py-2.5 text-xs">
                      <div>
                        <p className="font-semibold text-content-primary">
                          Aarav_Menon_2026_CSE.pdf (Sample)
                        </p>
                        <p className="text-xs text-content-secondary">
                          8.4 CGPA • 0 Backlogs • Next.js, TypeScript, PostgreSQL
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setResumeMode(hasSaved ? 'saved' : 'upload')}
                        className="text-xs font-medium text-content-secondary hover:text-content-primary cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <input
                      type="file"
                      accept=".pdf,.docx"
                      aria-label="Upload resume PDF or DOCX"
                      onChange={(e) => {
                        setResumeFile(e.target.files?.[0] ?? null);
                        setError(null);
                      }}
                      className="block w-full rounded-xl border border-dashed border-border-subtle bg-surface-sunken p-2.5 text-xs text-content-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-action-primary file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-content-on-action"
                    />
                  )}
                </div>

                {/* STEP 02: Target Job Description */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="job-input"
                      className="text-xs font-bold tracking-wider text-action-primary uppercase"
                    >
                      Step 02 • The Job
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setJobText(SAMPLE_JD);
                        setError(null);
                      }}
                      className="text-xs font-medium text-action-primary hover:underline cursor-pointer"
                    >
                      Load sample AI Engineer JD
                    </button>
                  </div>

                  <textarea
                    id="job-input"
                    rows={5}
                    value={jobText}
                    onChange={(e) => setJobText(e.target.value)}
                    placeholder="Paste the job link or the description..."
                    className="w-full rounded-xl border border-border-subtle bg-surface-page p-3 text-xs leading-relaxed text-content-primary focus:border-action-primary focus:outline-none"
                  />
                </div>

                {error && (
                  <p className="rounded-xl bg-surface-sunken px-3 py-2 text-xs font-medium text-status-risk-content">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full rounded-xl bg-action-primary px-5 py-3 text-sm font-semibold text-content-on-action transition hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? 'Analyzing Odds & Diffs...' : 'Analyze my odds →'}
                </button>

                <p className="text-center text-xs leading-relaxed text-content-secondary">
                  Your resume stays private. Delete it any time. By uploading, you agree to our{' '}
                  <Link href="/terms" className="underline">
                    Terms
                  </Link>{' '}
                  and{' '}
                  <Link href="/privacy" className="underline">
                    Privacy Policy
                  </Link>
                  .
                </p>
              </form>
            </div>
          </div>
        </section>

        {/* Interactive 4-Tab Live Product Proof (Merges Sample Diagnosis + Diagnostics) */}
        <section
          id="proof"
          className="border-y border-border-subtle bg-surface-raised py-16"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <p className="text-xs font-bold tracking-wider text-action-primary uppercase">
                Live Product Proof
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-content-primary sm:text-3xl">
                See what Trace catches before you apply.
              </h2>
            </div>

            {/* Tab Buttons */}
            <div className="mt-6 flex flex-wrap gap-2">
              {(
                [
                  ['eligibility', '1. Eligibility & Honest Odds'],
                  ['ats', '2. ATS Format & Metric Diagnostic'],
                  ['diffs', '3. Diff-Checked Bullet Tailoring'],
                  ['arena', '4. Grounded Voice Arena'],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                    activeTab === tabKey
                      ? 'bg-action-primary text-content-on-action'
                      : 'border border-border-subtle bg-surface-page text-content-secondary hover:text-content-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Tab Panels */}
            <div className="mt-6 rounded-2xl border border-border-subtle bg-surface-page p-6">
              {activeTab === 'eligibility' && (
                <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
                  <div className="space-y-3 md:col-span-7">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-surface-raised px-2.5 py-1 font-mono text-xs font-semibold text-content-secondary">
                        SPEC ID: TRC-20498
                      </span>
                      <span className="rounded-md bg-surface-raised px-2.5 py-1 text-xs font-semibold text-status-strong-content">
                        ✓ ELIGIBLE BY STATED CRITERIA
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-content-primary">
                      Role: Junior Backend &amp; AI Engineer
                    </h3>
                    <p className="text-xs leading-relaxed text-content-secondary">
                      Gate: 2026 Batch • 7.5+ CGPA • 0 Backlogs.{' '}
                      <strong className="text-content-primary">Framing Gap:</strong> Postgres → PostgreSQL (auto-rewritable).{' '}
                      <strong className="text-content-primary">True Gap:</strong> Kubernetes (never fabricated—flagged for interview prep).
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 md:col-span-5">
                    <div className="rounded-xl border border-border-subtle bg-surface-raised p-4">
                      <span className="text-xs font-semibold text-content-secondary uppercase">
                        Skill Coverage
                      </span>
                      <p className="mt-1 text-2xl font-bold text-content-primary">58 / 100</p>
                      <p className="mt-1 text-xs text-content-secondary">
                        Matches Python &amp; SQL; lacks production Docker.
                      </p>
                    </div>
                    <div className="rounded-xl border border-border-subtle bg-surface-raised p-4">
                      <span className="text-xs font-semibold text-content-secondary uppercase">
                        Level Fit
                      </span>
                      <p className="mt-1 text-2xl font-bold text-status-strong-content">90 / 100</p>
                      <p className="mt-1 text-xs text-content-secondary">
                        Matches 0–1 yr fresher criteria cleanly.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'ats' && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="rounded-xl border border-border-subtle bg-surface-raised p-4">
                    <span className="text-xs font-bold text-status-risk-content uppercase">
                      Critical • Sentence Length
                    </span>
                    <p className="mt-1 text-sm font-bold text-content-primary">
                      Sentence &gt; 24 words detected
                    </p>
                    <p className="mt-1.5 text-xs text-content-secondary">
                      Flags dense 32-word summary lines and suggests splitting into two crisp, scannable bullets.
                    </p>
                  </div>
                  <div className="rounded-xl border border-border-subtle bg-surface-raised p-4">
                    <span className="text-xs font-bold text-status-caution-content uppercase">
                      Warning • Metric Density
                    </span>
                    <p className="mt-1 text-sm font-bold text-content-primary">
                      1 of 3 target bullets quantified
                    </p>
                    <p className="mt-1.5 text-xs text-content-secondary">
                      Prompts for real latency, record count, or client scale without inventing fake percentages.
                    </p>
                  </div>
                  <div className="rounded-xl border border-border-subtle bg-surface-raised p-4">
                    <span className="text-xs font-bold text-status-strong-content uppercase">
                      Passed • Parser Geometry
                    </span>
                    <p className="mt-1 text-sm font-bold text-content-primary">
                      Single-column selectable A4 PDF
                    </p>
                    <p className="mt-1.5 text-xs text-content-secondary">
                      Zero multi-column tables or header traps; all 5 canonical sections extract in linear order.
                    </p>
                  </div>
                </div>
              )}

              {activeTab === 'diffs' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-content-primary">
                      projects[0].bullets[1] • Evidence Verified against Canonical Profile
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSampleDiffDecision('accepted')}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                          sampleDiffDecision === 'accepted'
                            ? 'bg-status-strong-mark text-content-on-action'
                            : 'border border-border-subtle bg-surface-raised text-content-primary'
                        }`}
                      >
                        ✓ Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => setSampleDiffDecision('rejected')}
                        className={`rounded-lg px-3 py-1 text-xs font-semibold cursor-pointer ${
                          sampleDiffDecision === 'rejected'
                            ? 'bg-status-risk-mark text-content-on-action'
                            : 'border border-border-subtle bg-surface-raised text-content-primary'
                        }`}
                      >
                        ✕ Reject
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-border-subtle bg-surface-raised p-4 text-xs">
                      <span className="font-mono text-xs font-semibold text-content-secondary">
                        - CANONICAL ORIGINAL
                      </span>
                      <p className="mt-1.5 leading-relaxed text-content-secondary">
                        Built a backend app with Postgres and user login rules.
                      </p>
                    </div>
                    <div className="rounded-xl border border-border-subtle bg-surface-raised p-4 text-xs">
                      <span className="font-mono text-xs font-semibold text-status-strong-content">
                        + PROPOSED FRAMING ({sampleDiffDecision.toUpperCase()})
                      </span>
                      <p className="mt-1.5 leading-relaxed text-content-primary">
                        Engineered a multi-tenant PostgreSQL schema enforced with Row-Level Security (RLS) policies for strict user data isolation.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'arena' && (
                <div className="space-y-3 text-xs">
                  <div className="rounded-xl border border-border-subtle bg-surface-raised p-4">
                    <span className="font-mono text-xs font-bold text-action-primary uppercase">
                      AI Technical Lead • Grounded Claim Probe
                    </span>
                    <p className="mt-1.5 text-sm font-medium text-content-primary">
                      “You listed PostgreSQL Row-Level Security on your project. Walk me through what happens if a policy omits a WITH CHECK clause during an INSERT.”
                    </p>
                  </div>
                  <p className="text-content-secondary">
                    Supports both live Gemini Voice sparring and zero-mic Text Mode fallback, scored against your locked resume snapshot.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* How Trace Works + Trace Pledge */}
        <section id="workflow" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-bold tracking-wider text-action-primary uppercase">
              How Trace Works
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-content-primary sm:text-3xl">
              A clear diagnosis at every stage.
            </h2>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
            {[
              [
                '01',
                'Read the job honestly',
                'Identifies phantom job postings, unstated minimum criteria, and ATS parsing traps before you invest time.',
              ],
              [
                '02',
                'Fix what is holding you back',
                'Line-by-line factual rewrites that pass strict fact-locking—no made-up experience or unverified tools.',
              ],
              [
                '03',
                'Practice out loud',
                'A 5-minute timed voice or text simulation with an interactive AI interviewer before you face the real panel.',
              ],
            ].map(([step, title, desc]) => (
              <div
                key={step}
                className="rounded-2xl border border-border-subtle bg-surface-raised p-6"
              >
                <span className="font-mono text-xs font-bold text-action-primary">{step}</span>
                <h3 className="mt-2 text-base font-bold text-content-primary">{title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-content-secondary">{desc}</p>
              </div>
            ))}
          </div>

          {/* The Trace Pledge */}
          <div
            id="pledge"
            className="mt-12 rounded-2xl border border-border-subtle bg-surface-raised p-6 sm:p-8"
          >
            <p className="text-xs font-bold tracking-wider text-action-primary uppercase">
              The Trace Pledge
            </p>
            <h3 className="mt-1 text-xl font-bold text-content-primary">
              Built for trust, not false hope.
            </h3>
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Integrity 01', 'Never invent your achievements or hallucinate credentials.'],
                ['Integrity 02', "Never show fake percentage probabilities (e.g. '87% chance of hire')."],
                ['Integrity 03', 'Never flag a job posting without explaining the specific evidence.'],
                ['Integrity 04', 'Never sell or share your resume with third-party recruiters.'],
              ].map(([tag, rule]) => (
                <div
                  key={tag}
                  className="rounded-xl border border-border-subtle bg-surface-page p-4"
                >
                  <span className="font-mono text-xs font-bold text-action-primary">
                    {tag}
                  </span>
                  <p className="mt-1.5 text-xs leading-relaxed text-content-primary">{rule}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section
          id="pricing"
          className="border-t border-border-subtle bg-surface-raised py-16"
        >
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <div className="text-center">
              <p className="text-xs font-bold tracking-wider text-action-primary uppercase">
                Pricing
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-tight text-content-primary sm:text-3xl">
                Start free. Pay only when you need more practice.
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="flex flex-col justify-between rounded-2xl border border-border-subtle bg-surface-page p-6">
                <div>
                  <span className="text-xs font-bold text-content-secondary uppercase">
                    Free Tier
                  </span>
                  <p className="mt-2 text-3xl font-bold text-content-primary">₹0</p>
                  <p className="mt-2 text-xs leading-relaxed text-content-secondary">
                    3 full job diagnostics per month: Eligibility check, ATS format audit, diff-checked tailoring, PDF export, and 3 practice credits.
                  </p>
                </div>
                <Link
                  href={isAuthenticated ? '/dashboard' : '/login?next=/onboarding'}
                  className="mt-6 block rounded-xl border border-border-subtle bg-surface-raised px-4 py-2.5 text-center text-xs font-semibold text-content-primary hover:bg-surface-sunken"
                >
                  Start Free →
                </Link>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-action-primary bg-surface-page p-6">
                <div>
                  <span className="text-xs font-bold text-action-primary uppercase">
                    Starter Pack
                  </span>
                  <p className="mt-2 text-3xl font-bold text-content-primary">
                    ₹49 <span className="text-sm font-normal text-content-secondary">/ 10 credits</span>
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-content-secondary">
                    One-time placement-season top-up for extra voice and text mock interviews—no recurring subscription trap.
                  </p>
                </div>
                <Link
                  href={isAuthenticated ? '/settings' : '/login?next=/onboarding'}
                  className="mt-6 block rounded-xl bg-action-primary px-4 py-2.5 text-center text-xs font-semibold text-content-on-action hover:opacity-95"
                >
                  Get Placement Pack →
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Single Footer */}
      <footer className="border-t border-border-subtle bg-surface-page py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-content-secondary sm:px-6">
          <span>© 2026 TRACE DIAGNOSTICS. ALL RIGHTS RESERVED.</span>
          <div className="flex items-center gap-5">
            <Link href="/privacy" className="hover:text-content-primary">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-content-primary">
              Terms
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

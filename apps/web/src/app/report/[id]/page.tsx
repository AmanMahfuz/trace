'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';

export default function ReportPage() {
  const params = useParams<{ id: string }>();
  const appId = params?.id || 'demo-app-1';
  const [view, setView] = useState<'report' | 'autopsy'>('report');

  return (
    <div className="min-h-screen flex flex-col bg-surface-subtle text-on-surface font-body">
      {/* Top Report Header Bar (56px, #FFFFFF) */}
      <header className="sticky top-0 z-30 w-full min-h-14 py-space-2 bg-surface border-b border-outline px-space-4 sm:px-space-6 flex flex-wrap items-center justify-between gap-space-4 shrink-0">
        <div className="flex items-center gap-space-3 shrink-0">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 font-label text-label-md text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Command Center</span>
          </Link>

          <div className="w-px h-5 bg-outline hidden sm:block" />

          <h1 className="font-headline text-headline-md text-on-surface">
            Career Intelligence Report
          </h1>

          <span className="hidden md:inline px-2.5 py-space-1 rounded-full bg-surface-subtle border border-outline font-mono text-mono-xs text-muted uppercase tracking-wider">
            STRICT SENIOR ENGINEER
          </span>
        </div>

        {/* Report / Rejection Autopsy Switcher */}
        <div
          role="tablist"
          aria-label="Report view"
          className="inline-flex items-center p-space-1 rounded-md bg-surface-desk border border-outline gap-space-1 shrink-0"
        >
          <button
            role="tab"
            type="button"
            aria-selected={view === 'report'}
            onClick={() => setView('report')}
            className={`px-space-3 py-space-1 rounded font-label text-label-sm transition-colors ${
              view === 'report'
                ? 'bg-surface text-on-surface'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Interview Report
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={view === 'autopsy'}
            onClick={() => setView('autopsy')}
            className={`px-space-3 py-space-1 rounded font-label text-label-sm transition-colors ${
              view === 'autopsy'
                ? 'bg-surface text-on-surface'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Rejection Autopsy
          </button>
        </div>

        <Link
          href={`/arena/${appId}/setup`}
          className="h-9 px-space-4 rounded-full bg-obsidian text-on-obsidian hover:bg-primary font-label text-label-sm inline-flex items-center gap-1.5 shrink-0 transition-colors duration-state-change"
        >
          <span>Retry Interview</span>
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            arrow_forward
          </span>
        </Link>
      </header>

      {view === 'report' ? (
        <main className="flex-1 w-full max-w-[1200px] mx-auto border-x border-outline bg-surface px-space-4 sm:px-space-8 py-space-6 sm:py-space-8 flex flex-col gap-space-6">
          {/* Verdict & Telemetry Strip (4-column hairline grid) */}
          <section
            aria-label="Session summary metrics"
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-px bg-outline border border-outline items-stretch"
          >
            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                Hiring Signal
              </span>
              <div className="flex items-center justify-between gap-space-2">
                <span className="font-headline text-headline-lg text-obsidian tabular-nums">
                  3.0 / 4.0
                </span>
                <span className="px-space-2 py-space-1 rounded-full bg-warning-container text-on-warning-container font-caption text-caption-xs">
                  Borderline
                </span>
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">
                Practice feedback (not a hiring prediction)
              </p>
            </div>

            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                Claim Defense
              </span>
              <span className="font-headline text-headline-lg text-obsidian tabular-nums">
                92% Grounded
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                2 / 2 resume bullets defended
              </p>
            </div>

            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                Technical Depth
              </span>
              <span className="font-headline text-headline-lg text-obsidian tabular-nums">
                2.5 / 4.0
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                Needs deeper indexing trade-offs
              </p>
            </div>

            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                True Gaps Surfaced
              </span>
              <span className="font-headline text-headline-lg text-warning tabular-nums">
                2 Concepts
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                ACID transactions &amp; query plans
              </p>
            </div>
          </section>

          {/* Main 2-Column Split */}
          <div className="grid grid-cols-1 lg:grid-cols-[62%_38%] gap-space-5 items-start">
            {/* Left Column: Quote-Backed Rubric Breakdown */}
            <section aria-label="Quote-backed rubric breakdown" className="flex flex-col gap-space-4">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-headline-md text-on-surface">
                  Quote-Backed Rubric Evidence
                </h2>
                <span className="font-mono text-mono-xs text-muted tabular-nums">
                  Evaluated Turns
                </span>
              </div>

              <article className="bg-surface rounded-lg border border-outline p-space-5 flex flex-col gap-space-3">
                <div className="flex items-center justify-between gap-space-2">
                  <span className="font-title text-title-sm text-on-surface">
                    01 / Claim Defense: Database &amp; API Ownership
                  </span>
                  <span className="px-2.5 py-space-1 rounded-full bg-success-container text-on-success-container font-mono text-mono-xs tabular-nums">
                    3.5 / 4 • Verified
                  </span>
                </div>

                <div className="rounded-md bg-surface-subtle border border-outline p-space-3 flex flex-col gap-space-1">
                  <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                    Verbatim Transcript Quote
                  </span>
                  <p className="font-body text-body-sm text-on-surface leading-relaxed text-pretty">
                    &ldquo;Used indexes on userId and added rate limiting on the REST API.&rdquo;
                  </p>
                </div>

                <p className="font-body text-body-sm text-on-surface-variant text-pretty">
                  <strong className="font-semibold text-on-surface">Evaluator Note:</strong> Clear
                  ownership of API endpoints; expand on composite indexing order.
                </p>
              </article>

              <article className="bg-surface rounded-lg border border-outline p-space-5 flex flex-col gap-space-3">
                <div className="flex items-center justify-between gap-space-2">
                  <span className="font-title text-title-sm text-on-surface">
                    02 / Weakest Answer &amp; Stronger Framing
                  </span>
                  <span className="px-2.5 py-space-1 rounded-full bg-warning-container text-on-warning-container font-mono text-mono-xs tabular-nums">
                    2.5 / 4 • Gap Probed
                  </span>
                </div>

                <div className="rounded-md bg-error-container p-space-3">
                  <p className="font-body text-body-sm text-on-error-container">
                    Weak: &ldquo;I just used PostgreSQL.&rdquo; — Missing why relational transactions mattered.
                  </p>
                </div>

                <div className="rounded-md bg-success-container p-space-3">
                  <p className="font-body text-body-sm text-on-success-container">
                    Stronger: Explain ACID transactions for state updates using your actual project.
                  </p>
                </div>
              </article>
            </section>

            {/* Right Column: Targeted Study Plan */}
            <aside aria-label="Targeted remediation plan" className="flex flex-col gap-space-4">
              <div className="bg-surface rounded-lg border border-outline p-space-5 flex flex-col gap-space-3">
                <h2 className="font-headline text-headline-md text-on-surface">
                  Targeted Study Plan
                </h2>

                <div className="flex flex-col gap-space-2">
                  <div className="rounded-md bg-surface-subtle border border-outline p-space-3 flex flex-col gap-space-1">
                    <div className="flex items-center justify-between gap-space-2">
                      <span className="font-title text-title-sm text-on-surface">
                        1. Composite Indexing for RLS
                      </span>
                      <span className="font-mono text-mono-xs text-primary tabular-nums">15m</span>
                    </div>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Order B-tree columns as (user_id, created_at) to avoid sequential scans.
                    </p>
                  </div>

                  <div className="rounded-md bg-surface-subtle border border-outline p-space-3 flex flex-col gap-space-1">
                    <div className="flex items-center justify-between gap-space-2">
                      <span className="font-title text-title-sm text-on-surface">
                        2. ACID Transaction Isolation
                      </span>
                      <span className="font-mono text-mono-xs text-primary tabular-nums">20m</span>
                    </div>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Explain row-level locks vs. optimistic concurrency on state transitions.
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-surface rounded-lg border border-primary/30 p-space-5 flex flex-col gap-space-3">
                <h3 className="font-title text-title-sm text-on-surface">
                  Close the Loop Before Applying
                </h3>
                <p className="font-body text-body-sm text-on-surface-variant text-pretty">
                  Revisit your tailored resume or run a focused drill on your flagged weak areas.
                </p>
                <div className="flex flex-wrap items-center gap-space-2">
                  <Link
                    href={`/prep/${appId}`}
                    className="h-9 px-space-4 rounded-full border border-outline-strong bg-surface hover:bg-surface-hover font-label text-label-sm text-on-surface inline-flex items-center"
                  >
                    Back to Job Prep
                  </Link>
                  <Link
                    href={`/arena/${appId}/setup`}
                    className="h-9 px-space-4 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm inline-flex items-center gap-space-1 transition-colors"
                  >
                    Drill Weak Areas →
                  </Link>
                </div>
              </div>
            </aside>
          </div>
        </main>
      ) : (
        <main className="flex-1 w-full max-w-[960px] mx-auto border-x border-outline bg-surface px-space-4 sm:px-space-8 py-space-6 sm:py-space-8 flex flex-col gap-space-5">
          <section className="bg-surface-subtle rounded-lg border border-error/30 p-space-5 flex flex-col sm:flex-row sm:items-center justify-between gap-space-4">
            <div className="flex flex-col gap-space-1">
              <span className="font-mono text-mono-xs text-error uppercase tracking-wider">
                REJECTION AUTOPSY
              </span>
              <h2 className="font-headline text-headline-md text-obsidian">
                Why this application was likely filtered
              </h2>
              <p className="font-body text-body-sm text-on-surface-subtle">
                Evidence-based diagnosis comparing your resume claims, JD gaps, and interview rubric.
              </p>
            </div>
            <Link
              href={`/prep/${appId}`}
              className="h-9 px-space-4 rounded-full bg-obsidian text-on-obsidian font-label text-label-sm inline-flex items-center shrink-0"
            >
              Fix in Job Prep →
            </Link>
          </section>
        </main>
      )}
    </div>
  );
}

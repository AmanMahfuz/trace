'use client';

import { useEffect, useMemo, useState } from 'react';

const KNOWN_TECH_TOKENS = [
  'TypeScript',
  'JavaScript',
  'React',
  'Next.js',
  'Node.js',
  'PostgreSQL',
  'REST APIs',
  'GraphQL',
  'Playwright',
  'Vitest',
  'Tailwind CSS',
  'Supabase',
  'Docker',
  'Redis',
  'CI/CD',
  'Python',
  'LLM',
  'AWS',
  'Git',
];

function extractPreviewTokens(rawJd: string): string[] {
  const lower = rawJd.toLowerCase();
  const found = KNOWN_TECH_TOKENS.filter((t) => lower.includes(t.toLowerCase()));
  if (found.length >= 4) return found.slice(0, 8);
  const fallback = ['TypeScript', 'React', 'Next.js', 'REST APIs', 'PostgreSQL', 'Vitest'];
  for (const item of fallback) {
    if (!found.includes(item)) found.push(item);
    if (found.length >= 6) break;
  }
  return found;
}

function extractPreviewLines(rawJd: string): string[] {
  const cleaned = rawJd
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-*]+/, '').trim())
    .filter((line) => line.length >= 18);
  if (cleaned.length >= 4) return cleaned.slice(0, 4).map((l) => l.slice(0, 92));
  const fallback = [
    'Scanning core technical requirements and stack signals',
    'Cross-checking Experience & Project bullets for proof',
    'Verifying Skills list and semantic equivalents',
    'Flagging unverified gaps with zero invented claims',
  ];
  return [...cleaned.slice(0, 4), ...fallback].slice(0, 4);
}

export function JdMatchAnimationCard({
  rawJd,
  resumeLabel,
}: {
  rawJd: string;
  resumeLabel: string;
}) {
  const tokens = useMemo(() => extractPreviewTokens(rawJd), [rawJd]);
  const previewLines = useMemo(() => extractPreviewLines(rawJd), [rawJd]);
  const [phase, setPhase] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [cycleKey, setCycleKey] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      setElapsedMs(elapsed);
      if (elapsed < 600) setPhase(0);
      else if (elapsed < 1600) setPhase(1);
      else if (elapsed < 2350) setPhase(2);
      else setPhase(3);
    }, 100);
    return () => window.clearInterval(timer);
  }, [cycleKey]);

  const progressPct =
    phase === 0 ? 14 : phase === 1 ? 42 : phase === 2 ? 72 : 94;
  const ringOffset = (113.1 * (1 - progressPct / 100)).toFixed(2);

  const statusText =
    phase === 0
      ? '1. Scanning job description...'
      : phase === 1
        ? '2. Extracting requirement chips...'
        : phase === 2
          ? '3. Matching chips to resume proof...'
          : '4. Fact-locking line-by-line diffs...';

  const handleReplay = () => {
    setShowSkeleton(false);
    setPhase(0);
    setElapsedMs(0);
    setCycleKey((k) => k + 1);
  };

  return (
    <div className="rounded-xl bg-white border border-[#BDC9C6] overflow-hidden flex flex-col relative">
      {/* Top Control Bar: Coverage Ring + Phase Status + Controls */}
      <div className="px-5 py-3 border-b border-[#BDC9C6] bg-[#F1F4F3] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 44 44" className="w-11 h-11 -rotate-90" aria-hidden="true">
              <circle cx="22" cy="22" r="18" fill="none" stroke="#E5E9E7" strokeWidth="4" />
              <circle
                cx="22"
                cy="22"
                r="18"
                fill="none"
                stroke="#005C55"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray="113.1"
                strokeDashoffset={ringOffset}
                style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.2, 0, 0, 1)' }}
              />
            </svg>
            <span className="absolute font-mono text-[11px] font-bold text-[#181C1C] tabular-nums">
              {progressPct}%
            </span>
          </div>

          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-[#181C1C]">
                Matching against {resumeLabel}
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-[#CCFBF1] text-[#115E59] font-mono text-[10px] font-bold tabular-nums">
                {(elapsedMs / 1000).toFixed(1)}s
              </span>
            </div>
            <span className="text-[12px] text-[#3E4947] flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#005C55] dot-pulse" aria-hidden="true" />
              <span>{statusText}</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSkeleton((v) => !v)}
            className="px-2.5 py-1 rounded border border-[#BDC9C6] bg-white text-[#3E4947] hover:text-[#181C1C] text-[11px] font-medium transition-colors"
          >
            {showSkeleton ? 'Show live' : 'Skeleton'}
          </button>
          <button
            type="button"
            onClick={handleReplay}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#005C55] text-white hover:bg-[#0F766E] text-[11px] font-medium transition-colors"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              replay
            </span>
            <span>Replay</span>
          </button>
        </div>
      </div>

      {/* Skeleton Shimmer Loading State */}
      {showSkeleton ? (
        <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-4 bg-[#F7FAF8]">
          <div className="md:col-span-5 flex flex-col gap-2">
            <div className="skeleton-bar h-5 w-28 rounded bg-[#EBEFED]" />
            <div className="skeleton-bar h-24 rounded bg-[#EBEFED]" />
            <div className="skeleton-bar h-20 rounded bg-[#EBEFED]" />
          </div>
          <div className="md:col-span-7 flex flex-col gap-2">
            <div className="skeleton-bar h-5 w-36 rounded bg-[#EBEFED]" />
            <div className="skeleton-bar h-48 rounded bg-[#EBEFED]" />
          </div>
        </div>
      ) : (
        /* Main Interactive Animation Stage */
        <div
          key={cycleKey}
          className="p-6 grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch bg-[#F7FAF8] relative"
        >
          {/* Left 5 Cols: JD Scan + Staggered Requirement Chips */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="relative rounded-lg bg-white border border-[#BDC9C6] p-3.5 overflow-hidden">
              <div className="jd-scan-line is-looping" aria-hidden="true" />
              <div className="relative z-10 flex flex-col gap-1.5 text-[11.5px] leading-snug text-[#3E4947]">
                <span className="text-[11px] font-semibold text-[#181C1C]">
                  Job Description Scan
                </span>
                {previewLines.map((line, idx) => (
                  <p
                    key={idx}
                    className={`rounded-sm px-1.5 py-0.5 transition-colors duration-200 truncate ${
                      phase >= 1 && idx <= phase ? 'bg-[#E8F3F0] text-[#003733]' : ''
                    }`}
                  >
                    • {line}
                  </p>
                ))}
              </div>
            </div>

            {/* Staggered Requirement Chips (grey pulse -> status color) */}
            <div className="flex flex-wrap gap-1.5">
              {tokens.map((token, idx) => {
                const isMatched = phase >= 2;
                const isProven = idx < Math.ceil(tokens.length * 0.6);
                const isListed = !isProven && idx < Math.ceil(tokens.length * 0.85);
                const chipClass = !isMatched
                  ? 'border-[#BDC9C6] bg-[#EBEFED] text-[#3E4947] is-pulsing'
                  : isProven
                    ? 'bg-[#CCFBF1] border-[#0F766E] text-[#115E59]'
                    : isListed
                      ? 'bg-[#FEF3C7] border-[#B45309] text-[#78350F]'
                      : 'bg-[#FFDADA] border-[#BA0035] text-[#68001A]';

                return (
                  <span
                    key={token}
                    style={{ animationDelay: `${idx * 60}ms` }}
                    className={`req-chip is-popped inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-mono text-[11px] ${chipClass}`}
                  >
                    {isMatched && (
                      <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                        {isProven ? 'check_circle' : isListed ? 'info' : 'close'}
                      </span>
                    )}
                    {token}
                  </span>
                );
              })}
            </div>

            {/* Fact Guard Summary Card */}
            <div className="rounded-lg bg-white border border-[#BDC9C6] p-3 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#181C1C]">Fact Guard</span>
                <span className="font-mono text-[10px] text-[#005C55] font-bold">
                  0 invented
                </span>
              </div>
              <p className="text-[11px] text-[#3E4947] leading-snug">
                Master resume stays isolated. Only verified bullets and proven skills are proposed.
              </p>
            </div>
          </div>

          {/* Right 7 Cols: Live Proof Preview + SVG Connector */}
          <div className="md:col-span-7 flex flex-col gap-2 relative">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#3E4947] uppercase tracking-wider">
                Live Proof Preview
              </span>
              <span className="text-[11px] text-[#3E4947]">
                {tokens.length} signals traced
              </span>
            </div>

            {/* Thin SVG Connector Line */}
            <svg
              className="hidden md:block absolute -left-5 top-10 w-6 h-24 pointer-events-none z-20"
              viewBox="0 0 24 96"
              aria-hidden="true"
            >
              <path
                className={`connector-path ${phase >= 2 ? 'is-drawn' : ''}`}
                d="M 0 18 C 12 18, 12 46, 24 46"
                fill="none"
                stroke="#005C55"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>

            <div className="rounded-lg bg-white border border-[#BDC9C6] p-4 flex flex-col gap-2.5 flex-1 text-[11.5px] leading-snug">
              <div className="border-b border-[#EBEFED] pb-2 flex items-center justify-between">
                <div>
                  <span className="font-display text-[15px] font-semibold text-[#181C1C]">
                    {resumeLabel}
                  </span>
                  <p className="text-[11px] text-[#3E4947]">
                    Isolated tailoring branch
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[#E8F3F0] text-[#003733] font-mono text-[10px] font-semibold">
                  {phase >= 3 ? 'Ready' : 'Checking'}
                </span>
              </div>

              <div
                className={`proof-target rounded-sm border border-transparent px-2.5 py-2 text-[#181C1C] ${
                  phase === 2 ? 'is-yellow-flash' : phase >= 3 ? 'is-green-flash' : ''
                }`}
              >
                <strong className="font-medium text-[#003733]">Proven in bullets:</strong>{' '}
                Cross-checking Experience and Project entries for verified impact evidence.
              </div>

              <div
                className={`proof-target rounded-sm border border-transparent px-2.5 py-2 text-[#181C1C] ${
                  phase === 2 ? 'bg-[#F1F4F3]' : ''
                }`}
              >
                <strong className="font-medium text-[#78350F]">Listed / needs proof:</strong>{' '}
                Identifying skills present in your skills list that can be strengthened truthfully.
              </div>

              <div className="proof-target rounded-sm border border-transparent px-2.5 py-2 text-[#181C1C]">
                <strong className="font-medium text-[#68001A]">Missing gaps:</strong>{' '}
                Kept out of your resume until you confirm real experience.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Status Footer */}
      <div className="px-5 py-2.5 border-t border-[#BDC9C6] bg-white flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#3E4947]">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[16px] text-[#005C55]" aria-hidden="true">
            verified_user
          </span>
          <span>Preparing interactive line-by-line review…</span>
        </div>
        <span className="font-mono text-[11px] text-[#005C55] font-medium">
          1-page A4 ATS layout
        </span>
      </div>
    </div>
  );
}

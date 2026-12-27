'use client';

import Link from 'next/link';
import { useState } from 'react';

export interface ReportTruthCheckItem {
  kind: string;
  label: string;
  detail: string;
}

export interface ReportResumeTarget {
  kind: 'project' | 'experience';
  index: number;
  label: string;
}

export interface ReportProbeVerdict {
  probe_id: string;
  kind?: string;
  target?: string;
  where?: string;
  verdict: 'defended' | 'partial' | 'failed' | 'not_asked';
  candidate_quote?: string;
  reason?: string;
}

interface ExtractedBullet {
  bullet: string;
  source_quote: string;
  suggested_section: 'project' | 'experience';
}

export interface ReportViewClientProps {
  applicationId: string;
  sessionId?: string | null;
  baseResumeId?: string | null;
  resumeTargets?: ReportResumeTarget[];
  evaluatedAtLabel?: string | null;
  resumeEditedSinceSession?: boolean;
  companyName: string;
  roleTitle: string;
  personaLabel: string;
  missingSkills: string[];
  matchedSkills: string[];
  truthChecks?: ReportTruthCheckItem[];
  transcript: Array<{ role: 'user' | 'interviewer'; text: string }>;
  evaluation: {
    overall_score?: number;
    claim_defense_score?: number;
    gap_handling_score?: number;
    verified_strengths?: string[];
    exposed_weaknesses?: string[];
    actionable_drills?: Array<{
      question_asked: string;
      critique: string;
      stronger_framing: string;
    }>;
    probe_verdicts?: ReportProbeVerdict[];
    answered_turns?: number;
    is_early_read?: boolean;
    claims_defended_count?: number;
    claims_evaluated_count?: number;
    evaluated_resume_updated_at?: string;
    recommendation?: string;
    strengths?: string[];
    gaps?: string[];
    summary?: string;
  } | null;
}

export function ReportViewClient({
  applicationId,
  sessionId = null,
  baseResumeId = null,
  resumeTargets = [],
  evaluatedAtLabel = null,
  resumeEditedSinceSession = false,
  companyName,
  roleTitle,
  personaLabel,
  missingSkills,
  matchedSkills,
  truthChecks = [],
  transcript,
  evaluation,
}: ReportViewClientProps) {
  const [view, setView] = useState<'report' | 'autopsy'>('report');
  const [extractingBullets, setExtractingBullets] = useState(false);
  const [extractedBullets, setExtractedBullets] = useState<ExtractedBullet[] | null>(null);
  const [extractRejectedCount, setExtractRejectedCount] = useState(0);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [selectedTargetByIdx, setSelectedTargetByIdx] = useState<Record<number, string>>({});
  const [applyingIdx, setApplyingIdx] = useState<number | null>(null);
  const [addedBullets, setAddedBullets] = useState<
    Record<number, { targetKind: 'project' | 'experience'; targetIndex: number; targetLabel: string }>
  >({});
  const [applyBulletError, setApplyBulletError] = useState<string | null>(null);

  const userTurns = transcript.filter((t) => t.role === 'user');
  const hasSession = transcript.length > 0;
  const overallScore =
    typeof evaluation?.overall_score === 'number' ? evaluation.overall_score : null;
  const answeredCount = evaluation?.answered_turns ?? userTurns.length;
  const isEarlyRead =
    hasSession && overallScore !== null && Boolean(evaluation?.is_early_read || answeredCount < 4);
  const evaluatedProbes = (evaluation?.probe_verdicts ?? []).filter(
    (p) => p.verdict !== 'not_asked'
  );
  const hasClaimCount =
    typeof evaluation?.claims_evaluated_count === 'number' &&
    evaluation.claims_evaluated_count > 0;

  const pickDefaultTargetKey = (suggestedSection: 'project' | 'experience'): string => {
    const match =
      resumeTargets.find((t) => t.kind === suggestedSection) ?? resumeTargets[0];
    return match ? `${match.kind}:${match.index}` : '';
  };

  const handleApplyExtractedBullet = async (
    item: ExtractedBullet,
    idx: number,
    action: 'add' | 'undo'
  ) => {
    if (!baseResumeId) return;
    setApplyBulletError(null);
    setApplyingIdx(idx);
    try {
      const existing = addedBullets[idx];
      let targetKind: 'project' | 'experience';
      let targetIndex: number;
      if (action === 'undo' && existing) {
        targetKind = existing.targetKind;
        targetIndex = existing.targetIndex;
      } else {
        const key = selectedTargetByIdx[idx] || pickDefaultTargetKey(item.suggested_section);
        const [k, iStr] = key.split(':');
        targetKind = k === 'experience' ? 'experience' : 'project';
        targetIndex = Number(iStr || 0);
      }

      const res = await fetch('/api/resumes/apply-bullet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeId: baseResumeId,
          targetKind,
          targetIndex,
          bullet: item.bullet,
          action,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        targetLabel?: string;
        error?: string;
      };
      if (!res.ok) {
        setApplyBulletError(data.error || `Could not update resume (HTTP ${res.status}).`);
        return;
      }
      if (action === 'add') {
        setAddedBullets((prev) => ({
          ...prev,
          [idx]: {
            targetKind,
            targetIndex,
            targetLabel: data.targetLabel || `${targetKind} #${targetIndex + 1}`,
          },
        }));
      } else {
        setAddedBullets((prev) => {
          const copy = { ...prev };
          delete copy[idx];
          return copy;
        });
      }
    } catch {
      setApplyBulletError('Network error while updating your resume. Please try again.');
    } finally {
      setApplyingIdx(null);
    }
  };

  const handleExtractBullets = async () => {
    if (!sessionId || extractingBullets) return;
    setExtractingBullets(true);
    setExtractError(null);
    try {
      const res = await fetch('/api/interview/extract-bullets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, applicationId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        bullets?: ExtractedBullet[];
        rejectedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setExtractError(data.error || `Failed to extract bullets (HTTP ${res.status}).`);
        return;
      }
      setExtractedBullets(Array.isArray(data.bullets) ? data.bullets : []);
      setExtractRejectedCount(typeof data.rejectedCount === 'number' ? data.rejectedCount : 0);
    } catch {
      setExtractError('Network error while extracting bullets. Please try again.');
    } finally {
      setExtractingBullets(false);
    }
  };

  const handleCopyBullet = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      window.setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden flex flex-col bg-surface-subtle text-on-surface font-body">
      <header className="sticky top-0 z-30 w-full min-h-14 py-space-2 bg-surface border-b border-outline px-space-4 sm:px-space-6 flex flex-wrap items-center justify-between gap-space-3 shrink-0">
        <div className="flex items-center gap-space-3 min-w-0 flex-1">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 font-label text-label-md text-on-surface-variant hover:text-on-surface shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Command Center</span>
          </Link>

          <div className="w-px h-5 bg-outline hidden sm:block shrink-0" />

          <h1 className="font-headline text-headline-md text-on-surface min-w-0 truncate">
            {roleTitle} · {companyName}
          </h1>

          <span className="hidden xl:inline px-2.5 py-space-1 rounded-full bg-surface-subtle border border-outline font-mono text-mono-xs text-muted uppercase tracking-wider shrink-0">
            {personaLabel}
          </span>
        </div>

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
          href={`/arena/${applicationId}/setup`}
          className="h-9 px-space-4 rounded-full bg-obsidian text-on-obsidian hover:bg-primary font-label text-label-sm inline-flex items-center gap-1.5 shrink-0 transition-colors duration-state-change"
        >
          <span>{hasSession ? 'Retry Interview' : 'Start Interview'}</span>
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            arrow_forward
          </span>
        </Link>
      </header>

      {view === 'report' ? (
        <main className="flex-1 w-full max-w-[1200px] mx-auto border-x border-outline bg-surface px-space-4 sm:px-space-8 py-space-6 sm:py-space-8 flex flex-col gap-space-6">
          <section
            aria-label="Session summary metrics"
            className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-px bg-outline border border-outline items-stretch"
          >
            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                  {hasClaimCount ? 'Claims Defended' : 'Session Status'}
                </span>
                {isEarlyRead && (
                  <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-mono text-[10px] font-semibold uppercase">
                    Early read
                  </span>
                )}
              </div>
              <span className="font-headline text-headline-lg text-obsidian tabular-nums">
                {hasClaimCount
                  ? `${evaluation!.claims_defended_count} / ${evaluation!.claims_evaluated_count}`
                  : overallScore !== null
                    ? `${Math.round(overallScore)} / 100`
                    : hasSession
                      ? `${userTurns.length} Turn${userTurns.length === 1 ? '' : 's'}`
                      : 'Not started'}
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                {overallScore !== null
                  ? `based on ${answeredCount} answer${answeredCount === 1 ? '' : 's'}${hasClaimCount ? ` · ${Math.round(overallScore)}% overall` : ''}`
                  : hasSession
                    ? 'Transcript recorded (in progress)'
                    : 'Complete a mock interview to generate a score'}
              </p>
            </div>

            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                JD Strengths
              </span>
              <span className="font-headline text-headline-lg text-obsidian tabular-nums">
                {matchedSkills.length}
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                {matchedSkills.slice(0, 3).join(', ') || 'See Prep page for details'}
              </p>
            </div>

            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                True Gaps
              </span>
              <span className="font-headline text-headline-lg text-warning tabular-nums">
                {missingSkills.length}
              </span>
              <p className="font-body text-body-sm text-on-surface-variant">
                {missingSkills.slice(0, 3).join(', ') || 'No major gaps flagged'}
              </p>
            </div>

            <div className="bg-surface p-space-5 flex flex-col justify-between gap-space-2 h-full">
              <span className="font-mono text-mono-xs text-muted uppercase tracking-wider">
                Next Step
              </span>
              <Link
                href={`/prep/${applicationId}`}
                className="font-title text-title-sm text-primary hover:underline"
              >
                Open Prep Studio →
              </Link>
              <p className="font-body text-body-sm text-on-surface-variant">
                Review tailored resume &amp; truth checks
              </p>
            </div>
          </section>

          {hasSession && resumeEditedSinceSession && (
            <div className="rounded-lg border border-warning/40 bg-warning-container/40 px-4 py-2.5 text-[12.5px] text-on-warning-container">
              Evaluated against the resume version from{' '}
              <strong>{evaluatedAtLabel || 'this session'}</strong>. Your resume has been edited since — run a new round to grade the updated claims.
            </div>
          )}

          {evaluatedProbes.length > 0 && (
            <section className="rounded-lg border border-outline bg-surface p-space-5 flex flex-col gap-space-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-title text-title-sm text-obsidian">
                  Probe-by-Probe Verdicts ({evaluatedProbes.length})
                </h2>
                <span className="font-mono text-mono-xs text-on-surface-variant">
                  Verified with verbatim quotes from your answers
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {evaluatedProbes.map((p) => {
                  const badgeStyle =
                    p.verdict === 'defended'
                      ? 'bg-success-container text-on-success-container'
                      : p.verdict === 'partial'
                        ? 'bg-warning-container text-on-warning-container'
                        : 'bg-error-container text-on-error-container';
                  return (
                    <article
                      key={p.probe_id}
                      className="rounded-md border border-outline bg-surface-subtle p-space-4 flex flex-col gap-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-mono-xs text-primary uppercase tracking-wider">
                          {p.target || p.probe_id}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold uppercase ${badgeStyle}`}
                        >
                          {p.verdict}
                        </span>
                      </div>
                      {p.where && (
                        <p className="text-[11.5px] text-on-surface-variant">{p.where}</p>
                      )}
                      {p.reason && (
                        <p className="text-[12.5px] text-obsidian leading-snug">{p.reason}</p>
                      )}
                      {p.candidate_quote && (
                        <p className="rounded border border-outline bg-surface px-2.5 py-1.5 font-mono text-[11px] text-on-surface-variant">
                          Candidate said: &ldquo;{p.candidate_quote}&rdquo;
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {truthChecks.length > 0 && (
            <section className="rounded-lg border border-outline bg-surface-subtle p-space-5 flex flex-col gap-space-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-title text-title-sm text-obsidian">
                  Truth Claims to Defend ({truthChecks.length})
                </h2>
                <Link
                  href={`/prep/${applicationId}`}
                  className="font-label text-label-sm text-primary hover:underline"
                >
                  Inspect in Prep Studio →
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {truthChecks.map((item, idx) => (
                  <div
                    key={`${item.kind}-${idx}`}
                    className="rounded-md border border-outline bg-surface p-space-3 flex flex-col gap-1"
                  >
                    <span className="font-mono text-mono-xs text-warning uppercase tracking-wider">
                      {item.kind} · {item.label}
                    </span>
                    <p className="font-body text-body-sm text-on-surface leading-snug">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {sessionId && userTurns.length >= 1 && (
            <section className="rounded-lg border border-outline bg-surface p-space-5 flex flex-col gap-space-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-title text-title-sm text-obsidian">
                    Turn Your Answers into Fact-Locked Resume Bullets
                  </h2>
                  <p className="font-body text-body-sm text-on-surface-variant mt-0.5">
                    Extracts plain-text bullets grounded word-for-word in what you said, checked by Trace&apos;s fact guard.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={extractingBullets}
                  onClick={() => void handleExtractBullets()}
                  className="h-9 px-space-4 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm disabled:opacity-50 shrink-0 transition-colors"
                >
                  {extractingBullets ? 'Extracting…' : 'Draft Fact-Locked Bullets'}
                </button>
              </div>

              {extractError && (
                <p
                  role="alert"
                  className="rounded-md border border-error/40 bg-error-container px-3 py-2 text-[12px] text-on-error-container"
                >
                  {extractError}
                </p>
              )}

              {extractedBullets && (
                <div className="flex flex-col gap-3">
                  {extractedBullets.length === 0 ? (
                    <p className="text-[13px] text-on-surface-variant">
                      No strictly grounded bullets could be verified from your answers yet.
                      {extractRejectedCount > 0
                        ? ` (${extractRejectedCount} draft${extractRejectedCount === 1 ? '' : 's'} blocked by fact guard.)`
                        : ''}
                    </p>
                  ) : (
                    <>
                      {applyBulletError && (
                        <p
                          role="alert"
                          className="rounded-md border border-error/40 bg-error-container px-3 py-2 text-[12px] text-on-error-container"
                        >
                          {applyBulletError}
                        </p>
                      )}
                      {extractedBullets.map((item, idx) => {
                        const addedInfo = addedBullets[idx];
                        const selectedKey =
                          selectedTargetByIdx[idx] || pickDefaultTargetKey(item.suggested_section);
                        return (
                          <div
                            key={`ext-${idx}`}
                            className="rounded-md border border-outline bg-surface-subtle p-space-4 flex flex-col gap-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="px-2 py-0.5 rounded-full bg-primary-container text-primary font-mono text-mono-xs uppercase">
                                {item.suggested_section}
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                {baseResumeId && resumeTargets.length > 0 ? (
                                  addedInfo ? (
                                    <button
                                      type="button"
                                      disabled={applyingIdx === idx}
                                      onClick={() => void handleApplyExtractedBullet(item, idx, 'undo')}
                                      className="px-3 py-1 rounded border border-outline bg-success-container text-on-success-container font-label text-label-sm disabled:opacity-50"
                                    >
                                      {applyingIdx === idx
                                        ? 'Undoing…'
                                        : `Added to ${addedInfo.targetLabel} · Undo`}
                                    </button>
                                  ) : (
                                    <>
                                      <select
                                        aria-label={`Target section for bullet ${idx + 1}`}
                                        value={selectedKey}
                                        onChange={(e) =>
                                          setSelectedTargetByIdx((prev) => ({
                                            ...prev,
                                            [idx]: e.target.value,
                                          }))
                                        }
                                        className="h-8 max-w-[200px] rounded border border-outline bg-surface px-2 text-[12px] text-obsidian"
                                      >
                                        {resumeTargets.map((t) => (
                                          <option
                                            key={`${t.kind}:${t.index}`}
                                            value={`${t.kind}:${t.index}`}
                                          >
                                            {t.label}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        disabled={applyingIdx === idx}
                                        onClick={() => void handleApplyExtractedBullet(item, idx, 'add')}
                                        className="h-8 px-3 rounded bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm disabled:opacity-50 transition-colors"
                                      >
                                        {applyingIdx === idx ? 'Adding…' : 'Add to this project'}
                                      </button>
                                    </>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyBullet(item.bullet, idx)}
                                    className="px-2.5 py-1 rounded border border-outline bg-surface hover:bg-surface-subtle font-label text-label-sm text-obsidian"
                                  >
                                    {copiedIdx === idx ? 'Copied' : 'Copy bullet'}
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="font-body text-body-sm text-obsidian font-medium">
                              {item.bullet}
                            </p>
                            <p className="font-mono text-mono-xs text-on-surface-variant">
                              Based on: &ldquo;{item.source_quote}&rdquo;
                            </p>
                          </div>
                        );
                      })}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-on-surface-variant">
                        <span>
                          {extractRejectedCount > 0
                            ? `${extractRejectedCount} ungrounded draft${extractRejectedCount === 1 ? '' : 's'} automatically rejected by fact guard.`
                            : 'All returned bullets passed verbatim quote & fact-guard checks.'}
                        </span>
                        <Link
                          href={baseResumeId ? `/resumes/${baseResumeId}` : `/prep/${applicationId}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {baseResumeId ? 'Open Base Resume Studio →' : 'Open Prep Studio →'}
                        </Link>
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          {!hasSession ? (
            <section className="rounded-lg border border-outline bg-surface-subtle p-space-8 text-center flex flex-col items-center gap-space-3">
              <h2 className="font-headline text-headline-md text-on-surface">
                No interview session recorded yet for {companyName}
              </h2>
              <p className="font-body text-body-md text-on-surface-variant max-w-prose">
                Start a mock interview grounded in your tailored resume and the {roleTitle} job description to populate transcript evidence and feedback here.
              </p>
              <Link
                href={`/arena/${applicationId}/setup`}
                className="h-10 px-space-5 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-sm inline-flex items-center gap-1.5"
              >
                Configure Mock Interview →
              </Link>
            </section>
          ) : (
            <div className="flex flex-col gap-space-6">
              {(evaluation?.claim_defense_score !== undefined ||
                evaluation?.gap_handling_score !== undefined ||
                (evaluation?.verified_strengths?.length ?? 0) > 0 ||
                (evaluation?.exposed_weaknesses?.length ?? 0) > 0) && (
                <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg border border-outline bg-surface p-space-5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h2 className="font-title text-title-sm text-obsidian">Verified Strengths</h2>
                      {typeof evaluation?.claim_defense_score === 'number' && (
                        <span className="font-mono text-mono-xs text-primary tabular-nums">
                          Claim defense: {Math.round(evaluation.claim_defense_score)}%
                        </span>
                      )}
                    </div>
                    <ul className="list-disc list-inside text-[13px] text-on-surface-variant space-y-1">
                      {(evaluation?.verified_strengths ?? []).map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-outline bg-surface p-space-5 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <h2 className="font-title text-title-sm text-obsidian">Exposed Weaknesses</h2>
                      {typeof evaluation?.gap_handling_score === 'number' && (
                        <span className="font-mono text-mono-xs text-warning tabular-nums">
                          Gap handling: {Math.round(evaluation.gap_handling_score)}%
                        </span>
                      )}
                    </div>
                    <ul className="list-disc list-inside text-[13px] text-on-surface-variant space-y-1">
                      {(evaluation?.exposed_weaknesses ?? []).map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </section>
              )}

              {(evaluation?.actionable_drills?.length ?? 0) > 0 && (
                <section className="flex flex-col gap-3">
                  <h2 className="font-headline text-headline-md text-on-surface">
                    Actionable Drills
                  </h2>
                  {evaluation!.actionable_drills!.map((d, i) => (
                    <article
                      key={i}
                      className="rounded-lg border border-outline bg-surface p-space-5 flex flex-col gap-2"
                    >
                      <p className="font-title text-title-sm text-obsidian">{d.question_asked}</p>
                      <p className="text-[13px] text-error">{d.critique}</p>
                      <p className="text-[13px] text-primary">
                        <strong>Stronger framing:</strong> {d.stronger_framing}
                      </p>
                    </article>
                  ))}
                </section>
              )}

              <section className="flex flex-col gap-space-4">
                <h2 className="font-headline text-headline-md text-on-surface">
                  Transcript Evidence
                </h2>
                {transcript.map((t, i) => (
                  <article
                    key={i}
                    className="bg-surface rounded-lg border border-outline p-space-5 flex flex-col gap-space-2"
                  >
                    <span className="font-mono text-mono-xs text-primary uppercase tracking-wider">
                      {t.role === 'user' ? 'YOUR ANSWER' : 'INTERVIEWER'}
                    </span>
                    <p className="font-body text-body-sm text-on-surface leading-relaxed">{t.text}</p>
                  </article>
                ))}
              </section>
            </div>
          )}
        </main>
      ) : (
        <main className="flex-1 w-full max-w-[1200px] mx-auto border-x border-outline bg-surface px-space-4 sm:px-space-8 py-space-6 sm:py-space-8 flex flex-col gap-space-5">
          <h2 className="font-headline text-headline-md text-on-surface">
            Gap Analysis &amp; Study Focus — {roleTitle}
          </h2>
          {missingSkills.length === 0 ? (
            <p className="font-body text-body-md text-on-surface-variant">
              No unresolved missing skills recorded for {companyName}.
            </p>
          ) : (
            <ul className="divide-y divide-outline border border-outline rounded-lg bg-surface">
              {missingSkills.map((skill) => (
                <li key={skill} className="p-space-4 flex items-center justify-between gap-space-3">
                  <span className="font-title text-title-sm text-obsidian">{skill}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-mono text-mono-xs">
                    Gap to address
                  </span>
                </li>
              ))}
            </ul>
          )}
        </main>
      )}
    </div>
  );
}

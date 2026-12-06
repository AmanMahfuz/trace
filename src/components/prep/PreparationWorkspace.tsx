'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  CompetencyStatus,
  PracticeStatus,
  PreparationDrill,
  PreparationPlan,
} from '@/lib/schemas/ingest';
import {
  buildPrepPatchPayload,
  computePrepOverviewStats,
  parsePrepApiResponse,
  sortDrillsByPriority,
} from '@/lib/intelligence/prep-ui';

interface PreparationWorkspaceProps {
  applicationId: string;
  initialPlan: PreparationPlan | null;
  onPlanUpdated?: (plan: PreparationPlan | null) => void;
}

function getPracticeBadge(status: PracticeStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'submitted':
      return {
        label: 'Submitted',
        className:
          'border-status-strong-border bg-status-strong-surface text-status-strong-content',
      };
    case 'practiced':
      return {
        label: 'Practised',
        className:
          'border-action-primary/30 bg-surface-sunken text-action-primary',
      };
    case 'not_started':
    default:
      return {
        label: 'Not started',
        className:
          'border-border-control bg-surface-page text-content-tertiary',
      };
  }
}

function getCompetencyBadge(status: CompetencyStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'demonstrated':
      return {
        label: 'Demonstrated',
        className:
          'border-status-strong-border bg-status-strong-surface text-status-strong-content',
      };
    case 'needs_work':
      return {
        label: 'Needs work',
        className:
          'border-status-risk-border bg-status-risk-surface text-status-risk-content',
      };
    case 'needs_reassessment':
      return {
        label: 'Needs reassessment',
        className:
          'border-status-caution-border bg-status-caution-surface text-status-caution-content',
      };
    case 'untested':
    default:
      return {
        label: 'Untested',
        className:
          'border-status-caution-border bg-status-caution-surface text-status-caution-content',
      };
  }
}

export function PreparationWorkspace({
  applicationId,
  initialPlan,
  onPlanUpdated,
}: PreparationWorkspaceProps) {
  const [localPlan, setLocalPlan] = useState<PreparationPlan | null>(null);
  const plan = localPlan ?? initialPlan;
  const [isGenerating, setIsGenerating] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [expandedDrillId, setExpandedDrillId] = useState<string | null>(() => {
    if (!initialPlan || initialPlan.drills.length === 0) return null;
    const sorted = sortDrillsByPriority(initialPlan.drills);
    return sorted[0]?.id ?? null;
  });

  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [draftUrls, setDraftUrls] = useState<Record<string, string>>({});
  const [savingDrillId, setSavingDrillId] = useState<string | null>(null);
  const [saveSuccessId, setSaveSuccessId] = useState<string | null>(null);

  const stats = computePrepOverviewStats(plan);
  const sortedDrills = plan ? sortDrillsByPriority(plan.drills) : [];

  const handleGenerateOrRefresh = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setApiError(null);

    try {
      const res = await fetch(`/api/applications/${applicationId}/prep`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error ?? 'Failed to generate preparation plan.');
      }

      const validated = parsePrepApiResponse(json);
      if (!validated.valid) {
        throw new Error('Received invalid preparation plan response from server.');
      }

      setLocalPlan(validated.prepPlan);
      onPlanUpdated?.(validated.prepPlan);
      if (validated.prepPlan && validated.prepPlan.drills.length > 0) {
        setExpandedDrillId(sortDrillsByPriority(validated.prepPlan.drills)[0]?.id ?? null);
      }
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'Unable to generate preparation plan.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSavePractice = async (
    drill: PreparationDrill,
    practiceStatus: 'practiced' | 'submitted'
  ) => {
    if (savingDrillId) return;
    setSavingDrillId(drill.id);
    setSaveSuccessId(null);
    setApiError(null);

    try {
      const payload = buildPrepPatchPayload({
        drillId: drill.id,
        practiceStatus,
        userAttemptNote:
          draftNotes[drill.id] !== undefined
            ? draftNotes[drill.id]
            : drill.user_attempt_note ?? '',
        artifactUrl:
          draftUrls[drill.id] !== undefined
            ? draftUrls[drill.id]
            : drill.artifact_url ?? '',
      });

      const res = await fetch(`/api/applications/${applicationId}/prep`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error ?? 'Failed to save practice attempt.');
      }

      const validated = parsePrepApiResponse(json);
      if (!validated.valid || !validated.prepPlan) {
        throw new Error('Server returned an invalid preparation plan update.');
      }

      setLocalPlan(validated.prepPlan);
      onPlanUpdated?.(validated.prepPlan);
      setSaveSuccessId(drill.id);
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to save practice update.'
      );
    } finally {
      setSavingDrillId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Refresh Action */}
      <div className="flex flex-col gap-3 border-b border-border-subtle pb-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <span className="font-mono text-eyebrow uppercase tracking-widest text-action-primary font-semibold block mb-1">
              MODULE 03 // PREPARATION INTELLIGENCE
            </span>
            <h2 className="font-sans text-heading-2 font-semibold text-content-primary tracking-tight">
              Demonstration Drills
            </h2>
          </div>

          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void handleGenerateOrRefresh()}
            className="shrink-0 h-9 px-3.5 rounded-(--radius-control) border border-border-control bg-surface-raised hover:bg-surface-sunken text-content-primary font-sans text-small font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>
              {isGenerating
                ? 'Generating...'
                : plan
                ? 'Refresh Plan'
                : 'Generate Plan'}
            </span>
          </button>
        </div>

        <p className="font-sans text-small text-content-secondary">
          Targeted tasks grounded in your job requirements and skill gaps. Refreshing updates tasks for new gaps while preserving your existing practice notes and verification history.
        </p>

        {apiError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-status-risk-border bg-status-risk-surface px-3.5 py-2.5 text-small text-status-risk-content"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{apiError}</span>
          </div>
        )}
      </div>

      {/* Empty / Unavailable Plan State */}
      {!plan ? (
        <div className="rounded-xl border border-border-subtle bg-surface-sunken p-8 text-center space-y-4">
          <Target className="w-7 h-7 text-action-primary mx-auto" />
          <div className="space-y-1">
            <h3 className="font-sans text-heading-3 font-semibold text-content-primary">
              No preparation plan generated yet
            </h3>
            <p className="font-sans text-small text-content-secondary max-w-md mx-auto">
              Generate concrete, job-grounded demonstration drills for your missing skills, weak-evidence claims, and interview defense areas.
            </p>
          </div>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void handleGenerateOrRefresh()}
            className="h-10 px-5 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action font-sans text-small font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isGenerating && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {isGenerating ? 'Generating Drills...' : 'Generate Preparation Plan'}
            </span>
          </button>
        </div>
      ) : plan.drills.length === 0 ? (
        <div className="rounded-xl border border-border-subtle bg-surface-sunken p-6 space-y-2">
          <div className="flex items-center gap-2 text-status-caution-content font-mono text-eyebrow uppercase font-semibold">
            <ShieldAlert className="w-4 h-4" />
            <span>Preparation Plan Unavailable</span>
          </div>
          <p className="font-sans text-small text-content-secondary">
            {plan.status_note ||
              'No preparation drills were generated because the job description lacks structured requirements.'}
          </p>
        </div>
      ) : (
        <>
          {/* A. Preparation Overview (Practice vs Competency strictly separated) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Practice Progress */}
            <div className="rounded-xl border border-border-subtle bg-surface-sunken p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold">
                  Practice Progress
                </span>
                <span className="font-mono text-eyebrow text-content-primary font-semibold">
                  {stats.totalDrills} total drills
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded bg-surface-page border border-border-subtle p-2">
                  <div className="font-mono text-heading-3 font-semibold text-content-primary">
                    {stats.practice.notStarted}
                  </div>
                  <div className="font-mono text-eyebrow text-content-tertiary">
                    Not started
                  </div>
                </div>
                <div className="rounded bg-surface-page border border-border-subtle p-2">
                  <div className="font-mono text-heading-3 font-semibold text-action-primary">
                    {stats.practice.practiced}
                  </div>
                  <div className="font-mono text-eyebrow text-content-tertiary">
                    Practised
                  </div>
                </div>
                <div className="rounded bg-surface-page border border-border-subtle p-2">
                  <div className="font-mono text-heading-3 font-semibold text-status-strong-content">
                    {stats.practice.submitted}
                  </div>
                  <div className="font-mono text-eyebrow text-content-tertiary">
                    Submitted
                  </div>
                </div>
              </div>
            </div>

            {/* Competency Progress */}
            <div className="rounded-xl border border-border-subtle bg-surface-sunken p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold">
                  Verified Competency
                </span>
                <span className="font-mono text-eyebrow text-content-tertiary">
                  Interview-verified only
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded bg-surface-page border border-border-subtle p-2">
                  <div className="font-mono text-heading-3 font-semibold text-status-strong-content">
                    {stats.competency.demonstrated}
                  </div>
                  <div className="font-mono text-eyebrow text-content-tertiary">
                    Demonstrated
                  </div>
                </div>
                <div className="rounded bg-surface-page border border-border-subtle p-2">
                  <div className="font-mono text-heading-3 font-semibold text-status-risk-content">
                    {stats.competency.needsWork + stats.competency.needsReassessment}
                  </div>
                  <div className="font-mono text-eyebrow text-content-tertiary">
                    Needs work
                  </div>
                </div>
                <div className="rounded bg-surface-page border border-border-subtle p-2">
                  <div className="font-mono text-heading-3 font-semibold text-status-caution-content">
                    {stats.competency.untested}
                  </div>
                  <div className="font-mono text-eyebrow text-content-tertiary">
                    Untested
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Next Recommended Action Banner */}
          {stats.nextActionDrill ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-page px-4 py-3">
              <div className="flex items-center gap-2 text-small">
                <Sparkles className="w-4 h-4 text-action-primary shrink-0" />
                <span className="text-content-secondary">
                  <strong className="text-content-primary font-medium">Next focus:</strong>{' '}
                  {stats.nextActionDrill.title}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedDrillId(stats.nextActionDrill!.id)}
                className="font-mono text-eyebrow text-action-primary hover:underline shrink-0 cursor-pointer text-left sm:text-right"
              >
                Open drill →
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-status-strong-border bg-status-strong-surface px-4 py-3 text-small text-status-strong-content">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                All current preparation drills have verified interview demonstrations.
              </span>
            </div>
          )}

          {/* B. Prioritized Preparation Drills */}
          <div className="flex flex-col divide-y divide-border-subtle border-t border-b border-border-subtle">
            {sortedDrills.map((drill, idx) => {
              const isExpanded = expandedDrillId === drill.id;
              const practiceBadge = getPracticeBadge(drill.practice_status);
              const competencyBadge = getCompetencyBadge(drill.competency_status);
              const noteValue =
                draftNotes[drill.id] !== undefined
                  ? draftNotes[drill.id]
                  : drill.user_attempt_note ?? '';
              const urlValue =
                draftUrls[drill.id] !== undefined
                  ? draftUrls[drill.id]
                  : drill.artifact_url ?? '';
              const isSaving = savingDrillId === drill.id;

              return (
                <div key={drill.id} className="py-5 flex flex-col gap-4">
                  {/* Drill Header */}
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedDrillId(isExpanded ? null : drill.id)
                    }
                    className="w-full text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer group"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-eyebrow text-content-tertiary">
                        <span>{`DRILL ${String(idx + 1).padStart(2, '0')}`}</span>
                        {drill.target_skill && (
                          <>
                            <span>·</span>
                            <span className="text-action-primary font-semibold">
                              {drill.target_skill}
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span>Req: {drill.source_requirement}</span>
                      </div>
                      <h3 className="font-sans text-small font-semibold text-content-primary group-hover:text-action-primary transition-colors">
                        {drill.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded border font-mono text-eyebrow uppercase ${practiceBadge.className}`}
                      >
                        {practiceBadge.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border font-mono text-eyebrow uppercase ${competencyBadge.className}`}
                      >
                        {competencyBadge.label}
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-content-tertiary" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-content-tertiary" />
                      )}
                    </div>
                  </button>

                  {/* C & D. Expanded Drill Detail, Evidence & Practice Form */}
                  {isExpanded && (
                    <div className="space-y-4 pt-2 pl-0 sm:pl-2">
                      {/* Why it matters & Candidate Evidence */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded bg-surface-sunken p-3 border border-border-subtle space-y-1">
                          <span className="font-mono text-eyebrow uppercase text-content-tertiary block">
                            Why this matters
                          </span>
                          <p className="font-sans text-small text-content-primary">
                            {drill.reason}
                          </p>
                        </div>
                        <div className="rounded bg-surface-sunken p-3 border border-border-subtle space-y-1">
                          <span className="font-mono text-eyebrow uppercase text-content-tertiary block">
                            Candidate evidence
                          </span>
                          <p className="font-sans text-small text-content-primary">
                            {drill.source_candidate_evidence ??
                              'No supporting project or work evidence found on resume.'}
                          </p>
                        </div>
                      </div>

                      {/* Task & Expected Demonstration */}
                      <div className="rounded border border-border-subtle bg-surface-page p-4 space-y-3">
                        <div className="space-y-1">
                          <span className="font-mono text-eyebrow uppercase text-content-tertiary block">
                            Practical Task
                          </span>
                          <p className="font-sans text-small text-content-primary leading-relaxed">
                            {drill.task_description}
                          </p>
                        </div>

                        <div className="space-y-1 pt-2 border-t border-border-subtle">
                          <span className="font-mono text-eyebrow uppercase text-content-tertiary block">
                            Expected Demonstration
                          </span>
                          <p className="font-sans text-small text-content-secondary leading-relaxed">
                            {drill.expected_demonstration}
                          </p>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-border-subtle">
                          <span className="font-mono text-eyebrow uppercase text-content-tertiary block">
                            Evaluation Criteria
                          </span>
                          <ul className="space-y-1">
                            {drill.evaluation_criteria.map((crit, cIdx) => (
                              <li
                                key={cIdx}
                                className="font-sans text-eyebrow text-content-secondary flex items-start gap-2"
                              >
                                <span className="text-action-primary font-bold">•</span>
                                <span>{crit}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {/* D. Evaluation Feedback & Evidence Summary */}
                      {(drill.evidence_summary || drill.verified_by_session_id) && (
                        <div
                          className={`rounded border p-3.5 space-y-1.5 ${
                            drill.competency_status === 'demonstrated'
                              ? 'border-status-strong-border bg-status-strong-surface text-status-strong-content'
                              : drill.competency_status === 'needs_work'
                              ? 'border-status-risk-border bg-status-risk-surface text-status-risk-content'
                              : 'border-status-caution-border bg-status-caution-surface text-status-caution-content'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-eyebrow uppercase font-semibold">
                            <span>Interview Evaluation Feedback</span>
                            {drill.verified_by_session_id && (
                              <Link
                                href={`/report/${drill.verified_by_session_id}`}
                                className="inline-flex items-center gap-1 underline"
                              >
                                <span>View Report</span>
                                <ExternalLink className="w-3 h-3" />
                              </Link>
                            )}
                          </div>
                          {drill.evidence_summary && (
                            <p className="font-sans text-small text-content-primary">
                              {drill.evidence_summary}
                            </p>
                          )}
                        </div>
                      )}

                      {/* C. Practice Attempt Form */}
                      <div className="rounded border border-border-subtle bg-surface-sunken p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="font-mono text-eyebrow uppercase text-content-primary font-semibold">
                            Record Practice Attempt
                          </span>
                          <span className="font-mono text-eyebrow text-content-tertiary">
                            Saving an attempt does not mark competency as Demonstrated
                          </span>
                        </div>

                        <div>
                          <label
                            htmlFor={`note-${drill.id}`}
                            className="block font-sans text-eyebrow text-content-secondary mb-1"
                          >
                            Practice notes / architecture summary
                          </label>
                          <textarea
                            id={`note-${drill.id}`}
                            rows={3}
                            value={noteValue}
                            onChange={(e) =>
                              setDraftNotes((prev) => ({
                                ...prev,
                                [drill.id]: e.target.value,
                              }))
                            }
                            placeholder="Summarize your solution, tradeoffs, or key points you practiced explaining..."
                            className="w-full p-2.5 rounded-(--radius-control) bg-surface-page border border-border-control text-small text-content-primary focus:outline-none focus:border-action-primary resize-y"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`url-${drill.id}`}
                            className="block font-sans text-eyebrow text-content-secondary mb-1"
                          >
                            Artifact URL (optional GitHub repo, gist, or live demo)
                          </label>
                          <input
                            id={`url-${drill.id}`}
                            type="url"
                            value={urlValue}
                            onChange={(e) =>
                              setDraftUrls((prev) => ({
                                ...prev,
                                [drill.id]: e.target.value,
                              }))
                            }
                            placeholder="https://github.com/..."
                            className="w-full h-9 px-3 rounded-(--radius-control) bg-surface-page border border-border-control text-small text-content-primary focus:outline-none focus:border-action-primary"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                void handleSavePractice(drill, 'practiced')
                              }
                              className="h-9 px-3.5 rounded-(--radius-control) border border-border-control bg-surface-raised hover:bg-surface-page text-content-primary font-sans text-small font-medium disabled:opacity-50 cursor-pointer"
                            >
                              {isSaving ? 'Saving...' : 'Mark as Practised'}
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() =>
                                void handleSavePractice(drill, 'submitted')
                              }
                              className="h-9 px-4 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action font-sans text-small font-medium disabled:opacity-50 cursor-pointer"
                            >
                              {isSaving ? 'Saving...' : 'Submit Attempt'}
                            </button>
                          </div>

                          {saveSuccessId === drill.id && (
                            <span className="font-mono text-eyebrow text-status-strong-content inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Saved
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

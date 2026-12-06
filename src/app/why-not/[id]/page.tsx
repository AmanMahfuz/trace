'use client';

import React, { useEffect, useState, use } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  AutopsyApiResponseSchema,
  type AutopsyApplicationSummary,
  type AutopsyResult,
} from '@/lib/schemas/autopsy';
import { AppHeader } from '@/design-system/patterns/AppHeader';
import { JourneyStrip } from '@/design-system/patterns/JourneyStrip';

const DRIVER_LABELS: Record<AutopsyResult['primary_failure_driver'], string> = {
  eligibility_cutoff: 'Eligibility Cutoff',
  true_skill_gap: 'True Skill Gap',
  resume_framing: 'Resume Framing',
  interview_depth: 'Interview Depth',
  ghost_or_pipeline_freeze: 'Ghost / Pipeline Freeze',
};

const STAGES = [
  { value: 'resume_screen', label: 'Resume Screen / ATS Filter' },
  { value: 'oa_test', label: 'Online Assessment / Coding Test' },
  { value: 'technical_round', label: 'Technical Interview Round' },
  { value: 'founder_culture', label: 'Founder / Final Round' },
  { value: 'ghosted', label: 'No Reply / Ghosted After Applying' },
] as const;

export default function WhyNotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  const [autopsy, setAutopsy] = useState<AutopsyResult | null>(null);
  const [appData, setAppData] = useState<AutopsyApplicationSummary | null>(null);
  const [hasEvaluation, setHasEvaluation] = useState(false);
  const [latestSessionId, setLatestSessionId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [stageReached, setStageReached] = useState<string>('technical_round');
  const [recruiterFeedback, setRecruiterFeedback] = useState('');
  const [selfReflection, setSelfReflection] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(`/api/applications/${id}/autopsy`, { method: 'GET' });
        const raw = await res.json();
        if (!res.ok) {
          throw new Error(raw.error || 'Failed to load rejection diagnosis');
        }
        const parsed = AutopsyApiResponseSchema.safeParse(raw);
        if (!parsed.success) {
          throw new Error('Received invalid diagnosis payload from server');
        }
        if (cancelled) return;
        setAutopsy(parsed.data.autopsy);
        setAppData(parsed.data.application);
        setHasEvaluation(parsed.data.hasEvaluation);
        setLatestSessionId(parsed.data.latestSessionId);
      } catch (err: unknown) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Error loading diagnosis');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const handleGenerateDiagnosis = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch(`/api/applications/${id}/autopsy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageReached,
          recruiterFeedback: recruiterFeedback.trim() || undefined,
          selfReflection: selfReflection.trim() || undefined,
        }),
      });
      const raw = await res.json();
      if (!res.ok) {
        throw new Error(raw.error || 'Failed to generate rejection diagnosis');
      }
      const parsed = AutopsyApiResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error('Received invalid diagnosis payload from server');
      }
      setAutopsy(parsed.data.autopsy);
      setAppData(parsed.data.application);
      setHasEvaluation(parsed.data.hasEvaluation);
      setLatestSessionId(parsed.data.latestSessionId);
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to generate diagnosis');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <JourneyStrip currentStep="outcome" applicationId={id} />
        <div className="max-w-(--size-content-max) mx-auto w-full px-6 sm:px-12 py-16 animate-pulse space-y-8">
          <div className="h-8 bg-surface-sunken w-1/3 rounded" />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 bg-surface-sunken rounded" />
            ))}
          </div>
          <div className="h-72 bg-surface-sunken rounded" />
        </div>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <JourneyStrip currentStep="outcome" applicationId={id} />
        <main className="max-w-(--size-content-max) mx-auto w-full px-6 sm:px-12 py-16">
          <div className="rounded-xl border border-status-risk-border bg-status-risk-surface p-6 space-y-3">
            <div className="flex items-center gap-2 text-status-risk-content font-semibold">
              <AlertTriangle className="w-5 h-5" />
              <span>Unable to load rejection diagnosis</span>
            </div>
            <p className="text-small text-content-secondary">{errorMsg}</p>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 text-small font-medium text-action-primary hover:underline"
            >
              <span>Back to Applications</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const outcomeLabel = appData?.outcome
    ? appData.outcome.charAt(0).toUpperCase() + appData.outcome.slice(1)
    : 'Not recorded';

  return (
    <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
      <AppHeader />
      <JourneyStrip currentStep="outcome" applicationId={id} />

      <section className="w-full bg-surface-page border-b border-border-subtle">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 pt-8 pb-10">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-3xl space-y-2">
              <div className="font-mono text-eyebrow tracking-widest text-action-primary uppercase font-semibold">
                REJECTION DIAGNOSIS & OUTCOME LOG
              </div>
              <h1 className="font-sans text-heading-1 text-content-primary tracking-tight font-semibold">
                {appData?.role_title || 'Target Role'} · {appData?.company_name || 'Company'}
              </h1>
              <p className="text-content-secondary text-body leading-relaxed pt-1 max-w-2xl">
                Evidence-grounded post-mortem derived from your job match, gap analysis, and
                interview evaluation. Viewing this page does not alter your application outcome.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {latestSessionId && (
                <Link
                  href={`/report/${latestSessionId}`}
                  className="h-10 px-4 rounded-(--radius-control) border border-border-control bg-surface-raised hover:bg-surface-sunken text-content-primary text-small font-medium transition-all flex items-center gap-2"
                >
                  <FileText className="w-4 h-4" />
                  <span>View Interview Report</span>
                </Link>
              )}
              <Link
                href="/dashboard"
                className="h-10 px-4 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action text-small font-medium transition-all flex items-center gap-2"
              >
                <span>View All Applications</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="w-full bg-surface-page border-b border-border-subtle">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 py-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-0 divide-y sm:divide-y-0 sm:divide-x divide-border-subtle border border-border-subtle bg-surface-raised rounded-(--radius-control) overflow-hidden">
            <div className="p-6">
              <div className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary">
                Recorded Outcome
              </div>
              <div className="mt-3 font-mono text-heading-2 font-semibold text-content-primary">
                {outcomeLabel}
              </div>
              <p className="mt-2 text-eyebrow text-content-tertiary font-mono">
                Read-only here; updated only by explicit outcome actions.
              </p>
            </div>

            <div className="p-6">
              <div className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary">
                Application ID
              </div>
              <div className="mt-3 font-mono text-heading-2 font-semibold text-content-primary">
                TRC-{id.slice(0, 5).toUpperCase()}
              </div>
              <p className="mt-2 text-eyebrow text-content-tertiary font-mono">
                {appData?.role_title || 'Role'} · {appData?.company_name || 'Company'}
              </p>
            </div>

            <div className="p-6">
              <div className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary">
                ATS Signal
              </div>
              <div className="mt-3 font-mono text-heading-2 font-semibold text-content-primary">
                {appData?.baseline_ats_score !== null && appData?.baseline_ats_score !== undefined
                  ? `${appData.baseline_ats_score}%`
                  : 'N/A'}
              </div>
              <p className="mt-2 text-eyebrow text-content-tertiary font-mono">
                {appData?.tailored_ats_score !== null && appData?.tailored_ats_score !== undefined
                  ? `Tailored projection: ${appData.tailored_ats_score}%`
                  : 'No tailored projection recorded'}
              </p>
            </div>

            <div className="p-6">
              <div className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary">
                Interview Evidence
              </div>
              <div className="mt-3 font-mono text-heading-2 font-semibold text-content-primary">
                {hasEvaluation ? 'Evaluated' : 'None'}
              </div>
              <p className="mt-2 text-eyebrow text-content-tertiary font-mono">
                {hasEvaluation
                  ? 'Transcript evaluation available for diagnosis.'
                  : 'Complete a Practice Arena evaluation for deeper diagnosis.'}
              </p>
            </div>
          </div>
        </div>
      </section>

      <main className="max-w-(--size-content-max) mx-auto w-full px-6 sm:px-12 py-10 space-y-8">
        {autopsy ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 space-y-6">
              <div className="rounded-xl border border-border-subtle bg-surface-raised p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-eyebrow uppercase tracking-wider text-action-primary font-semibold">
                    Primary Failure Driver
                  </span>
                  <span className="rounded-full border border-status-caution-border bg-status-caution-surface px-3 py-1 font-mono text-eyebrow font-semibold text-status-caution-content">
                    {DRIVER_LABELS[autopsy.primary_failure_driver]}
                  </span>
                </div>
                <p className="text-body text-content-primary leading-relaxed">
                  {autopsy.root_cause_summary}
                </p>
              </div>

              <div className="rounded-xl border border-border-subtle bg-surface-raised p-6 space-y-4">
                <h2 className="font-sans text-heading-3 font-semibold text-content-primary flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-action-primary" />
                  <span>Grounded Evidence Points</span>
                </h2>
                <ul className="space-y-3">
                  {autopsy.evidence_points.map((point, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 text-small text-content-secondary leading-relaxed"
                    >
                      <span className="font-mono text-eyebrow text-content-tertiary mt-0.5">
                        0{idx + 1}
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="lg:col-span-4 space-y-6">
              <div className="rounded-xl border border-border-subtle bg-surface-raised p-6 space-y-4">
                <h2 className="font-sans text-heading-3 font-semibold text-content-primary flex items-center gap-2">
                  <Target className="w-4 h-4 text-action-primary" />
                  <span>Carry-Over Weak Areas</span>
                </h2>
                <div className="flex flex-wrap gap-2">
                  {autopsy.carry_over_weak_areas.map((area, idx) => (
                    <span
                      key={idx}
                      className="rounded-md border border-border-subtle bg-surface-sunken px-2.5 py-1 text-eyebrow font-mono text-content-primary"
                    >
                      {area}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border-subtle bg-surface-raised p-6 space-y-3">
                <h2 className="font-sans text-heading-3 font-semibold text-content-primary flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-action-primary" />
                  <span>Next Arena Drill Focus</span>
                </h2>
                <p className="text-small text-content-secondary leading-relaxed">
                  {autopsy.next_arena_drill_focus}
                </p>
                <div className="pt-2 flex flex-col gap-2">
                  <Link
                    href={`/prep/${id}`}
                    className="inline-flex items-center justify-center gap-2 rounded-(--radius-control) border border-border-control bg-surface-page px-4 py-2 text-small font-medium text-content-primary hover:bg-surface-sunken"
                  >
                    <span>Open Preparation Drills</span>
                  </Link>
                  <Link
                    href={`/arena/${id}`}
                    className="inline-flex items-center justify-center gap-2 rounded-(--radius-control) bg-action-primary px-4 py-2 text-small font-medium text-content-on-action hover:bg-action-primary-hover"
                  >
                    <span>Practice in Arena</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-6 rounded-xl border border-border-subtle bg-surface-raised p-6 space-y-4">
              <h2 className="font-sans text-heading-2 font-semibold text-content-primary">
                No rejection diagnosis recorded yet
              </h2>
              <p className="text-small text-content-secondary leading-relaxed">
                {hasEvaluation
                  ? 'An interview evaluation is available for this application. You can generate a grounded diagnosis below using your recorded signals.'
                  : 'No interview evaluation has been completed yet. You can still generate a diagnosis if this application has JD/gap analysis or recruiter feedback, or practice in the Arena first.'}
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link
                  href={`/prep/${id}`}
                  className="inline-flex items-center gap-2 rounded-(--radius-control) border border-border-control bg-surface-page px-4 py-2 text-small font-medium text-content-primary hover:bg-surface-sunken"
                >
                  <span>Back to Prep Room</span>
                </Link>
                <Link
                  href={`/arena/${id}`}
                  className="inline-flex items-center gap-2 rounded-(--radius-control) bg-action-primary px-4 py-2 text-small font-medium text-content-on-action hover:bg-action-primary-hover"
                >
                  <span>Start Practice Arena</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            <form
              onSubmit={handleGenerateDiagnosis}
              className="lg:col-span-6 rounded-xl border border-border-subtle bg-surface-raised p-6 space-y-4"
            >
              <h3 className="font-sans text-heading-3 font-semibold text-content-primary">
                Generate Grounded Diagnosis
              </h3>

              {submitError && (
                <div
                  role="alert"
                  className="rounded-lg border border-status-risk-border bg-status-risk-surface px-3 py-2 text-small text-status-risk-content"
                >
                  {submitError}
                </div>
              )}

              <div>
                <label className="block text-eyebrow font-mono uppercase tracking-wider text-content-tertiary mb-1.5">
                  Stage Reached
                </label>
                <select
                  value={stageReached}
                  onChange={(e) => setStageReached(e.target.value)}
                  className="w-full rounded-(--radius-control) border border-border-control bg-surface-page px-3 py-2 text-small text-content-primary"
                >
                  {STAGES.map((stage) => (
                    <option key={stage.value} value={stage.value}>
                      {stage.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-eyebrow font-mono uppercase tracking-wider text-content-tertiary mb-1.5">
                  Recruiter Feedback (optional)
                </label>
                <textarea
                  rows={2}
                  value={recruiterFeedback}
                  onChange={(e) => setRecruiterFeedback(e.target.value)}
                  placeholder="Any specific feedback shared by the recruiter..."
                  className="w-full rounded-(--radius-control) border border-border-control bg-surface-page px-3 py-2 text-small text-content-primary"
                />
              </div>

              <div>
                <label className="block text-eyebrow font-mono uppercase tracking-wider text-content-tertiary mb-1.5">
                  Self Reflection (optional)
                </label>
                <textarea
                  rows={2}
                  value={selfReflection}
                  onChange={(e) => setSelfReflection(e.target.value)}
                  placeholder="Where did you feel stuck or uncertain?"
                  className="w-full rounded-(--radius-control) border border-border-control bg-surface-page px-3 py-2 text-small text-content-primary"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-(--radius-control) bg-action-primary px-4 py-2.5 text-small font-medium text-content-on-action hover:bg-action-primary-hover disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Generating Diagnosis...' : 'Generate Diagnosis'}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}

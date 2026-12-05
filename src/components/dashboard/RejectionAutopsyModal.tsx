'use client';

import { useState } from 'react';

const STAGES = [
  { value: 'resume_screen', label: 'Resume Screen / ATS Filter' },
  { value: 'oa_test', label: 'Online Assessment / Coding Test' },
  { value: 'technical_round', label: 'Technical Interview Round' },
  { value: 'founder_culture', label: 'Founder / Final Round' },
  { value: 'ghosted', label: 'No Reply / Ghosted After Applying' },
] as const;

export interface AutopsyResult {
  primary_failure_driver: string;
  root_cause_summary: string;
  evidence_points: string[];
  carry_over_weak_areas: string[];
  next_arena_drill_focus: string;
}

export function RejectionAutopsyModal({
  application,
  onClose,
  onCompleted,
}: {
  application: { id: string; company_name: string | null; role_title: string | null } | null;
  onClose: () => void;
  onCompleted: (applicationId: string, autopsy: AutopsyResult) => void;
}) {
  const [stageReached, setStageReached] = useState<string>('resume_screen');
  const [recruiterFeedback, setRecruiterFeedback] = useState('');
  const [selfReflection, setSelfReflection] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<AutopsyResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!application) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/applications/${application.id}/autopsy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageReached,
          recruiterFeedback,
          selfReflection,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to generate autopsy');

      setResult(data.autopsy);
      onCompleted(application.id, data.autopsy);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface-canvas/80 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold tracking-wider text-status-danger uppercase">
              Rejection Autopsy
            </span>
            <h2 className="mt-0.5 text-lg font-bold text-ink-primary">
              {application.role_title ?? 'Role'} — {application.company_name ?? 'Company'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink-primary"
          >
            ✕
          </button>
        </div>

        {!result ? (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink-primary">
                Where did the process stop?
              </label>
              <select
                value={stageReached}
                onChange={(e) => setStageReached(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-surface-canvas px-3 py-2.5 text-xs font-medium text-ink-primary focus:border-brand-primary focus:outline-none"
              >
                {STAGES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink-primary">
                Recruiter email / rejection note (optional)
              </label>
              <textarea
                rows={2}
                value={recruiterFeedback}
                onChange={(e) => setRecruiterFeedback(e.target.value)}
                placeholder="Paste any feedback received or leave blank..."
                className="w-full rounded-xl border border-border-subtle bg-surface-canvas p-3 text-xs text-ink-primary focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-ink-primary">
                What felt shaky? (optional)
              </label>
              <textarea
                rows={2}
                value={selfReflection}
                onChange={(e) => setSelfReflection(e.target.value)}
                placeholder="e.g., Struggled on SQL indexing follow-up or system design scaling..."
                className="w-full rounded-xl border border-border-subtle bg-surface-canvas p-3 text-xs text-ink-primary focus:border-brand-primary focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-xl bg-surface-muted px-3 py-2 text-xs font-medium text-status-danger">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 border-t border-border-subtle pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-border-subtle bg-surface-canvas px-4 py-2 text-xs font-medium text-ink-secondary hover:text-ink-primary"
              >
                Skip Autopsy
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-xl bg-brand-primary px-5 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
              >
                {isSubmitting ? 'Diagnosing...' : 'Run Autopsy & Save Weak Areas'}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-5 space-y-4 text-xs">
            <div className="rounded-xl border border-border-subtle bg-surface-canvas p-4">
              <span className="font-mono text-[11px] font-bold text-status-danger uppercase">
                Driver: {result.primary_failure_driver.replace(/_/g, ' ')}
              </span>
              <p className="mt-1.5 leading-relaxed text-ink-primary">
                {result.root_cause_summary}
              </p>
            </div>

            {result.evidence_points.length > 0 && (
              <div>
                <p className="font-semibold text-ink-primary">Evidence:</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-secondary">
                  {result.evidence_points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <p className="font-semibold text-ink-primary">
                Injected into Future Arena Sessions:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {result.carry_over_weak_areas.map((area) => (
                  <span
                    key={area}
                    className="rounded-lg border border-border-subtle bg-surface-muted px-2.5 py-1 font-medium text-brand-primary"
                  >
                    + {area}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex justify-end border-t border-border-subtle pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-brand-primary px-5 py-2 font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

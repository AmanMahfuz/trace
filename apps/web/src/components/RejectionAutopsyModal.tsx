'use client';

import { useEffect, useState } from 'react';
import type { AutopsyApiResponse, AutopsyResult } from '@/lib/schemas/autopsy';

const DRIVER_LABELS: Record<string, string> = {
  eligibility_cutoff: 'Eligibility Cutoff',
  true_skill_gap: 'True Skill Gap',
  resume_framing: 'Resume Framing',
  interview_depth: 'Interview Depth',
  ghost_or_pipeline_freeze: 'Ghost / Pipeline Freeze',
};

const STAGE_OPTIONS = [
  { value: 'resume_screen', label: 'Resume screen' },
  { value: 'oa_test', label: 'Online assessment / test' },
  { value: 'technical_round', label: 'Technical round' },
  { value: 'founder_culture', label: 'Founder / culture round' },
  { value: 'ghosted', label: 'Ghosted (no reply)' },
] as const;

export function RejectionAutopsyModal({
  open,
  applicationId,
  roleTitle,
  companyName,
  onClose,
  onAutopsySaved,
}: {
  open: boolean;
  applicationId: string;
  roleTitle: string;
  companyName: string;
  onClose: () => void;
  onAutopsySaved?: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autopsy, setAutopsy] = useState<AutopsyResult | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [stageReached, setStageReached] = useState<string>('resume_screen');
  const [recruiterFeedback, setRecruiterFeedback] = useState('');
  const [selfReflection, setSelfReflection] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !applicationId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setShowForm(false);

    fetch(`/api/applications/${applicationId}/autopsy`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as Partial<AutopsyApiResponse> & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Could not load rejection diagnosis.');
        }
        if (cancelled) return;
        const saved = data.autopsy ?? null;
        setAutopsy(saved);
        if (saved) {
          setStageReached(saved.stage_reached || 'resume_screen');
          setRecruiterFeedback(saved.recruiter_feedback || '');
          setSelfReflection(saved.self_reflection || '');
          setShowForm(false);
        } else {
          setShowForm(true);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load rejection diagnosis.');
          setShowForm(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, applicationId]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/applications/${applicationId}/autopsy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stageReached,
          recruiterFeedback: recruiterFeedback.trim() || undefined,
          selfReflection: selfReflection.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<AutopsyApiResponse> & {
        error?: string;
      };
      if (!res.ok || !data.autopsy) {
        setError(data.error || 'Could not generate rejection diagnosis.');
        return;
      }
      setAutopsy(data.autopsy);
      setShowForm(false);
      onAutopsySaved?.();
    } catch {
      setError('Network error while generating rejection diagnosis.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close rejection autopsy modal"
        onClick={onClose}
        className="fixed inset-0 bg-[#181C1C]/40 backdrop-blur-[1px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="autopsy-modal-title"
        className="relative z-10 w-full max-w-[560px] max-h-[88vh] overflow-y-auto rounded-2xl bg-white border border-[#BDC9C6] shadow-2xl p-6 flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#9F1239] font-semibold">
              Rejection Autopsy
            </p>
            <h2
              id="autopsy-modal-title"
              className="font-display text-[20px] font-bold text-[#181C1C] mt-0.5"
            >
              {roleTitle}
            </h2>
            <p className="text-[13px] text-[#3E4947]">{companyName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full border border-[#BDC9C6] bg-white inline-flex items-center justify-center text-[#3E4947] hover:text-[#181C1C]"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-[#FECDD3] bg-[#FFE4E6] px-3 py-2 text-[12.5px] text-[#9F1239]"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-[13px] text-[#6E7977]">
            Loading diagnosis…
          </div>
        ) : autopsy && !showForm ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#FFE4E6] text-[#9F1239] border border-[#FECDD3] font-mono text-[11px] font-semibold">
                {DRIVER_LABELS[autopsy.primary_failure_driver] || autopsy.primary_failure_driver}
              </span>
              {autopsy.stage_reached && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#EBEFED] text-[#3E4947] text-[11px] font-medium">
                  Stage:{' '}
                  {STAGE_OPTIONS.find((o) => o.value === autopsy.stage_reached)?.label ||
                    autopsy.stage_reached}
                </span>
              )}
            </div>

            <div className="rounded-xl bg-[#F7FAF8] border border-[#BDC9C6]/80 p-3.5">
              <p className="text-[11px] font-mono uppercase tracking-wider text-[#3E4947] font-semibold mb-1">
                Root Cause
              </p>
              <p className="text-[13.5px] text-[#181C1C] leading-relaxed">
                {autopsy.root_cause_summary}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-[#3E4947] font-semibold mb-1.5">
                Evidence Points
              </p>
              <ul className="list-disc pl-5 space-y-1 text-[13px] text-[#181C1C]">
                {autopsy.evidence_points.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>

            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-[#3E4947] font-semibold">
                Carry-Over Weak Areas
              </p>
              <p className="text-[11.5px] text-[#6E7977] mb-1.5">
                Saved to focus your next mock interviews.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {autopsy.carry_over_weak_areas.map((area, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-full bg-[#FEF3C7] text-[#78350F] border border-[#FCD34D]/60 text-[12px] font-medium"
                  >
                    {area}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-[#E8F3F0] border border-[#005C55]/25 p-3.5">
              <p className="text-[11px] font-mono uppercase tracking-wider text-[#003733] font-semibold mb-1">
                Next Arena Drill Focus
              </p>
              <p className="text-[13px] text-[#003733] leading-relaxed">
                {autopsy.next_arena_drill_focus}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EBEFED]">
              <button
                type="button"
                onClick={() => setShowForm(true)}
                className="px-3.5 py-1.5 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3] text-[13px] font-medium"
              >
                Re-run diagnosis
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[13px] font-medium"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3.5">
            <p className="text-[13px] text-[#3E4947]">
              Trace diagnoses what likely caused this rejection using your JD match, gaps, mock interview scorecard (if any), and optional notes.
            </p>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="autopsy-stage"
                className="text-[12px] font-semibold text-[#181C1C]"
              >
                Stage reached
              </label>
              <select
                id="autopsy-stage"
                name="stageReached"
                value={stageReached}
                onChange={(e) => setStageReached(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#BDC9C6] bg-white text-[13px] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25"
              >
                {STAGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="autopsy-feedback"
                className="text-[12px] font-semibold text-[#181C1C]"
              >
                Recruiter feedback (optional)
              </label>
              <textarea
                id="autopsy-feedback"
                name="recruiterFeedback"
                rows={2}
                value={recruiterFeedback}
                onChange={(e) => setRecruiterFeedback(e.target.value)}
                placeholder="e.g. Looking for stronger production CI/CD experience…"
                className="px-3 py-2 rounded-lg border border-[#BDC9C6] bg-white text-[13px] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="autopsy-reflection"
                className="text-[12px] font-semibold text-[#181C1C]"
              >
                Your reflection (optional)
              </label>
              <textarea
                id="autopsy-reflection"
                name="selfReflection"
                rows={2}
                value={selfReflection}
                onChange={(e) => setSelfReflection(e.target.value)}
                placeholder="e.g. Struggled to explain failure modes under follow-up questions…"
                className="px-3 py-2 rounded-lg border border-[#BDC9C6] bg-white text-[13px] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EBEFED]">
              {autopsy && (
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-[#BDC9C6] bg-white text-[#3E4947] hover:text-[#181C1C] text-[13px] font-medium"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-1.5 rounded-lg bg-[#9F1239] text-white hover:bg-[#881337] disabled:opacity-50 text-[13px] font-medium"
              >
                {submitting ? 'Running diagnosis…' : 'Run diagnosis'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

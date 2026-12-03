'use client';

import { useState, useTransition } from 'react';
import { createClient } from '@/lib/supabase/client';

export interface ResumeDiffItem {
  id: string;
  section_path: string;
  original_text: string;
  proposed_text: string;
  reasoning: string;
  hallucination_flag: boolean;
  approval_status: 'pending' | 'accepted' | 'rejected';
}

interface Props {
  applicationId: string;
  baselineScore: number;
  projectedMaxScore: number;
  initialDiffs: ResumeDiffItem[];
  trueGaps: string[];
}

export function DiffApprovalWorkspace({
  applicationId,
  baselineScore,
  projectedMaxScore,
  initialDiffs,
  trueGaps,
}: Props) {
  const [diffs, setDiffs] = useState<ResumeDiffItem[]>(initialDiffs);
  const [isPending, startTransition] = useTransition();
  const supabase = createClient();

  const acceptedCount = diffs.filter((d) => d.approval_status === 'accepted').length;
  const scoreDelta =
    diffs.length > 0
      ? Math.round(((projectedMaxScore - baselineScore) * acceptedCount) / diffs.length)
      : 0;
  const liveAtsScore = Math.min(100, baselineScore + scoreDelta);

  const handleDecision = (diffId: string, decision: 'accepted' | 'rejected') => {
    // Optimistic UI update
    setDiffs((prev) =>
      prev.map((d) => (d.id === diffId ? { ...d, approval_status: decision } : d))
    );

    startTransition(async () => {
      await supabase
        .from('resume_diffs')
        .update({ approval_status: decision })
        .eq('id', diffId);

      // Sync live score onto application record
      const updatedAccepted = diffs.filter((d) =>
        d.id === diffId ? decision === 'accepted' : d.approval_status === 'accepted'
      ).length;
      const nextDelta =
        diffs.length > 0
          ? Math.round(((projectedMaxScore - baselineScore) * updatedAccepted) / diffs.length)
          : 0;

      await supabase
        .from('applications')
        .update({ tailored_ats_score: baselineScore + nextDelta })
        .eq('id', applicationId);
    });
  };

  return (
    <div className="space-y-6">
      {/* Live ATS Score Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Live ATS Match Score
          </p>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-3xl font-bold text-zinc-900">{liveAtsScore}%</span>
            <span className="text-sm text-zinc-500">Baseline: {baselineScore}%</span>
            {scoreDelta > 0 && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                +{scoreDelta}% verified
              </span>
            )}
          </div>
        </div>

        <div className="text-right text-xs text-zinc-500">
          <p>
            {acceptedCount} of {diffs.length} framing edits approved
          </p>
          {isPending && <p className="text-indigo-600">Saving state...</p>}
        </div>
      </div>

      {/* Unaddressable True Gaps Banner */}
      {trueGaps.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-amber-900">
            True Gaps (Never Fabricated — Prep for Interview)
          </h4>
          <div className="mt-2 flex flex-wrap gap-2">
            {trueGaps.map((gap) => (
              <span
                key={gap}
                className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900"
              >
                {gap}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Side-by-Side Bullet Diff Cards */}
      <div className="space-y-4">
        {diffs.map((diff) => (
          <div
            key={diff.id}
            className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm"
          >
            <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50 px-4 py-2.5">
              <code className="text-xs text-zinc-600">{diff.section_path}</code>
              <div className="flex items-center gap-2">
                {diff.hallucination_flag && (
                  <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                    Audit Warning: Verify Grounding
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleDecision(diff.id, 'accepted')}
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    diff.approval_status === 'accepted'
                      ? 'bg-emerald-600 text-white'
                      : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision(diff.id, 'rejected')}
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    diff.approval_status === 'rejected'
                      ? 'bg-rose-600 text-white'
                      : 'border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  Reject
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 divide-y divide-zinc-100 md:grid-cols-2 md:divide-x md:divide-y-0">
              <div className="p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Canonical Original
                </span>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
                  {diff.original_text}
                </p>
              </div>
              <div className="bg-indigo-50/20 p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                  Proposed Framing
                </span>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-900">
                  {diff.proposed_text}
                </p>
              </div>
            </div>

            <div className="border-t border-zinc-100 bg-zinc-50/50 px-4 py-2 text-xs text-zinc-500">
              <strong className="font-medium text-zinc-700">Alignment rationale:</strong>{' '}
              {diff.reasoning}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

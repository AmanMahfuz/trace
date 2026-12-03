'use client';

export interface ActionableDrill {
  question_asked: string;
  critique: string;
  stronger_framing: string;
}

export interface InterviewEvaluation {
  overall_score: number;
  claim_defense_score: number;
  gap_handling_score: number;
  verified_strengths: string[];
  exposed_weaknesses: string[];
  actionable_drills: ActionableDrill[];
}

interface Props {
  evaluation: InterviewEvaluation;
  persona: string;
  durationSeconds: number;
}

function ScoreRing({ label, score }: { label: string; score: number }) {
  const tone =
    score >= 80
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : score >= 60
        ? 'text-amber-700 bg-amber-50 border-amber-200'
        : 'text-rose-700 bg-rose-50 border-rose-200';

  return (
    <div className={`rounded-xl border p-4 ${tone}`}>
      <p className="text-xs font-semibold uppercase tracking-wider opacity-80">{label}</p>
      <p className="mt-1.5 text-3xl font-bold">{score}%</p>
    </div>
  );
}

export function InterviewScorecard({ evaluation, persona, durationSeconds }: Props) {
  const mins = Math.floor(durationSeconds / 60);
  const secs = durationSeconds % 60;

  return (
    <div className="space-y-6 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-4">
        <div>
          <h2 className="text-lg font-bold text-zinc-900">Mock Interview Debrief</h2>
          <p className="text-xs text-zinc-500">
            Interviewer Persona:{' '}
            <span className="font-medium capitalize text-zinc-700">
              {persona.replace('_', ' ')}
            </span>{' '}
            • Duration: {mins}m {secs}s
          </p>
        </div>
      </div>

      {/* Rubric Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <ScoreRing label="Overall Readiness" score={evaluation.overall_score} />
        <ScoreRing label="Resume Claim Defense" score={evaluation.claim_defense_score} />
        <ScoreRing label="True Gap Handling" score={evaluation.gap_handling_score} />
      </div>

      {/* Strengths vs Exposed Weaknesses */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-900">
            Verified Resume Claims
          </h3>
          <ul className="mt-2.5 space-y-2 text-sm text-zinc-700">
            {evaluation.verified_strengths.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-0.5 font-bold text-emerald-600">+</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-900">
            Exposed Weaknesses &amp; Unverified Claims
          </h3>
          <ul className="mt-2.5 space-y-2 text-sm text-zinc-700">
            {evaluation.exposed_weaknesses.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-0.5 font-bold text-rose-600">!</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Question-by-Question Re-Framing Drills */}
      {evaluation.actionable_drills.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Question-Level Coaching Drills
          </h3>
          {evaluation.actionable_drills.map((drill, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 space-y-2"
            >
              <p className="text-sm font-semibold text-zinc-900">
                Q: &ldquo;{drill.question_asked}&rdquo;
              </p>
              <p className="text-xs text-rose-700">
                <strong className="font-semibold">Critique:</strong> {drill.critique}
              </p>
              <div className="rounded-lg border border-indigo-100 bg-white p-3 text-xs text-zinc-800">
                <strong className="font-semibold text-indigo-700">
                  Stronger Grounded Answer:
                </strong>{' '}
                {drill.stronger_framing}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

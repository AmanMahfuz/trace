'use client';

import React, { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/client';
import { AppHeader } from '@/design-system/patterns/AppHeader';
import { JourneyStrip } from '@/design-system/patterns/JourneyStrip';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Share2,
  Copy,
  Check,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';

const EvaluationSchema = z.object({
  overall_score: z.number().min(0).max(100),
  claim_defense_score: z.number().min(0).max(100),
  gap_handling_score: z.number().min(0).max(100),
  verified_strengths: z.array(z.string()),
  exposed_weaknesses: z.array(z.string()),
  actionable_drills: z.array(
    z.object({
      question_asked: z.string(),
      critique: z.string(),
      stronger_framing: z.string(),
    })
  ),
});

type EvaluationData = z.infer<typeof EvaluationSchema>;

interface TranscriptTurn {
  role: 'user' | 'interviewer';
  text: string;
  timestamp?: string;
}

interface SessionApplication {
  id: string;
  user_id: string;
  company_name: string | null;
  role_title: string | null;
  parsed_jd_json: {
    company_name?: string;
    role_title?: string;
  } | null;
  gap_analysis_json: {
    true_gaps?: string[];
  } | null;
}

function getBandInfo(score: number): {
  label: string;
  statusText: string;
  tone: 'strong' | 'caution' | 'risk';
} {
  if (score >= 75) {
    return { label: 'STRONG', statusText: 'Strong Alignment', tone: 'strong' };
  }
  if (score >= 50) {
    return { label: 'FAIR', statusText: 'Moderate Alignment', tone: 'caution' };
  }
  return { label: 'NEEDS WORK', statusText: 'Needs Focused Practice', tone: 'risk' };
}

function formatDuration(startedAt?: string | null, endedAt?: string | null): string | null {
  if (!startedAt || !endedAt) return null;
  const startMs = Date.parse(startedAt);
  const endMs = Date.parse(endedAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) return null;
  const totalSeconds = Math.floor((endMs - startMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}m ${seconds}s`;
}

export default function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const supabase = createClient();

  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [malformedEvaluation, setMalformedEvaluation] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluationData | null>(null);
  const [transcript, setTranscript] = useState<TranscriptTurn[]>([]);
  const [persona, setPersona] = useState<string>('technical_lead');
  const [durationText, setDurationText] = useState<string | null>(null);
  const [applicationId, setApplicationId] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState<string | null>(null);
  const [roleTitle, setRoleTitle] = useState<string | null>(null);
  const [trueGaps, setTrueGaps] = useState<string[]>([]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (isCancelled) return;

      if (!user) {
        router.push('/login');
        return;
      }

      const { data, error } = await supabase
        .from('interview_sessions')
        .select(
          'id, user_id, application_id, persona, transcript_json, evaluation_json, started_at, ended_at, applications(id, user_id, company_name, role_title, parsed_jd_json, gap_analysis_json)'
        )
        .eq('id', id)
        .eq('user_id', user.id)
        .single();

      if (isCancelled) return;

      if (error || !data) {
        setAccessDenied(true);
        setLoading(false);
        return;
      }

      const appRaw = Array.isArray(data.applications)
        ? data.applications[0]
        : data.applications;
      const app = (appRaw as SessionApplication | null) ?? null;

      if (!app || app.user_id !== user.id) {
        setAccessDenied(true);
        setLoading(false);
        return;
      }

      setApplicationId(app.id);
      setCompanyName(app.company_name ?? app.parsed_jd_json?.company_name ?? null);
      setRoleTitle(app.role_title ?? app.parsed_jd_json?.role_title ?? null);
      setTrueGaps(
        Array.isArray(app.gap_analysis_json?.true_gaps) ? app.gap_analysis_json.true_gaps : []
      );
      setPersona(data.persona ?? 'technical_lead');
      setDurationText(formatDuration(data.started_at, data.ended_at));

      if (Array.isArray(data.transcript_json)) {
        const validTurns = data.transcript_json.filter(
          (t): t is TranscriptTurn =>
            Boolean(t) &&
            typeof t === 'object' &&
            (t.role === 'user' || t.role === 'interviewer') &&
            typeof t.text === 'string'
        );
        setTranscript(validTurns);
      }

      if (data.evaluation_json !== null && data.evaluation_json !== undefined) {
        const parsed = EvaluationSchema.safeParse(data.evaluation_json);
        if (parsed.success) {
          setEvaluation(parsed.data);
        } else {
          setMalformedEvaluation(true);
        }
      }

      setLoading(false);
    }

    void load();

    return () => {
      isCancelled = true;
    };
  }, [id, router, supabase]);

  const copyDrillText = (text: string, idx: number) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      setCopiedIndex(idx);
      setTimeout(() => setCopiedIndex(null), 2000);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <JourneyStrip currentStep="report" />
        <div className="max-w-(--size-content-max) mx-auto w-full px-6 sm:px-12 py-16 animate-pulse space-y-8">
          <div className="h-8 bg-surface-sunken w-1/3 rounded" />
          <div className="h-48 bg-surface-sunken rounded" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 h-96 bg-surface-sunken rounded" />
            <div className="lg:col-span-5 h-96 bg-surface-sunken rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <h1 className="text-heading-1 font-semibold text-content-primary">Access Restricted</h1>
          <p className="text-small text-content-tertiary max-w-sm">
            This interview report belongs to another account or does not exist.
          </p>
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="h-10 px-5 rounded-(--radius-control) bg-action-primary text-content-on-action text-small font-medium cursor-pointer"
          >
            Back to dashboard
          </button>
        </div>
      </div>
    );
  }

  if (malformedEvaluation) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <JourneyStrip currentStep="report" applicationId={applicationId || id} />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <AlertTriangle className="w-8 h-8 text-status-risk-content" />
          <h1 className="text-heading-2 font-semibold text-content-primary">
            Evaluation Data Unavailable
          </h1>
          <p className="text-small text-content-tertiary max-w-md">
            The stored evaluation for this session could not be validated. Return to the Practice Arena to run a fresh session.
          </p>
          <div className="flex items-center gap-3">
            {applicationId && (
              <Link
                href={`/arena/${applicationId}`}
                className="h-10 px-5 rounded-(--radius-control) bg-action-primary text-content-on-action text-small font-medium inline-flex items-center"
              >
                Return to Arena
              </Link>
            )}
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="h-10 px-5 rounded-(--radius-control) border border-border-control text-content-primary text-small font-medium cursor-pointer"
            >
              Back to dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <JourneyStrip currentStep="report" applicationId={applicationId || id} />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <h1 className="text-heading-2 font-semibold text-content-primary">
            Evaluation Pending
          </h1>
          <p className="text-small text-content-tertiary max-w-sm">
            This interview session has not been evaluated yet. Complete your turns and select &ldquo;End &amp; Score Interview&rdquo; in the Practice Arena.
          </p>
          <div className="flex items-center gap-3">
            {applicationId && (
              <Link
                href={`/arena/${applicationId}`}
                className="h-10 px-5 rounded-(--radius-control) bg-action-primary text-content-on-action text-small font-medium inline-flex items-center"
              >
                Resume Interview
              </Link>
            )}
            <button
              type="button"
              onClick={() => router.push('/dashboard')}
              className="h-10 px-5 rounded-(--radius-control) border border-border-control text-content-primary text-small font-medium cursor-pointer"
            >
              Back to dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  const overallBand = getBandInfo(evaluation.overall_score);
  const claimBand = getBandInfo(evaluation.claim_defense_score);
  const gapBand = getBandInfo(evaluation.gap_handling_score);
  const userTurnCount = transcript.filter((t) => t.role === 'user').length;

  return (
    <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
      <AppHeader />
      <JourneyStrip currentStep="report" applicationId={applicationId || id} />

      {/* Context & Metadata Bar */}
      <section className="w-full bg-surface-page border-b border-border-subtle py-4">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-eyebrow text-content-tertiary mb-1">
              <Link
                href={`/arena/${applicationId || id}`}
                className="hover:text-content-primary flex items-center gap-1 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Practice Arena</span>
              </Link>
              <span>·</span>
              <span className="font-medium text-content-primary">
                {roleTitle ?? 'Role unavailable'}
              </span>
              <span className="font-mono text-eyebrow px-1 bg-surface-sunken text-content-tertiary">
                {`${companyName ? companyName.toUpperCase() : 'COMPANY'} // TRC-${id.slice(0, 5).toUpperCase()}`}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-eyebrow text-content-tertiary uppercase tracking-wider">
              <span>
                PERSONA: {persona.replace('_', ' ')} · {userTurnCount} CANDIDATE TURNS ·{' '}
                {evaluation.actionable_drills.length} DRILLS
                {durationText ? ` · DURATION: ${durationText}` : ''}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && navigator.clipboard) {
                  void navigator.clipboard.writeText(window.location.href);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }
              }}
              className="h-9 px-3 bg-surface-raised hover:bg-surface-sunken border border-border-subtle text-content-primary text-small font-medium rounded flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-4 h-4 text-status-strong-content" />
              ) : (
                <Share2 className="w-4 h-4 text-content-tertiary" />
              )}
              <span>{copiedLink ? 'Copied' : 'Share Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3 bg-surface-raised hover:bg-surface-sunken border border-border-subtle text-content-primary text-small font-medium rounded flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-content-tertiary" />
              <span>Print Audit</span>
            </button>
          </div>
        </div>
      </section>

      {/* MASTER DIAGNOSTIC VERDICT HERO (SPLIT 8 / 4) */}
      <section className="w-full bg-surface-page border-b border-border-subtle py-10">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Left side: 8 Cols Evaluation Breakdown */}
          <div className="lg:col-span-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span
                  className={`w-2 h-2 rounded-full ${
                    overallBand.tone === 'strong'
                      ? 'bg-status-strong-mark'
                      : overallBand.tone === 'caution'
                      ? 'bg-status-caution-mark'
                      : 'bg-status-risk-mark'
                  }`}
                />
                <span className="font-mono text-eyebrow text-content-secondary uppercase tracking-widest font-semibold">
                  GROUNDED INTERVIEW EVALUATION // {overallBand.label}
                </span>
              </div>
              <h1 className="font-sans text-heading-1 font-semibold text-content-primary tracking-tight mb-4 leading-tight">
                {overallBand.statusText} — {roleTitle ?? 'Target Role'} at{' '}
                {companyName ?? 'Target Company'}
              </h1>
              <p className="font-sans text-body text-content-secondary leading-relaxed mb-8 max-w-2xl">
                Evaluated strictly against your locked resume claims, parsed job requirements, and identified skill gaps across {transcript.length} recorded transcript turns.
              </p>
            </div>

            {/* Tri-Score Metric Band */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6 border-t border-border-subtle">
              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-eyebrow text-content-tertiary uppercase">
                    Overall Score
                  </span>
                  <span
                    className={`font-mono text-eyebrow font-semibold ${
                      overallBand.tone === 'strong'
                        ? 'text-status-strong-content'
                        : overallBand.tone === 'caution'
                        ? 'text-status-caution-content'
                        : 'text-status-risk-content'
                    }`}
                  >
                    {overallBand.label}
                  </span>
                </div>
                <div className="flex items-baseline gap-1 mb-2">
                  <span className="font-mono text-heading-2 font-semibold text-content-primary">
                    {Math.round(evaluation.overall_score)}
                  </span>
                  <span className="font-mono text-eyebrow text-content-tertiary">/ 100</span>
                </div>
                <div className="w-full h-1.5 bg-surface-sunken rounded-sm overflow-hidden">
                  <div
                    className={`h-full ${
                      overallBand.tone === 'strong'
                        ? 'bg-status-strong-mark'
                        : overallBand.tone === 'caution'
                        ? 'bg-status-caution-mark'
                        : 'bg-status-risk-mark'
                    }`}
                    style={{ width: `${evaluation.overall_score}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-eyebrow text-content-tertiary uppercase">
                    Claim Defense
                  </span>
                  <span
                    className={`font-mono text-eyebrow font-semibold ${
                      claimBand.tone === 'strong'
                        ? 'text-status-strong-content'
                        : claimBand.tone === 'caution'
                        ? 'text-status-caution-content'
                        : 'text-status-risk-content'
                    }`}
                  >
                    {claimBand.label}
                  </span>
                </div>
                <div className="flex items-baseline gap-1 mb-2">
                  <span className="font-mono text-heading-2 font-semibold text-content-primary">
                    {Math.round(evaluation.claim_defense_score)}
                  </span>
                  <span className="font-mono text-eyebrow text-content-tertiary">/ 100</span>
                </div>
                <div className="w-full h-1.5 bg-surface-sunken rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-action-primary"
                    style={{ width: `${evaluation.claim_defense_score}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-eyebrow text-content-tertiary uppercase">
                    Gap Handling
                  </span>
                  <span
                    className={`font-mono text-eyebrow font-semibold ${
                      gapBand.tone === 'strong'
                        ? 'text-status-strong-content'
                        : gapBand.tone === 'caution'
                        ? 'text-status-caution-content'
                        : 'text-status-risk-content'
                    }`}
                  >
                    {gapBand.label}
                  </span>
                </div>
                <div className="flex items-baseline gap-1 mb-2">
                  <span className="font-mono text-heading-2 font-semibold text-content-primary">
                    {Math.round(evaluation.gap_handling_score)}
                  </span>
                  <span className="font-mono text-eyebrow text-content-tertiary">/ 100</span>
                </div>
                <div className="w-full h-1.5 bg-surface-sunken rounded-sm overflow-hidden">
                  <div
                    className={`h-full ${
                      gapBand.tone === 'strong'
                        ? 'bg-status-strong-mark'
                        : gapBand.tone === 'caution'
                        ? 'bg-status-caution-mark'
                        : 'bg-status-risk-mark'
                    }`}
                    style={{ width: `${evaluation.gap_handling_score}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right side: 4 Cols Session Summary Card */}
          <div className="lg:col-span-4 bg-surface-sunken p-6 rounded flex flex-col justify-between border border-border-subtle">
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="font-mono text-eyebrow text-content-tertiary uppercase">
                  Session Summary
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-surface-raised text-content-primary border border-border-subtle font-mono text-eyebrow font-medium uppercase inline-flex items-center">
                  {overallBand.label}
                </span>
              </div>

              <div className="divide-y divide-border-subtle mt-4">
                <div className="py-2.5 flex items-center justify-between text-small">
                  <span className="text-content-tertiary">Overall Score</span>
                  <span className="font-mono font-medium text-content-primary">
                    {Math.round(evaluation.overall_score)} / 100
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between text-small">
                  <span className="text-content-tertiary">Verified Strengths</span>
                  <span className="font-mono font-medium text-status-strong-content">
                    {evaluation.verified_strengths.length}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between text-small">
                  <span className="text-content-tertiary">Exposed Weaknesses</span>
                  <span className="font-mono font-medium text-status-risk-content">
                    {evaluation.exposed_weaknesses.length}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between text-small">
                  <span className="text-content-tertiary">Tracked True Gaps</span>
                  <span className="font-mono font-medium text-content-primary">
                    {trueGaps.length}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-4 mt-4 border-t border-border-subtle">
              <p className="font-mono text-eyebrow text-content-tertiary leading-tight">
                Scores reflect rubric evaluation of this mock transcript against your resume and JD, not a hiring outcome prediction.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* MAIN AUTOPSY & BREAKDOWN (SPLIT 7 / 5 WORKBENCH) */}
      <main id="main-content" className="w-full flex-1 py-12">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* LEFT COLUMN: 7 COLS — ACTIONABLE DRILLS & TRANSCRIPT */}
          <div className="lg:col-span-7 flex flex-col gap-10">
            <div>
              <div className="flex items-baseline justify-between pb-3 border-b border-border-subtle mb-4">
                <h2 className="font-mono text-eyebrow font-bold text-content-primary uppercase tracking-wider">
                  ACTIONABLE DRILLS // QUESTION-BY-QUESTION CRITIQUE
                </h2>
                <span className="font-mono text-eyebrow text-content-tertiary">
                  {evaluation.actionable_drills.length} ITEMS
                </span>
              </div>

              <div className="flex flex-col divide-y divide-border-subtle">
                {evaluation.actionable_drills.length === 0 ? (
                  <div className="py-6 text-small text-content-tertiary">
                    No actionable drills were recorded for this evaluation.
                  </div>
                ) : (
                  evaluation.actionable_drills.map((drill, i) => (
                    <div key={i} className="py-6 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <span className="font-mono text-small text-content-tertiary font-bold">
                            {String(i + 1).padStart(2, '0')}
                          </span>
                          <h3 className="font-sans text-small font-semibold text-content-primary">
                            {drill.question_asked}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyDrillText(drill.stronger_framing, i)}
                          className="shrink-0 font-mono text-eyebrow text-content-tertiary hover:text-content-primary flex items-center gap-1 cursor-pointer"
                        >
                          {copiedIndex === i ? (
                            <Check className="w-3.5 h-3.5 text-status-strong-content" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedIndex === i ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>

                      <div className="flex flex-col gap-2 font-mono text-small leading-relaxed mt-1">
                        <div className="bg-status-risk-surface border-l-2 border-status-risk-mark p-3 text-status-risk-content">
                          <span className="font-semibold select-none mr-2">Critique:</span>
                          <span>{drill.critique}</span>
                        </div>
                        <div className="bg-status-strong-surface border-l-2 border-status-strong-mark p-3 text-status-strong-content">
                          <span className="font-semibold select-none mr-2">Stronger framing:</span>
                          <span>{drill.stronger_framing}</span>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {transcript.length > 0 && (
              <div>
                <div className="flex items-baseline justify-between pb-3 border-b border-border-subtle mb-4">
                  <h2 className="font-mono text-eyebrow font-bold text-content-primary uppercase tracking-wider">
                    RECORDED TRANSCRIPT
                  </h2>
                  <span className="font-mono text-eyebrow text-content-tertiary">
                    {transcript.length} TURNS
                  </span>
                </div>
                <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {transcript.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg p-3 text-small ${
                        turn.role === 'interviewer'
                          ? 'bg-surface-sunken border border-border-subtle text-content-primary'
                          : 'bg-surface-raised border border-border-control text-content-primary'
                      }`}
                    >
                      <span className="font-mono text-eyebrow uppercase text-content-tertiary block mb-1">
                        {turn.role === 'interviewer' ? 'Interviewer' : 'Candidate'}
                      </span>
                      <p className="leading-relaxed">{turn.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: 5 COLS — STRENGTHS & WEAKNESSES */}
          <div className="lg:col-span-5 flex flex-col gap-8">
            {/* BLOCK 1: VERIFIED STRENGTHS */}
            <div className="flex flex-col pb-6 border-b border-border-subtle">
              <div className="flex items-center gap-2 mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-status-strong-mark" />
                <span className="font-mono text-eyebrow text-status-strong-content uppercase font-bold tracking-wider">
                  VERIFIED STRENGTHS ({evaluation.verified_strengths.length})
                </span>
              </div>
              {evaluation.verified_strengths.length === 0 ? (
                <p className="font-sans text-small text-content-tertiary">
                  No verified strengths listed in this evaluation.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {evaluation.verified_strengths.map((strength, idx) => (
                    <li
                      key={idx}
                      className="p-3 bg-status-strong-surface border border-status-strong-border rounded flex items-start gap-2 text-small text-content-primary"
                    >
                      <CheckCircle2 className="w-4 h-4 text-status-strong-mark shrink-0 mt-0.5" />
                      <span>{strength}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* BLOCK 2: EXPOSED WEAKNESSES */}
            <div className="flex flex-col pb-6 border-b border-border-subtle">
              <div className="flex items-center gap-2 mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-status-risk-mark" />
                <span className="font-mono text-eyebrow text-status-risk-content uppercase font-bold tracking-wider">
                  EXPOSED WEAKNESSES ({evaluation.exposed_weaknesses.length})
                </span>
              </div>
              {evaluation.exposed_weaknesses.length === 0 ? (
                <p className="font-sans text-small text-content-tertiary">
                  No exposed weaknesses flagged in this evaluation.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {evaluation.exposed_weaknesses.map((weakness, idx) => (
                    <li
                      key={idx}
                      className="p-3 bg-status-risk-surface border border-status-risk-border rounded flex items-start gap-2 text-small text-content-primary"
                    >
                      <AlertTriangle className="w-4 h-4 text-status-risk-mark shrink-0 mt-0.5" />
                      <span>{weakness}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* STICKY BOTTOM COMMITMENT DOCK */}
      <section className="sticky bottom-0 z-40 w-full bg-surface-page border-t border-border-subtle py-3">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-status-strong-mark" />
            <span className="font-mono text-eyebrow text-content-primary font-semibold">
              EVALUATION STORED · READY FOR OUTCOME LOGGING
            </span>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <Link
              href={`/arena/${applicationId || id}`}
              className="flex-1 sm:flex-initial h-11 px-4 border border-border-control bg-surface-raised hover:bg-surface-sunken text-content-primary font-sans text-small font-medium rounded flex items-center justify-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retake Arena</span>
            </Link>
            <Link
              href={`/why-not/${applicationId || id}`}
              className="flex-1 sm:flex-initial h-11 px-5 bg-action-primary hover:bg-action-primary-hover text-content-on-action font-sans text-small font-medium rounded flex items-center justify-center gap-2 transition-colors"
            >
              <span>Record in Outcome Log</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

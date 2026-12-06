'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { EligibilitySection } from '@/components/EligibilitySection';
import { ProcessTimeline, ProcessStagesData } from '@/components/ProcessTimeline';
import { EligibilityCriteria, EligibilityItem, UserProfile } from '@/lib/eligibility';
import { PreparationWorkspace } from '@/components/prep/PreparationWorkspace';
import { PreparationPlanSchema, type PreparationPlan } from '@/lib/schemas/ingest';
import { AppHeader } from '@/design-system/patterns/AppHeader';
import { JourneyStrip } from '@/design-system/patterns/JourneyStrip';
import { Dialog } from '@/design-system/patterns/Dialog';
import { WaitlistModal } from '@/components/WaitlistModal';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Loader2,
  RefreshCw,
} from 'lucide-react';

interface ResumeDiffRow {
  id: string;
  section_path: string;
  original_text: string;
  proposed_text: string;
  reasoning: string | null;
  hallucination_flag: boolean;
  approval_status: 'pending' | 'accepted' | 'rejected';
}

interface ParsedJdJson {
  company_name?: string;
  role_title?: string;
  required_skills?: string[];
  preferred_skills?: string[];
  min_grad_year?: number | null;
  max_grad_year?: number | null;
  min_cgpa?: number | null;
  zero_backlogs_required?: boolean;
  ghost_risk_signals?: string[];
}

interface GapAnalysisJson {
  matched_required?: string[];
  framing_gaps?: string[];
  true_gaps?: string[];
  overall_score?: number | null;
  score_band?: 'strong' | 'fair' | 'weak' | 'insufficient_data';
  dimensions?: {
    skill_demonstration: { score: number | null; weight: number; summary: string };
    experience_relevance: { score: number | null; weight: number; summary: string };
    qualification_fit: { score: number | null; weight: number; summary: string };
    preferred_alignment: { score: number | null; weight: number; summary: string };
  };
  eligibility?: {
    overall: 'eligible' | 'ineligible' | 'unknown';
    conditions: Array<{
      condition: string;
      status: 'eligible' | 'ineligible' | 'unknown';
      jd_requirement: string | null;
      candidate_value: string | null;
      reason: string;
    }>;
  };
  skill_matches?: Array<{
    skill: string;
    requirement_type: 'required' | 'preferred';
    match_strength: 'demonstrated' | 'explicit_only' | 'inferred' | 'missing';
    candidate_evidence: string | null;
    jd_evidence: string | null;
  }>;
  gaps?: {
    missing_required: string[];
    missing_preferred: string[];
    weak_evidence_skills: string[];
    missing_qualifications: string[];
    experience_gaps: string[];
    unverified_eligibility: string[];
  };
  preparation_priorities?: Array<{
    priority: 'high' | 'medium' | 'low';
    category: 'eligibility' | 'tailoring' | 'skill_gap' | 'proof_defense';
    title: string;
    action: string;
    evidence_basis: string;
  }>;
  confidence?: 'high' | 'medium' | 'low';
}

interface CanonicalProfileJson {
  full_name?: string;
  email?: string;
  phone?: string;
  links?: string[];
  summary?: string;
  skills?: string[];
  education?: Array<{
    institution?: string;
    degree?: string;
    branch?: string | null;
    grad_year?: number | string | null;
    graduation_year?: string | null;
    score?: string | null;
  }>;
  experience?: Array<{
    company?: string;
    role?: string;
    duration?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    bullets?: string[];
  }>;
  projects?: Array<{
    name?: string;
    tech?: string[];
    tech_stack?: string[];
    bullets?: string[];
  }>;
}

const MAX_POLL_ATTEMPTS = 15;
const POLL_INTERVAL_MS = 2000;

function getScoreBand(score: number | null): {
  label: string;
  badge: string;
  tone: 'strong' | 'caution' | 'risk';
} | null {
  if (score === null) return null;
  if (score >= 75) {
    return { label: 'Strong', badge: 'HIGH ALIGNMENT', tone: 'strong' };
  }
  if (score >= 50) {
    return { label: 'Fair', badge: 'COMPETITIVE MATCH', tone: 'caution' };
  }
  return { label: 'Needs Tailoring', badge: 'ELEVATED GAP', tone: 'risk' };
}

export default function PrepPage() {
  const params = useParams();
  const id = Array.isArray(params?.id) ? params.id[0] : (params?.id as string);
  const router = useRouter();
  const supabase = createClient();

  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);

  const [companyName, setCompanyName] = useState<string | null>(null);
  const [roleTitle, setRoleTitle] = useState<string | null>(null);
  const [jobUrl, setJobUrl] = useState<string | null>(null);
  const [parsedJd, setParsedJd] = useState<ParsedJdJson | null>(null);
  const [baselineAtsScore, setBaselineAtsScore] = useState<number | null>(null);
  const [tailoredAtsScore, setTailoredAtsScore] = useState<number | null>(null);
  const [gapAnalysis, setGapAnalysis] = useState<GapAnalysisJson | null>(null);
  const [canonicalProfile, setCanonicalProfile] = useState<CanonicalProfileJson | null>(null);
  const [editableProfile, setEditableProfile] = useState<CanonicalProfileJson | null>(null);
  const [diffs, setDiffs] = useState<ResumeDiffRow[]>([]);
  const [prepPlan, setPrepPlan] = useState<PreparationPlan | null>(null);
  const [updatingDiffId, setUpdatingDiffId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'prep' | 'changes' | 'original' | 'tailored'>('prep');
  const [correctionTarget, setCorrectionTarget] = useState<{ bulletId: string; text: string } | null>(null);
  const [correctionInput, setCorrectionInput] = useState('');
  const [corrections, setCorrections] = useState<Record<string, string>>({});
  const [generatingPdf, setGeneratingPdf] = useState(false);

  const [userCredits, setUserCredits] = useState<number>(3);
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [eligibilityData, setEligibilityData] = useState<EligibilityItem[] | null>(null);
  const [eligibilitySkipped, setEligibilitySkipped] = useState(false);
  const [processStages, setProcessStages] = useState<ProcessStagesData | null>(null);
  const [eligibilityCriteria, setEligibilityCriteria] = useState<EligibilityCriteria | null>(null);

  const [pipelineRun, setPipelineRun] = useState<{ id: string; status: string } | null>(null);
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const [retryingPipeline, setRetryingPipeline] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const pollCountRef = useRef(0);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadPrepDataRef = useRef<((isCancelledRef?: { current: boolean }) => Promise<void>) | null>(
    null
  );

  const loadPrepData = useCallback(
    async (isCancelledRef?: { current: boolean }) => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (isCancelledRef?.current) return;

        if (!user) {
          router.push('/login');
          return;
        }

        const [
          { data: profile },
          { data: latestRun },
          { data: appData, error: appErr },
          { data: diffRows },
        ] = await Promise.all([
          supabase
            .from('profiles')
            .select('credits, grad_year, branch, aggregate_pct, active_backlogs, track')
            .eq('id', user.id)
            .single(),
          supabase
            .from('pipeline_runs')
            .select('id, status')
            .eq('user_id', user.id)
            .eq('context->>application_id', id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from('applications')
            .select(
              'id, company_name, role_title, job_url, parsed_jd_json, baseline_ats_score, tailored_ats_score, gap_analysis_json, prep_plan_json, locked_resume_snapshot, eligibility, eligibility_skipped, process_stages, canonical_profile_id, canonical_profiles(id, title, parsed_json)'
            )
            .eq('id', id)
            .eq('user_id', user.id)
            .single(),
          supabase
            .from('resume_diffs')
            .select(
              'id, section_path, original_text, proposed_text, reasoning, hallucination_flag, approval_status'
            )
            .eq('application_id', id)
            .eq('user_id', user.id)
            .order('created_at', { ascending: true }),
        ]);

        if (isCancelledRef?.current) return;

        if (profile) {
          setUserCredits(profile.credits);
          setUserProfile(profile as UserProfile);
        }

        const currentRun = latestRun as { id: string; status: string } | null;
        setPipelineRun(currentRun);

        if (appErr || !appData) {
          setAccessDenied(true);
          setLoading(false);
          return;
        }

        const jd = (appData.parsed_jd_json as ParsedJdJson | null) ?? null;
        setParsedJd(jd);
        setCompanyName(appData.company_name ?? jd?.company_name ?? null);
        setRoleTitle(appData.role_title ?? jd?.role_title ?? null);
        setJobUrl(appData.job_url ?? null);
        setBaselineAtsScore(
          typeof appData.baseline_ats_score === 'number' ? appData.baseline_ats_score : null
        );
        setTailoredAtsScore(
          typeof appData.tailored_ats_score === 'number' ? appData.tailored_ats_score : null
        );
        setGapAnalysis((appData.gap_analysis_json as GapAnalysisJson | null) ?? null);

        if (appData.eligibility) {
          setEligibilityData(appData.eligibility as EligibilityItem[]);
        }
        if (appData.eligibility_skipped) {
          setEligibilitySkipped(true);
        }
        if (appData.process_stages) {
          setProcessStages(appData.process_stages as ProcessStagesData);
        }

        if (jd) {
          const passoutYears = [jd.min_grad_year, jd.max_grad_year].filter(
            (y): y is number => typeof y === 'number'
          );
          if (passoutYears.length > 0 || jd.min_cgpa != null || jd.zero_backlogs_required) {
            setEligibilityCriteria({
              passout_years: passoutYears.length > 0 ? passoutYears : undefined,
              min_aggregate: typeof jd.min_cgpa === 'number' ? jd.min_cgpa : undefined,
              max_backlogs: jd.zero_backlogs_required ? 0 : undefined,
            });
          }
        }

        const joinedProfile = Array.isArray(appData.canonical_profiles)
          ? appData.canonical_profiles[0]
          : appData.canonical_profiles;
        const resolvedProfile =
          (appData.locked_resume_snapshot as CanonicalProfileJson | null) ??
          (joinedProfile?.parsed_json as CanonicalProfileJson | null) ??
          null;

        setCanonicalProfile(resolvedProfile);
        setEditableProfile((prev) => prev ?? resolvedProfile);
        setDiffs((diffRows as ResumeDiffRow[] | null) ?? []);
        const parsedPrep = PreparationPlanSchema.safeParse(appData.prep_plan_json);
        setPrepPlan(parsedPrep.success ? parsedPrep.data : null);
        setFetchError(null);

        const isPipelineActive =
          currentRun?.status === 'pending' || currentRun?.status === 'running';

        if (isPipelineActive) {
          if (pollCountRef.current < MAX_POLL_ATTEMPTS) {
            pollCountRef.current += 1;
            pollTimerRef.current = setTimeout(() => {
              void loadPrepDataRef.current?.(isCancelledRef);
            }, POLL_INTERVAL_MS);
          } else {
            setPollTimedOut(true);
            setLoading(false);
          }
        } else {
          setPollTimedOut(false);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (isCancelledRef?.current) return;
        setFetchError(err instanceof Error ? err.message : 'Failed to load preparation data');
        setLoading(false);
      }
    },
    [id, router, supabase]
  );

  useEffect(() => {
    loadPrepDataRef.current = loadPrepData;
  }, [loadPrepData]);

  useEffect(() => {
    const isCancelledRef = { current: false };
    pollCountRef.current = 0;
    pollTimerRef.current = setTimeout(() => {
      void loadPrepData(isCancelledRef);
    }, 0);

    return () => {
      isCancelledRef.current = true;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, [loadPrepData]);

  const syncTailoredScore = async (updatedDiffs: ResumeDiffRow[]) => {
    if (baselineAtsScore === null || updatedDiffs.length === 0) return;
    const acceptedCount = updatedDiffs.filter((d) => d.approval_status === 'accepted').length;
    const targetMax = tailoredAtsScore !== null && tailoredAtsScore > baselineAtsScore
      ? tailoredAtsScore
      : Math.min(100, baselineAtsScore + Math.min(15, updatedDiffs.length * 3));
    const nextScore = Math.min(
      100,
      baselineAtsScore + Math.round(((targetMax - baselineAtsScore) * acceptedCount) / updatedDiffs.length)
    );
    await supabase
      .from('applications')
      .update({ tailored_ats_score: nextScore })
      .eq('id', id);
  };

  const handleDiffDecision = async (
    diffId: string,
    decision: 'pending' | 'accepted' | 'rejected'
  ) => {
    setUpdatingDiffId(diffId);
    const previousDiffs = diffs;
    const nextDiffs = diffs.map((d) =>
      d.id === diffId ? { ...d, approval_status: decision } : d
    );
    setDiffs(nextDiffs);

    const { error } = await supabase
      .from('resume_diffs')
      .update({ approval_status: decision })
      .eq('id', diffId);

    if (error) {
      setDiffs(previousDiffs);
    } else {
      await syncTailoredScore(nextDiffs);
    }
    setUpdatingDiffId(null);
  };

  const handleBulkDecision = async (decision: 'accepted' | 'pending') => {
    if (diffs.length === 0) return;
    const previousDiffs = diffs;
    const nextDiffs = diffs.map((d) => ({ ...d, approval_status: decision }));
    setDiffs(nextDiffs);

    const { error } = await supabase
      .from('resume_diffs')
      .update({ approval_status: decision })
      .eq('application_id', id);

    if (error) {
      setDiffs(previousDiffs);
    } else {
      await syncTailoredScore(nextDiffs);
    }
  };

  const handleStartPractice = () => {
    if (userCredits <= 0) {
      setWaitlistOpen(true);
    } else {
      router.push(`/arena/${id}`);
    }
  };

  const handleDownloadPdf = async () => {
    setGeneratingPdf(true);
    try {
      window.open(`/api/export/${id}`, '_blank');
    } finally {
      setGeneratingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <JourneyStrip currentStep="prep" applicationId={id} />
        <div className="max-w-(--size-content-max) mx-auto w-full px-6 sm:px-12 py-16 animate-pulse space-y-8">
          <div className="h-8 bg-surface-sunken w-1/3 rounded" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5 h-96 bg-surface-sunken rounded" />
            <div className="lg:col-span-7 h-96 bg-surface-sunken rounded" />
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
            This application diagnostic belongs to another account or does not exist.
          </p>
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="h-10 px-4 rounded-(--radius-control) bg-action-primary text-content-on-action text-small font-medium cursor-pointer"
          >
            Go to dashboard
          </button>
        </div>
      </div>
    );
  }

  if (fetchError) {
    return (
      <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
        <AppHeader />
        <JourneyStrip currentStep="prep" applicationId={id} />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <AlertTriangle className="w-8 h-8 text-status-risk-content" />
          <h1 className="text-heading-2 font-semibold text-content-primary">
            Unable to load preparation workspace
          </h1>
          <p className="text-small text-content-tertiary max-w-md">{fetchError}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setFetchError(null);
              pollCountRef.current = 0;
              void loadPrepData();
            }}
            className="h-10 px-4 rounded-(--radius-control) bg-action-primary text-content-on-action text-small font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  const matchedRequired = gapAnalysis?.matched_required ?? [];
  const framingGaps = gapAnalysis?.framing_gaps ?? [];
  const trueGaps = gapAnalysis?.true_gaps ?? [];
  const requiredSkills = parsedJd?.required_skills ?? [];
  const preferredSkills = parsedJd?.preferred_skills ?? [];
  const ghostSignals = parsedJd?.ghost_risk_signals ?? [];

  const scoreBand = getScoreBand(baselineAtsScore);
  const acceptedCount = diffs.filter((d) => d.approval_status === 'accepted').length;
  const pendingCount = diffs.filter((d) => d.approval_status === 'pending').length;

  const isAnalysisIncomplete =
    baselineAtsScore === null && !gapAnalysis && !parsedJd;

  return (
    <div className="min-h-screen flex flex-col bg-surface-page text-content-primary">
      <AppHeader />
      <JourneyStrip currentStep="prep" applicationId={id} />

      {/* Page Context Subheader */}
      <div className="w-full bg-surface-page border-b border-border-subtle">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 py-4">
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
            <div className="flex flex-col gap-1">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1 font-mono text-eyebrow text-content-tertiary hover:text-action-primary transition-colors mb-1 w-max"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Applications</span>
              </Link>
              <h1 className="font-sans text-heading-2 font-semibold text-content-primary tracking-tight">
                {roleTitle ?? 'Role title unavailable'}{' '}
                <span className="text-content-tertiary font-normal">
                  · {companyName ?? 'Company unavailable'}
                </span>
              </h1>
              {jobUrl && (
                <a
                  href={jobUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-eyebrow text-action-primary hover:underline w-max"
                >
                  View job posting ↗
                </a>
              )}
            </div>
            <div className="flex items-center gap-4">
              <span className="font-mono text-eyebrow text-content-tertiary uppercase tracking-wider">
                TRC-{id.slice(0, 5).toUpperCase()}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-status-strong-border text-status-strong-content bg-status-strong-surface font-mono text-eyebrow">
                <span className="w-1.5 h-1.5 rounded-full bg-status-strong-mark" />
                CANONICAL SYNC
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split-Pane Workspace */}
      <main id="main-content" className="w-full flex-1">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12">
          {pollTimedOut && (
            <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-status-caution-border bg-status-caution-surface px-4 py-3 text-small">
              <div className="flex items-center gap-2.5 text-status-caution-content">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Background tailoring is taking longer than expected. You can refresh to check for updates.
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPollTimedOut(false);
                  pollCountRef.current = 0;
                  setLoading(true);
                  void loadPrepData();
                }}
                className="shrink-0 rounded-(--radius-control) bg-action-primary text-content-on-action px-4 py-2 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Status</span>
              </button>
            </div>
          )}

          {pipelineRun?.status === 'failed' && (
            <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-status-risk-border bg-status-risk-surface px-4 py-3 text-small">
              <div className="flex items-center gap-2.5 text-status-risk-content">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <div>
                  <span className="font-semibold">Tailoring step interrupted.</span>{' '}
                  <span className="text-content-secondary">
                    Your parsed JD and resume match are saved—retry bullet diff generation without re-uploading.
                  </span>
                  {retryError && (
                    <p className="mt-1 text-xs font-medium text-status-risk-content">{retryError}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={retryingPipeline}
                onClick={async () => {
                  setRetryingPipeline(true);
                  setRetryError(null);
                  try {
                    const res = await fetch('/api/pipeline/retry', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ applicationId: id }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error ?? 'Retry failed');
                    pollCountRef.current = 0;
                    await loadPrepData();
                  } catch (err: unknown) {
                    setRetryError(err instanceof Error ? err.message : 'Retry failed');
                  } finally {
                    setRetryingPipeline(false);
                  }
                }}
                className="shrink-0 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {retryingPipeline && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{retryingPipeline ? 'Retrying...' : 'Retry Tailoring'}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-screen">
            {/* LEFT PANE: 5 Columns (Canonical ATS & Gap Diagnostic) */}
            <div className="lg:col-span-5 lg:pr-10 py-10 border-b lg:border-b-0 lg:border-r border-border-subtle">
              <div className="lg:sticky lg:top-24 flex flex-col space-y-6">
                <EligibilitySection
                  applicationId={id}
                  criteria={eligibilityCriteria}
                  initialProfile={userProfile}
                  initialSkipped={eligibilitySkipped}
                  initialResults={eligibilityData}
                />

                {/* Section Meta Header */}
                <div className="flex items-center justify-between pb-2 border-b border-border-subtle pt-2">
                  <span className="font-mono text-eyebrow uppercase tracking-widest text-content-tertiary">
                    CANONICAL ATS &amp; GAP DIAGNOSTIC
                  </span>
                  <span className="font-mono text-eyebrow text-content-tertiary">
                    {isAnalysisIncomplete ? 'PENDING' : 'SIGNAL-VERIFIED'}
                  </span>
                </div>

                {/* ATS Score Verdict */}
                {baselineAtsScore !== null && scoreBand ? (
                  <div className="flex flex-col gap-3 pt-2">
                    <div className="flex items-baseline justify-between">
                      <div className="flex items-baseline gap-2">
                        <span
                          className={`font-sans text-display font-semibold tracking-tight leading-none ${
                            scoreBand.tone === 'strong'
                              ? 'text-status-strong-content'
                              : scoreBand.tone === 'caution'
                              ? 'text-status-caution-content'
                              : 'text-status-risk-content'
                          }`}
                        >
                          {baselineAtsScore}%
                        </span>
                        <span className="font-mono text-eyebrow text-content-tertiary uppercase">
                          Baseline ATS
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-mono text-eyebrow font-medium uppercase tracking-wide ${
                          scoreBand.tone === 'strong'
                            ? 'border-status-strong-border bg-status-strong-surface text-status-strong-content'
                            : scoreBand.tone === 'caution'
                            ? 'border-status-caution-border bg-status-caution-surface text-status-caution-content'
                            : 'border-status-risk-border bg-status-risk-surface text-status-risk-content'
                        }`}
                      >
                        {scoreBand.badge}
                      </span>
                    </div>

                    {tailoredAtsScore !== null && (
                      <div className="flex items-center justify-between rounded border border-border-subtle bg-surface-sunken px-3 py-2 font-mono text-eyebrow">
                        <span className="text-content-tertiary uppercase">Projected Tailored ATS</span>
                        <span className="font-semibold text-status-strong-content">
                          {tailoredAtsScore}%
                        </span>
                      </div>
                    )}

                    <div className="w-full bg-border-subtle h-2 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${
                          scoreBand.tone === 'strong'
                            ? 'bg-status-strong-mark'
                            : scoreBand.tone === 'caution'
                            ? 'bg-status-caution-mark'
                            : 'bg-status-risk-mark'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, baselineAtsScore))}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded border border-border-subtle bg-surface-sunken text-small text-content-secondary">
                    {gapAnalysis?.score_band === 'insufficient_data'
                      ? 'Insufficient job requirements extracted to compute a match score.'
                      : 'Match score is not available yet for this application.'}
                  </div>
                )}

                {/* Phase 3: Score Dimension Breakdown */}
                {gapAnalysis?.dimensions && (
                  <div className="space-y-2.5 pt-2">
                    <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                      MATCH DIMENSIONS
                    </span>
                    <div className="space-y-2">
                      {(
                        [
                          ['Skill Demonstration (45%)', gapAnalysis.dimensions.skill_demonstration],
                          ['Experience Relevance (30%)', gapAnalysis.dimensions.experience_relevance],
                          ['Qualification Fit (15%)', gapAnalysis.dimensions.qualification_fit],
                          ['Preferred Alignment (10%)', gapAnalysis.dimensions.preferred_alignment],
                        ] as const
                      ).map(([label, dim]) => (
                        <div key={label} className="p-2.5 rounded border border-border-subtle bg-surface-raised space-y-1">
                          <div className="flex items-center justify-between font-mono text-eyebrow">
                            <span className="text-content-primary font-medium">{label}</span>
                            <span className="font-semibold text-content-primary">
                              {dim.score !== null ? `${dim.score}%` : 'N/A'}
                            </span>
                          </div>
                          <p className="font-sans text-eyebrow text-content-tertiary">{dim.summary}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Phase 3: Eligibility Summary */}
                {gapAnalysis?.eligibility && (
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold">
                        MATCHING ELIGIBILITY
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-eyebrow uppercase border ${
                          gapAnalysis.eligibility.overall === 'eligible'
                            ? 'bg-status-strong-surface border-status-strong-border text-status-strong-content'
                            : gapAnalysis.eligibility.overall === 'ineligible'
                            ? 'bg-status-risk-surface border-status-risk-border text-status-risk-content'
                            : 'bg-status-caution-surface border-status-caution-border text-status-caution-content'
                        }`}
                      >
                        {gapAnalysis.eligibility.overall}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {gapAnalysis.eligibility.conditions
                        .filter((c) => c.jd_requirement !== null || c.status === 'ineligible')
                        .map((cond, idx) => (
                          <div key={idx} className="text-eyebrow font-sans text-content-secondary flex items-start justify-between gap-2">
                            <span>{cond.reason}</span>
                            <span className="font-mono uppercase shrink-0 text-content-tertiary">
                              {cond.status}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* Phase 3: Preparation Priorities */}
                {gapAnalysis?.preparation_priorities &&
                  gapAnalysis.preparation_priorities.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                        PREPARATION PRIORITIES
                      </span>
                      <div className="space-y-2">
                        {gapAnalysis.preparation_priorities.map((item, idx) => (
                          <div
                            key={idx}
                            className="p-2.5 rounded border border-border-subtle bg-surface-sunken space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-sans text-eyebrow font-semibold text-content-primary">
                                {item.title}
                              </span>
                              <span
                                className={`font-mono text-eyebrow uppercase ${
                                  item.priority === 'high'
                                    ? 'text-status-risk-content'
                                    : item.priority === 'medium'
                                    ? 'text-status-caution-content'
                                    : 'text-content-tertiary'
                                }`}
                              >
                                {item.priority}
                              </span>
                            </div>
                            <p className="font-sans text-eyebrow text-content-secondary">
                              {item.action}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {/* Gap Analysis Breakdown */}
                <div className="flex flex-col divide-y divide-border-subtle border-t border-b border-border-subtle">
                  {/* Matched Required Skills */}
                  <div className="py-4 space-y-2">
                    <div className="flex justify-between items-baseline">
                      <span className="font-sans text-small text-content-primary font-medium">
                        Matched required skills
                      </span>
                      <span className="font-mono text-eyebrow text-status-strong-content font-semibold">
                        {gapAnalysis ? `${matchedRequired.length} matched` : 'Unavailable'}
                      </span>
                    </div>
                    {matchedRequired.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {matchedRequired.map((skill) => (
                          <span
                            key={skill}
                            className="px-2 py-0.5 rounded bg-status-strong-surface border border-status-strong-border font-mono text-eyebrow text-status-strong-content"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="font-sans text-eyebrow text-content-tertiary">
                        {gapAnalysis
                          ? 'No direct required-skill matches recorded.'
                          : 'Gap analysis not yet generated.'}
                      </p>
                    )}
                  </div>

                  {/* Framing Gaps */}
                  <div className="py-4 space-y-2">
                    <div className="flex justify-between items-baseline">
                      <span className="font-sans text-small text-content-primary font-medium">
                        Framing gaps (tailorable)
                      </span>
                      <span className="font-mono text-eyebrow text-status-caution-content font-semibold">
                        {gapAnalysis ? `${framingGaps.length} detected` : 'Unavailable'}
                      </span>
                    </div>
                    {framingGaps.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {framingGaps.map((skill) => (
                          <span
                            key={skill}
                            className="px-2 py-0.5 rounded bg-status-caution-surface border border-status-caution-border font-mono text-eyebrow text-status-caution-content"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="font-sans text-eyebrow text-content-tertiary">
                        {gapAnalysis
                          ? 'No framing gaps detected.'
                          : 'Pending gap analysis.'}
                      </p>
                    )}
                  </div>

                  {/* True Gaps */}
                  <div className="py-4 space-y-2">
                    <div className="flex justify-between items-baseline">
                      <span className="font-sans text-small text-content-primary font-medium">
                        True gaps (prep for interview)
                      </span>
                      <span className="font-mono text-eyebrow text-status-risk-content font-semibold">
                        {gapAnalysis ? `${trueGaps.length} gaps` : 'Unavailable'}
                      </span>
                    </div>
                    {trueGaps.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {trueGaps.map((skill) => (
                          <span
                            key={skill}
                            className="px-2 py-0.5 rounded bg-status-risk-surface border border-status-risk-border font-mono text-eyebrow text-status-risk-content"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="font-sans text-eyebrow text-content-tertiary">
                        {gapAnalysis
                          ? 'No unaddressed true skill gaps recorded.'
                          : 'Pending gap analysis.'}
                      </p>
                    )}
                  </div>

                  {/* Phase 3: Weak-Evidence & Missing Preferred Skills */}
                  {gapAnalysis?.gaps &&
                    (gapAnalysis.gaps.weak_evidence_skills.length > 0 ||
                      gapAnalysis.gaps.missing_preferred.length > 0) && (
                      <div className="py-4 space-y-3">
                        {gapAnalysis.gaps.weak_evidence_skills.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="font-sans text-small text-content-primary font-medium block">
                              Weak-evidence skills (listed without project/work proof)
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {gapAnalysis.gaps.weak_evidence_skills.map((skill) => (
                                <span
                                  key={skill}
                                  className="px-2 py-0.5 rounded bg-status-caution-surface border border-status-caution-border font-mono text-eyebrow text-status-caution-content"
                                >
                                  {skill}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {gapAnalysis.gaps.missing_preferred.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="font-sans text-small text-content-primary font-medium block">
                              Missing preferred skills
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {gapAnalysis.gaps.missing_preferred.map((skill) => (
                                <span
                                  key={skill}
                                  className="px-2 py-0.5 rounded bg-surface-sunken border border-border-subtle font-mono text-eyebrow text-content-secondary"
                                >
                                  {skill}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                  {/* Phase 3: Evidence Supporting Skill Matches */}
                  {gapAnalysis?.skill_matches &&
                    gapAnalysis.skill_matches.some((m) => m.candidate_evidence) && (
                      <div className="py-4 space-y-2">
                        <span className="font-sans text-small text-content-primary font-medium block">
                          Evidence supporting matches
                        </span>
                        <ul className="space-y-1.5">
                          {gapAnalysis.skill_matches
                            .filter((m) => m.candidate_evidence)
                            .slice(0, 6)
                            .map((m, idx) => (
                              <li key={idx} className="font-sans text-eyebrow text-content-secondary">
                                <span className="font-mono font-semibold text-content-primary">
                                  {m.skill}
                                </span>{' '}
                                ({m.match_strength.replace('_', ' ')}): {m.candidate_evidence}
                              </li>
                            ))}
                        </ul>
                      </div>
                    )}

                  {/* JD Requirements & Ghost Signals */}
                  <div className="py-4 space-y-2">
                    <div className="flex justify-between items-baseline">
                      <span className="font-sans text-small text-content-primary font-medium">
                        Job requirements &amp; signals
                      </span>
                      <span className="font-mono text-eyebrow text-content-tertiary">
                        {requiredSkills.length} req · {preferredSkills.length} pref
                      </span>
                    </div>
                    {ghostSignals.length > 0 ? (
                      <ul className="space-y-1">
                        {ghostSignals.map((signal, idx) => (
                          <li key={idx} className="font-sans text-eyebrow text-status-caution-content">
                            • {signal}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="font-sans text-eyebrow text-content-tertiary">
                        {parsedJd
                          ? 'No ghost-job risk signals flagged in the parsed JD.'
                          : 'Parsed JD unavailable.'}
                      </p>
                    )}
                  </div>
                </div>

                {/* Process Timeline */}
                <ProcessTimeline
                  applicationId={id}
                  data={processStages}
                  onSave={(updated) => setProcessStages(updated)}
                />
              </div>
            </div>

            {/* RIGHT PANE: 7 Columns (Fact-Locked Tailoring Engine) */}
            <div className="lg:col-span-7 lg:pl-10 py-10 flex flex-col space-y-6">
              {/* 4-Way Mode Switcher: Preparation | Changes | Original | Canonical Profile */}
              <div className="flex flex-wrap items-center gap-6 border-b border-border-subtle pb-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('prep')}
                  className={`font-sans text-small font-medium pb-2 -mb-3.5 border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'prep'
                      ? 'border-action-primary text-action-primary font-semibold'
                      : 'border-transparent text-content-secondary hover:text-content-primary'
                  }`}
                >
                  Preparation ({prepPlan?.drills.length ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('changes')}
                  className={`font-sans text-small font-medium pb-2 -mb-3.5 border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'changes'
                      ? 'border-action-primary text-action-primary font-semibold'
                      : 'border-transparent text-content-secondary hover:text-content-primary'
                  }`}
                >
                  Changes ({diffs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('original')}
                  className={`font-sans text-small font-medium pb-2 -mb-3.5 border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'original'
                      ? 'border-action-primary text-action-primary font-semibold'
                      : 'border-transparent text-content-secondary hover:text-content-primary'
                  }`}
                >
                  Original
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('tailored')}
                  className={`font-sans text-small font-medium pb-2 -mb-3.5 border-b-2 transition-colors cursor-pointer ${
                    activeTab === 'tailored'
                      ? 'border-action-primary text-action-primary font-semibold'
                      : 'border-transparent text-content-secondary hover:text-content-primary'
                  }`}
                >
                  Canonical Profile
                </button>
              </div>

              {/* TAB 0: Preparation Intelligence */}
              {activeTab === 'prep' && (
                <PreparationWorkspace
                  applicationId={id}
                  initialPlan={prepPlan}
                  onPlanUpdated={(updated) => setPrepPlan(updated)}
                />
              )}

              {/* TAB 1: Changes (Resume Diffs) */}
              {activeTab === 'changes' && (
                <>
                  <div className="flex flex-col gap-2 border-b border-border-subtle pb-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-eyebrow uppercase tracking-widest text-action-primary font-semibold block mb-1">
                          MODULE 02 // FACT-LOCKED TAILORING
                        </span>
                        <h2 className="font-sans text-heading-2 font-semibold text-content-primary tracking-tight">
                          Evidence-Bound Resume Diffs
                        </h2>
                      </div>
                      <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-status-strong-surface border border-status-strong-border text-status-strong-content rounded">
                        <Lock className="w-4 h-4" />
                        <span className="font-mono text-eyebrow uppercase font-medium">
                          Fact-Lock Strict: No Hallucinations
                        </span>
                      </div>
                    </div>
                    <p className="font-sans text-small text-content-secondary">
                      Diffs bridge framing gaps using only verifiable details from your canonical profile. True skill gaps are reserved for interview preparation rather than fabricated on your resume.
                    </p>
                  </div>

                  {/* Tailoring Actions Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-1">
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-eyebrow text-content-primary font-semibold uppercase tracking-wider">
                        {diffs.length} RECOMMENDED DIFFS
                      </span>
                      <span className="text-content-tertiary font-mono">·</span>
                      <span className="font-mono text-eyebrow text-content-tertiary">
                        <span className="text-status-strong-content font-semibold">
                          {acceptedCount}
                        </span>{' '}
                        accepted ·{' '}
                        <span className="text-status-caution-content font-semibold">
                          {pendingCount}
                        </span>{' '}
                        pending
                      </span>
                    </div>
                    {diffs.length > 0 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleBulkDecision('accepted')}
                          className="h-9 px-3.5 rounded border border-border-control bg-surface-raised text-content-primary font-sans text-small font-medium hover:bg-surface-sunken transition-colors cursor-pointer"
                        >
                          Accept all
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleBulkDecision('pending')}
                          className="h-9 px-3.5 rounded text-content-tertiary font-sans text-small font-medium hover:text-content-primary hover:bg-surface-sunken transition-colors cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Diff Blocks */}
                  <div className="flex flex-col divide-y divide-border-subtle border-t border-b border-border-subtle">
                    {diffs.length === 0 ? (
                      <div className="py-8 text-center text-small text-content-tertiary">
                        {baselineAtsScore !== null && baselineAtsScore >= 80
                          ? 'Baseline ATS score is already 80% or higher — no bullet rewrites required.'
                          : framingGaps.length === 0 && gapAnalysis
                          ? 'No framing gaps detected for bullet rewriting.'
                          : 'No resume diffs generated for this application yet.'}
                      </div>
                    ) : (
                      diffs.map((item, index) => {
                        const isAccepted = item.approval_status === 'accepted';
                        const isRejected = item.approval_status === 'rejected';
                        const isBusy = updatingDiffId === item.id;

                        return (
                          <div key={item.id} className="py-6 flex flex-col space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-eyebrow text-content-tertiary uppercase tracking-wider font-semibold">
                                  {`DIFF 0${index + 1} // ${item.section_path}`}
                                </span>
                                {item.hallucination_flag && (
                                  <span className="px-2 py-0.5 rounded bg-status-risk-surface border border-status-risk-border text-status-risk-content font-mono text-eyebrow">
                                    Verify Grounding
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                {isAccepted ? (
                                  <>
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded border border-status-strong-border bg-status-strong-surface text-status-strong-content font-mono text-eyebrow uppercase">
                                      Accepted ✓
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleDiffDecision(item.id, 'pending')}
                                      className="font-mono text-eyebrow text-content-tertiary hover:text-content-primary underline ml-1 cursor-pointer"
                                    >
                                      Undo
                                    </button>
                                  </>
                                ) : isRejected ? (
                                  <>
                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded border border-border-control text-content-disabled font-mono text-eyebrow uppercase">
                                      Dismissed
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleDiffDecision(item.id, 'pending')}
                                      className="font-mono text-eyebrow text-content-tertiary hover:text-content-primary underline ml-1 cursor-pointer"
                                    >
                                      Undo
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleDiffDecision(item.id, 'accepted')}
                                      className="h-9 px-3.5 rounded bg-action-primary text-content-on-action font-sans text-small font-medium hover:bg-action-primary-hover transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      Accept diff
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleDiffDecision(item.id, 'rejected')}
                                      className="h-9 px-3 rounded border border-border-control text-content-primary font-sans text-small hover:bg-surface-sunken transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      Dismiss
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {item.reasoning && (
                              <div className="flex items-start gap-2 bg-surface-sunken px-3 py-2 rounded">
                                <Sparkles className="w-4 h-4 text-action-primary shrink-0 mt-0.5" />
                                <p className="font-sans text-small text-content-primary">
                                  <span className="font-medium text-action-primary">Rationale:</span>{' '}
                                  {item.reasoning}
                                </p>
                              </div>
                            )}

                            <div className="flex flex-col gap-2 font-mono text-small leading-relaxed">
                              <div className="bg-status-risk-surface border-l-2 border-status-risk-mark p-3 text-status-risk-content">
                                <span className="font-semibold select-none mr-2">−</span>
                                <span className="line-through">{item.original_text}</span>
                              </div>
                              <div className="bg-status-strong-surface border-l-2 border-status-strong-mark p-3 text-status-strong-content">
                                <span className="font-semibold select-none mr-2">+</span>
                                <span>{item.proposed_text}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 text-content-tertiary font-mono text-eyebrow pt-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-status-strong-mark" />
                              <span>Source section: {item.section_path}</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {/* TAB 2: Original Canonical Profile */}
              {activeTab === 'original' && (
                <div className="space-y-6">
                  <div className="p-3 bg-surface-sunken border border-border-subtle rounded text-small text-content-secondary">
                    <span className="font-semibold text-content-primary">Read-only canonical resume:</span> Extracted directly from your canonical profile. Trace fact-locks diff suggestions against this text.
                  </div>

                  {canonicalProfile ? (
                    <div className="space-y-6 font-sans">
                      <div className="pb-4 border-b border-border-subtle space-y-2">
                        <h3 className="text-heading-3 font-semibold text-content-primary">
                          {canonicalProfile.full_name || 'Candidate'}
                        </h3>
                        <div className="flex flex-wrap gap-3 font-mono text-eyebrow text-content-secondary">
                          {canonicalProfile.email && <span>{canonicalProfile.email}</span>}
                          {canonicalProfile.phone && <span>· {canonicalProfile.phone}</span>}
                        </div>
                        {canonicalProfile.summary && (
                          <p className="text-small text-content-secondary pt-2">
                            {canonicalProfile.summary}
                          </p>
                        )}
                      </div>

                      {canonicalProfile.experience && canonicalProfile.experience.length > 0 && (
                        <div className="space-y-4">
                          <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                            Experience
                          </span>
                          {canonicalProfile.experience.map((job, jIdx) => (
                            <div
                              key={`${job.company ?? 'company'}-${jIdx}`}
                              className="space-y-3 pb-4 border-b border-border-subtle"
                            >
                              <div className="flex flex-wrap justify-between items-baseline gap-1">
                                <div>
                                  <span className="font-semibold text-content-primary">
                                    {job.role}
                                  </span>
                                  <span className="text-content-secondary ml-1.5">
                                    · {job.company}
                                  </span>
                                </div>
                                {(job.duration || job.start_date || job.end_date) && (
                                  <span className="font-mono text-eyebrow text-content-tertiary">
                                    {job.duration ||
                                      [job.start_date, job.end_date].filter(Boolean).join(' – ')}
                                  </span>
                                )}
                              </div>
                              <ul className="space-y-2">
                                {job.bullets?.map((bulletText, bIdx) => {
                                  const bulletId = `exp-${jIdx}-${bIdx}`;
                                  const hasCorrection = corrections[bulletId];
                                  return (
                                    <li key={bulletId} className="space-y-1">
                                      <div className="flex items-start justify-between gap-3 text-small text-content-primary">
                                        <div className="flex items-start gap-2">
                                          <span className="text-content-tertiary select-none">•</span>
                                          <span>{bulletText}</span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setCorrectionTarget({ bulletId, text: bulletText });
                                            setCorrectionInput(corrections[bulletId] || '');
                                          }}
                                          className="text-eyebrow font-mono text-action-primary hover:underline shrink-0 cursor-pointer pt-0.5"
                                        >
                                          Trace read this wrong
                                        </button>
                                      </div>
                                      {hasCorrection && (
                                        <div className="ml-4 font-mono text-eyebrow text-status-strong-content bg-status-strong-surface px-2.5 py-1 rounded border border-status-strong-border">
                                          User note: &ldquo;{hasCorrection}&rdquo;
                                        </div>
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}

                      {canonicalProfile.projects && canonicalProfile.projects.length > 0 && (
                        <div className="space-y-4">
                          <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                            Projects
                          </span>
                          {canonicalProfile.projects.map((proj, pIdx) => (
                            <div key={`${proj.name ?? 'proj'}-${pIdx}`} className="space-y-2 pb-4 border-b border-border-subtle">
                              <div className="font-semibold text-content-primary">
                                {proj.name}
                                {(proj.tech ?? proj.tech_stack) &&
                                  (proj.tech ?? proj.tech_stack)!.length > 0 && (
                                    <span className="font-mono text-eyebrow text-content-tertiary ml-2">
                                      ({(proj.tech ?? proj.tech_stack)!.join(', ')})
                                    </span>
                                  )}
                              </div>
                              <ul className="space-y-1.5">
                                {proj.bullets?.map((b, bIdx) => (
                                  <li key={bIdx} className="flex items-start gap-2 text-small text-content-primary">
                                    <span className="text-content-tertiary select-none">•</span>
                                    <span>{b}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}

                      {canonicalProfile.education && canonicalProfile.education.length > 0 && (
                        <div className="space-y-2 pt-2">
                          <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                            Education
                          </span>
                          {canonicalProfile.education.map((edu, eIdx) => (
                            <div key={eIdx} className="text-small text-content-primary">
                              <span className="font-semibold">{edu.degree}</span> · {edu.institution}{' '}
                              {(edu.graduation_year ?? edu.grad_year) && (
                                <span className="text-content-tertiary font-mono">
                                  ({edu.graduation_year ?? edu.grad_year})
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {canonicalProfile.skills && canonicalProfile.skills.length > 0 && (
                        <div className="space-y-2 pt-2">
                          <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                            Skills
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {canonicalProfile.skills.map((s, sIdx) => (
                              <span
                                key={sIdx}
                                className="px-2 py-0.5 rounded bg-surface-sunken border border-border-subtle font-mono text-eyebrow text-content-secondary"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="py-8 text-center text-small text-content-tertiary">
                      Canonical resume details are unavailable for this application.
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Canonical Profile (Inline Editable Preview) */}
              {activeTab === 'tailored' && (
                <div className="space-y-6">
                  <div className="p-3 bg-surface-sunken border border-border-subtle rounded text-small text-content-secondary flex items-start gap-2">
                    <Sparkles className="w-4 h-4 text-action-primary shrink-0 mt-0.5" />
                    <div>
                      <span className="font-medium text-content-primary">Canonical snapshot preview:</span> Review your experience bullets and skills before exporting your PDF or entering the Interview Arena.
                    </div>
                  </div>

                  {editableProfile ? (
                    <div className="space-y-6 font-sans">
                      <div className="pb-4 border-b border-border-subtle space-y-2">
                        <h3 className="text-heading-3 font-semibold text-content-primary">
                          {editableProfile.full_name || 'Candidate'}
                        </h3>
                        <div className="flex flex-wrap gap-3 font-mono text-eyebrow text-content-secondary">
                          {editableProfile.email && <span>{editableProfile.email}</span>}
                          {editableProfile.phone && <span>· {editableProfile.phone}</span>}
                        </div>
                      </div>

                      {editableProfile.experience && editableProfile.experience.length > 0 && (
                        <div className="space-y-4">
                          <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                            Experience Bullets
                          </span>
                          {editableProfile.experience.map((job, jIdx) => (
                            <div
                              key={`${job.company ?? 'company'}-${jIdx}`}
                              className="space-y-3 pb-4 border-b border-border-subtle"
                            >
                              <div className="flex justify-between items-baseline">
                                <div>
                                  <span className="font-semibold text-content-primary">
                                    {job.role}
                                  </span>
                                  <span className="text-content-secondary ml-1.5">
                                    · {job.company}
                                  </span>
                                </div>
                                {(job.duration || job.start_date || job.end_date) && (
                                  <span className="font-mono text-eyebrow text-content-tertiary">
                                    {job.duration ||
                                      [job.start_date, job.end_date].filter(Boolean).join(' – ')}
                                  </span>
                                )}
                              </div>
                              <div className="space-y-3">
                                {job.bullets?.map((bText, bIdx) => (
                                  <div key={`tailor-${jIdx}-${bIdx}`} className="flex items-start gap-2">
                                    <span className="text-action-primary select-none mt-2 font-bold">
                                      •
                                    </span>
                                    <textarea
                                      rows={2}
                                      value={bText}
                                      onChange={(e) => {
                                        const copy = JSON.parse(
                                          JSON.stringify(editableProfile)
                                        ) as CanonicalProfileJson;
                                        if (copy.experience?.[jIdx]?.bullets) {
                                          copy.experience[jIdx].bullets![bIdx] = e.target.value;
                                          setEditableProfile(copy);
                                        }
                                      }}
                                      className="w-full p-2.5 rounded bg-surface-page border border-border-subtle hover:border-border-control focus:border-action-primary text-small text-content-primary focus:outline-none transition-colors resize-y font-sans leading-relaxed"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {editableProfile.skills && editableProfile.skills.length > 0 && (
                        <div className="space-y-2 pt-2">
                          <span className="font-mono text-eyebrow uppercase tracking-wider text-content-tertiary font-semibold block">
                            Keywords &amp; Skills
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {editableProfile.skills.map((s, sIdx) => (
                              <span
                                key={sIdx}
                                className="px-2 py-0.5 rounded bg-status-strong-surface border border-status-strong-border font-mono text-eyebrow text-status-strong-content"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="py-8 text-center text-small text-content-tertiary">
                      Canonical resume preview is unavailable.
                    </div>
                  )}
                </div>
              )}

              <div className="h-24" />
            </div>
          </div>
        </div>
      </main>

      {/* "Trace read this wrong" Correction Modal */}
      <Dialog
        isOpen={Boolean(correctionTarget)}
        onClose={() => setCorrectionTarget(null)}
        title="Trace read this wrong"
        description="Specify what was extracted incorrectly from your resume. Your note is recorded locally for your review."
      >
        <div className="space-y-4 my-4">
          <div className="p-3 bg-surface-sunken rounded border border-border-subtle font-mono text-small text-content-secondary">
            <span className="font-semibold text-content-primary block mb-1">Parsed text:</span>
            &ldquo;{correctionTarget?.text}&rdquo;
          </div>
          <div>
            <label className="block text-small font-medium text-content-primary mb-1">
              Your factual correction
            </label>
            <textarea
              rows={3}
              value={correctionInput}
              onChange={(e) => setCorrectionInput(e.target.value)}
              placeholder="e.g. Achieved 40% latency reduction (not 14%), using Redis clusters and gRPC..."
              className="w-full p-2.5 rounded-(--radius-control) bg-surface-page border border-border-control text-small text-content-primary focus:outline-none focus:border-action-primary resize-none"
            />
          </div>
        </div>
        <div className="flex justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={() => setCorrectionTarget(null)}
            className="h-9 px-4 rounded-(--radius-control) border border-border-control text-small text-content-secondary hover:bg-surface-sunken cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!correctionInput.trim()}
            onClick={() => {
              if (correctionTarget && correctionInput.trim()) {
                setCorrections((prev) => ({
                  ...prev,
                  [correctionTarget.bulletId]: correctionInput.trim(),
                }));
                setCorrectionTarget(null);
                setCorrectionInput('');
              }
            }}
            className="h-9 px-4 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action text-small font-medium cursor-pointer disabled:opacity-50"
          >
            Save correction
          </button>
        </div>
      </Dialog>

      {/* Docked Bottom Diagnostic Action Bar */}
      <div className="sticky bottom-0 z-40 w-full bg-surface-page border-t border-border-subtle py-3">
        <div className="max-w-(--size-content-max) mx-auto px-6 sm:px-12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <div className="w-2.5 h-2.5 rounded-full bg-status-strong-mark" />
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 font-mono text-small">
              <span className="text-content-primary font-medium">
                {acceptedCount} of {diffs.length} diffs accepted
              </span>
              <span className="hidden sm:inline text-content-tertiary">·</span>
              <div className="flex items-center gap-1.5">
                <span className="text-content-tertiary">Baseline ATS:</span>
                <span className="text-status-strong-content font-bold">
                  {baselineAtsScore !== null ? `${baselineAtsScore}%` : 'Pending'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={generatingPdf}
              className="h-11 px-5 rounded-(--radius-control) border border-border-control bg-surface-raised text-content-primary font-sans text-small font-medium hover:bg-surface-sunken transition-colors inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {generatingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Download Resume PDF</span>
            </button>

            <button
              type="button"
              onClick={handleStartPractice}
              className="h-11 px-5 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action font-sans text-small font-medium transition-all inline-flex items-center gap-2 cursor-pointer active:scale-[0.99]"
            >
              <span>Practice for this role</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <WaitlistModal
        isOpen={waitlistOpen}
        onClose={() => setWaitlistOpen(false)}
      />
    </div>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

const GRAD_YEARS = ['2024', '2025', '2026', '2027', '2028'];
const BRANCH_CHIPS = ['MCA (AI)', 'B.Tech CSE', 'B.Tech IT', 'B.Sc. CS', 'BCA'];

export default function OnboardingPage() {
  const router = useRouter();
  const supabase = createClient();

  const [step, setStep] = useState<1 | 2>(1);
  const [gradYear, setGradYear] = useState('2026');
  const [branch, setBranch] = useState('');
  const [scoreValue, setScoreValue] = useState('');
  const [scoreScale, setScoreScale] = useState<'cgpa' | 'pct'>('cgpa');
  const [activeBacklogs, setActiveBacklogs] = useState<number>(0);

  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [rawJd, setRawJd] = useState('');
  const [showJdInput, setShowJdInput] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSaveEligibility = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push('/login');
        return;
      }

      const numericScore = parseFloat(scoreValue);
      const aggregatePct = Number.isNaN(numericScore)
        ? null
        : scoreScale === 'cgpa'
          ? Math.round(numericScore * 9.5 * 10) / 10
          : numericScore;

      const { error: updateErr } = await supabase
        .from('profiles')
        .update({
          grad_year: Number(gradYear),
          branch: branch.trim() || null,
          aggregate_pct: aggregatePct,
          active_backlogs: activeBacklogs,
          onboarding_completed: true,
        })
        .eq('id', user.id);

      if (updateErr) throw new Error(updateErr.message);
      setStep(2);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save eligibility profile');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUploadStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resumeFile) {
      setError('Select a PDF or DOCX resume first.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('resume', resumeFile);
      formData.append(
        'rawJd',
        rawJd.trim() || 'General Software & AI Engineer Baseline Profile'
      );

      const res = await fetch('/api/ingest', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to parse resume');

      router.push(rawJd.trim() ? `/prep/${data.applicationId}` : '/resumes');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to parse resume');
      setIsSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-zinc-900 antialiased">
      {/* Minimal Top Header */}
      <header className="flex h-14 items-center justify-between border-b border-zinc-200/80 bg-white px-6">
        <span className="text-base font-bold tracking-tight text-zinc-950">trace</span>
        <Link
          href="/dashboard"
          className="text-xs font-medium text-zinc-500 transition hover:text-zinc-900"
        >
          Skip to dashboard →
        </Link>
      </header>

      {/* Centered Card Container */}
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl rounded-2xl bg-white p-7 shadow-[0_8px_30px_rgba(0,0,0,0.04)] ring-1 ring-zinc-200/80 sm:p-9">
          {/* Progress Pill */}
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              Step {step} of 2
            </span>
            <div className="flex gap-1.5">
              <span className="h-1.5 w-8 rounded-full bg-indigo-600" />
              <span
                className={`h-1.5 w-8 rounded-full transition ${
                  step === 2 ? 'bg-indigo-600' : 'bg-zinc-200'
                }`}
              />
            </div>
          </div>

          {step === 1 ? (
            <div className="mt-6 space-y-6">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-zinc-950">
                  Set your eligibility baseline
                </h1>
                <p className="mt-1 text-sm text-zinc-500">
                  Trace automatically checks hard job criteria (grad year, branch, CGPA, backlogs) before you spend time tailoring.
                </p>
              </div>

              {/* 1. Graduation Year Pills */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-700">
                  Graduation Year
                </label>
                <div className="flex flex-wrap gap-2">
                  {GRAD_YEARS.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setGradYear(yr)}
                      className={`rounded-xl px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                        gradYear === yr
                          ? 'bg-indigo-50 text-indigo-700 ring-2 ring-indigo-600'
                          : 'bg-zinc-50 text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-100'
                      }`}
                    >
                      {yr}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Degree & Branch */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-700">
                  Degree &amp; Branch
                </label>
                <input
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="e.g., MCA (Artificial Intelligence) or B.Tech CSE"
                  className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-indigo-600 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {BRANCH_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setBranch(chip)}
                      className="rounded-md bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-200/80 cursor-pointer"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Aggregate & 4. Backlogs */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Aggregate Score
                  </label>
                  <div className="flex rounded-xl border border-zinc-300 p-1 focus-within:border-indigo-600">
                    <input
                      type="number"
                      step="0.01"
                      value={scoreValue}
                      onChange={(e) => setScoreValue(e.target.value)}
                      placeholder={scoreScale === 'cgpa' ? '8.4' : '82'}
                      className="w-full px-2.5 py-1.5 text-sm focus:outline-none"
                    />
                    <div className="flex shrink-0 rounded-lg bg-zinc-100 p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setScoreScale('cgpa')}
                        className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                          scoreScale === 'cgpa'
                            ? 'bg-white text-zinc-900 shadow-2xs'
                            : 'text-zinc-500'
                        }`}
                      >
                        CGPA
                      </button>
                      <button
                        type="button"
                        onClick={() => setScoreScale('pct')}
                        className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                          scoreScale === 'pct'
                            ? 'bg-white text-zinc-900 shadow-2xs'
                            : 'text-zinc-500'
                        }`}
                      >
                        %
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-zinc-700">
                    Active Backlogs
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: '0 Backlogs', value: 0 },
                      { label: '1+ Active', value: 1 },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setActiveBacklogs(opt.value)}
                        className={`rounded-xl py-2.5 text-xs font-semibold transition cursor-pointer ${
                          activeBacklogs === opt.value
                            ? 'bg-indigo-50 text-indigo-700 ring-2 ring-indigo-600'
                            : 'bg-zinc-50 text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {error && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between border-t border-zinc-100 pt-5">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(2);
                  }}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                >
                  Skip eligibility for now
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveEligibility}
                  className="rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? 'Saving...' : 'Continue →'}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-zinc-950">
                  How are you starting today?
                </h1>
                <p className="mt-1 text-sm text-zinc-500">
                  Lock your canonical source-of-truth profile so Trace never invents unverified experience.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Path A: Has Existing Resume */}
                <form
                  onSubmit={handleUploadStart}
                  className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-zinc-50/60 p-5"
                >
                  <div className="space-y-3">
                    <span className="inline-block rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      Fastest • &lt; 60 sec
                    </span>
                    <h2 className="text-base font-bold text-zinc-950">
                      I already have a resume
                    </h2>
                    <p className="text-xs leading-relaxed text-zinc-500">
                      Upload a PDF or DOCX to extract your canonical profile and check ATS fit against a job.
                    </p>

                    <input
                      type="file"
                      accept=".pdf,.docx"
                      onChange={(e) => setResumeFile(e.target.files?.[0] ?? null)}
                      className="block w-full rounded-xl border border-dashed border-zinc-300 bg-white p-2.5 text-xs text-zinc-700 file:mr-2.5 file:rounded-lg file:border-0 file:bg-zinc-900 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-white"
                    />

                    {!showJdInput ? (
                      <button
                        type="button"
                        onClick={() => setShowJdInput(true)}
                        className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                      >
                        + Paste a target job description now (optional)
                      </button>
                    ) : (
                      <textarea
                        rows={3}
                        value={rawJd}
                        onChange={(e) => setRawJd(e.target.value)}
                        placeholder="Paste job description to open Prep Room immediately..."
                        className="w-full rounded-xl border border-zinc-300 bg-white p-2.5 text-xs focus:border-indigo-600 focus:outline-none"
                      />
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSaving || !resumeFile}
                    className="mt-5 w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
                  >
                    {isSaving ? 'Extracting Profile...' : 'Upload & Continue →'}
                  </button>
                </form>

                {/* Path B: Build From Scratch */}
                <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5">
                  <div className="space-y-3">
                    <span className="inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                      ATS-Safe A4 Studio
                    </span>
                    <h2 className="text-base font-bold text-zinc-950">
                      I don’t have a resume yet
                    </h2>
                    <p className="text-xs leading-relaxed text-zinc-500">
                      Build a clean, single-column fresher resume from scratch using guided fact prompts—pre-filled with your {gradYear} {branch || 'degree'} details.
                    </p>
                  </div>

                  <Link
                    href="/resumes/new"
                    className="mt-5 block w-full rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-center text-xs font-semibold text-zinc-900 transition hover:bg-zinc-50"
                  >
                    Open Resume Studio →
                  </Link>
                </div>
              </div>

              {error && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </p>
              )}

              <div className="border-t border-zinc-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(1);
                  }}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                >
                  ← Back to eligibility details
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

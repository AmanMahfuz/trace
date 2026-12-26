'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { JdMatchAnimationCard } from '@/components/JdMatchAnimationCard';
import { Field, Select, Textarea } from '@/components/ui/FormControls';

export interface SavedResumeOption {
  id: string;
  label: string;
  isMaster?: boolean;
}

type ResumeMode = 'saved' | 'upload' | 'none';

export function NewJobForm({
  savedResumes,
  onClose,
  firstRun = false,
  initialResumeId,
  savedSummary,
}: {
  savedResumes: SavedResumeOption[];
  onClose?: () => void;
  firstRun?: boolean;
  initialResumeId?: string;
  savedSummary?: string;
}) {
  const router = useRouter();
  const defaultMasterId =
    initialResumeId ??
    savedResumes.find((r) => r.isMaster)?.id ??
    savedResumes.find((r) => !(r.label || '').includes('(Tailored)'))?.id ??
    savedResumes[0]?.id;
  const lockedResumeId = firstRun ? defaultMasterId : undefined;
  const isFirstRun = Boolean(firstRun && lockedResumeId && !onClose);

  const [mode, setMode] = useState<ResumeMode>(
    isFirstRun || savedResumes.length > 0 ? 'saved' : 'upload'
  );
  const [selectedId, setSelectedId] = useState<string>(
    lockedResumeId ?? defaultMasterId ?? 'auto'
  );
  const [file, setFile] = useState<File | null>(null);
  const [rawJd, setRawJd] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const lockedResume = savedResumes.find((r) => r.id === selectedId) ?? savedResumes[0];

  const submitIngest = async () => {
    if (submittingRef.current || loading) return;
    setError(null);

    const trimmedJd = rawJd.trim();
    if (trimmedJd.length < 30) {
      setError('Job description is too short (minimum 30 characters). Please paste the full JD.');
      return;
    }
    if (!isFirstRun && mode === 'upload' && !file) {
      setError('Please select a PDF or DOCX resume file.');
      return;
    }
    if (!isFirstRun && mode === 'none') {
      setError('Please build or upload a resume first.');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    let redirected = false;
    try {
      const fd = new FormData();
      fd.append('rawJd', trimmedJd);
      if (!isFirstRun && mode === 'upload' && file) {
        fd.append('resume', file);
      } else {
        fd.append('canonicalProfileId', lockedResumeId ?? (selectedId || 'auto'));
      }

      const res = await fetch('/api/ingest', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        applicationId?: string;
        error?: string;
        code?: string;
      };

      if (res.status === 401) {
        redirected = true;
        router.push('/login');
        return;
      }
      if (!res.ok || !data.applicationId) {
        if (data.code === 'INVALID_SIGNATURE' || data.code === 'EMPTY_DOCUMENT') {
          setError('Unreadable resume file. Please upload a valid text-based PDF or DOCX.');
        } else if (data.code === 'EMPTY_JD') {
          setError('Job description is too short to extract requirements. Please paste the full JD.');
        } else {
          setError(data.error || 'Could not analyze resume and job description.');
        }
        return;
      }

      redirected = true;
      router.push(`/prep/${data.applicationId}`);
    } catch {
      setError('Network error while analyzing. Please try again.');
    } finally {
      if (!redirected) {
        submittingRef.current = false;
        setLoading(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitIngest();
  };

  const formContent = (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl bg-white border border-[#BDC9C6] p-6 sm:p-8 flex flex-col gap-6"
    >
      {/* First-Run Locked Resume Card */}
      {isFirstRun && lockedResume ? (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-[#181C1C]">Base resume (preselected)</span>
          <div className="rounded-xl border border-[#005C55] bg-[#E8F3F0] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-9 h-9 rounded-lg bg-[#005C55] text-white inline-flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  lock
                </span>
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[14px] font-semibold text-[#003733] truncate">
                    {lockedResume.label}
                  </p>
                  <span className="px-2 py-0.5 rounded-full bg-white text-[#005C55] font-mono text-[10px] uppercase tracking-wider font-semibold">
                    Locked
                  </span>
                </div>
                {savedSummary && (
                  <p className="text-[12px] text-[#3E4947] truncate mt-0.5">{savedSummary}</p>
                )}
              </div>
            </div>

            <Link
              href={`/resumes/${lockedResume.id}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] text-[12px] font-medium shrink-0 transition-colors"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                edit
              </span>
              <span>Edit resume first</span>
            </Link>
          </div>
        </div>
      ) : (
        /* Standard Resume Choice Radio Cards */
        <div className="flex flex-col gap-2.5">
          <span className="text-[13px] font-medium text-[#181C1C]">Resume to match against</span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              {
                id: 'saved' as const,
                title: savedResumes.length > 0 ? 'Base resume' : 'Saved resume',
                sub: savedResumes.length > 0 ? 'Preselected · Ready' : 'None saved yet',
                disabled: savedResumes.length === 0,
              },
              {
                id: 'upload' as const,
                title: 'Upload new',
                sub: 'PDF or DOCX file',
                disabled: false,
              },
              {
                id: 'none' as const,
                title: 'No resume yet',
                sub: 'Build in Resume Studio',
                disabled: false,
              },
            ].map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => setMode(opt.id)}
                  className={`text-left rounded-lg border p-3 flex items-start gap-2.5 transition-colors disabled:opacity-45 ${
                    active
                      ? 'border-[#005C55] bg-[#E8F3F0]'
                      : 'border-[#BDC9C6] bg-white hover:bg-[#F1F4F3]'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      active ? 'border-[#005C55]' : 'border-[#6E7977]'
                    }`}
                  >
                    {active && <span className="w-2 h-2 rounded-full bg-[#005C55]" />}
                  </span>
                  <div>
                    <p
                      className={`text-[13px] font-medium ${
                        active ? 'text-[#003733]' : 'text-[#181C1C]'
                      }`}
                    >
                      {opt.title}
                    </p>
                    <p className="text-[12px] text-[#3E4947]">{opt.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {mode === 'saved' && savedResumes.length > 0 && (
            <Field label="Choose resume" htmlFor="saved-resume-select" className="mt-2">
              <Select
                id="saved-resume-select"
                name="canonicalProfileId"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {savedResumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                    {r.id === defaultMasterId ? ' (Default)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {mode === 'upload' && (
            <Field label="Upload PDF or DOCX resume" htmlFor="job-resume-upload" className="mt-2">
              <input
                id="job-resume-upload"
                name="resume"
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full text-[13px] text-[#3E4947] file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border file:border-[#BDC9C6] file:text-[13px] file:font-medium file:bg-white file:text-[#181C1C] hover:file:bg-[#F1F4F3]"
              />
            </Field>
          )}

          {mode === 'none' && (
            <div className="mt-2 p-3.5 rounded-lg bg-[#E8F3F0] border border-[#005C55]/25 flex items-center justify-between gap-3">
              <span className="text-[13px] text-[#003733]">
                Build a clean ATS-ready resume first, then come back to match your JD.
              </span>
              <Link
                href="/resumes/new"
                className="px-3.5 py-1.5 rounded-lg bg-[#005C55] text-white text-[13px] font-medium hover:bg-[#0F766E] shrink-0"
              >
                Build Resume
              </Link>
            </div>
          )}
        </div>
      )}

      {/* JD Textarea */}
      <div className="flex flex-col pt-4 border-t border-[#EBEFED]">
        <Field
          htmlFor="jd-input"
          label={
            <span className="flex items-center justify-between gap-2 w-full">
              <span>
                Job description <span className="text-[#BA1A1A]" aria-hidden="true">*</span>
              </span>
              <span className="font-mono text-[12px] text-[#3E4947] tabular-nums">
                {rawJd.length.toLocaleString()} chars
              </span>
            </span>
          }
        >
          <Textarea
            id="jd-input"
            rows={7}
            required
            value={rawJd}
            onChange={(e) => setRawJd(e.target.value)}
            placeholder="Paste the full job description here (minimum 30 characters)..."
          />
        </Field>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg bg-[#FFDAD6] border border-[#BA1A1A]/25 text-[13px] text-[#93000A] flex flex-wrap items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void submitIngest()}
            className="px-3 py-1 rounded-lg bg-white border border-[#BA1A1A]/30 text-[#93000A] hover:bg-[#FFF5F5] text-[12px] font-semibold shrink-0 disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#EBEFED]">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3] text-[14px] font-medium transition-colors"
          >
            Cancel
          </button>
        ) : isFirstRun ? (
          <Link
            href="/dashboard"
            className="px-4 py-2 rounded-lg border border-[#BDC9C6] bg-white text-[#3E4947] hover:text-[#181C1C] hover:bg-[#F1F4F3] text-[14px] font-medium transition-colors"
          >
            Skip for now
          </Link>
        ) : (
          <Link
            href="/jobs"
            className="px-4 py-2 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3] text-[14px] font-medium transition-colors"
          >
            Cancel
          </Link>
        )}
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium disabled:opacity-50 transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            fact_check
          </span>
          <span>
            {loading ? 'Analysing…' : 'Analyse match'}
          </span>
        </button>
      </div>
    </form>
  );

  if (onClose && loading) {
    return (
      <div className="fixed inset-0 z-50 bg-[#F7FAF8] overflow-y-auto">
        <AppShell active="new" activeResumeId={lockedResume?.id} activeResumeTitle={lockedResume?.label}>
          <div className="p-6 sm:p-8 max-w-[920px] mx-auto flex flex-col gap-6">
            <header>
              <h1 className="font-display text-[32px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#181C1C]">
                Matching job description
              </h1>
              <p className="text-[14px] text-[#3E4947] mt-1">
                Extracting exact requirements and auditing your resume for fact-locked tailoring.
              </p>
            </header>
            <JdMatchAnimationCard
              rawJd={rawJd}
              resumeLabel={lockedResume?.label || file?.name || 'Master Resume'}
            />
          </div>
        </AppShell>
      </div>
    );
  }

  if (onClose) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-job-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#181C1C]/40 backdrop-blur-[2px] overflow-y-auto"
      >
        <div className="w-full max-w-[680px] max-h-[90vh] overflow-y-auto rounded-xl bg-white border border-[#BDC9C6] shadow-xl p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-[#EBEFED] pb-3">
            <h2 id="add-job-modal-title" className="font-display text-[22px] font-bold text-[#181C1C]">
              Add a job
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="w-8 h-8 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] flex items-center justify-center hover:bg-[#F1F4F3] transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
          {formContent}
        </div>
      </div>
    );
  }

  return (
    <AppShell active="new" activeResumeId={lockedResume?.id} activeResumeTitle={lockedResume?.label}>
      <div className="p-6 sm:p-8 max-w-[920px] flex flex-col gap-6">
        {isFirstRun && (
          <div
            role="status"
            className="rounded-xl bg-[#CCFBF1] border border-[#0F766E]/30 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <span
                className="material-symbols-outlined text-[20px] text-[#0F766E] shrink-0"
                aria-hidden="true"
              >
                check_circle
              </span>
              <div>
                <p className="text-[14px] font-semibold text-[#115E59]">Resume saved</p>
                {savedSummary && (
                  <p className="text-[12px] text-[#003733]">{savedSummary}</p>
                )}
              </div>
            </div>
            <Link
              href="/dashboard"
              className="text-[13px] font-medium text-[#005C55] hover:underline"
            >
              Skip for now →
            </Link>
          </div>
        )}

        <header className="flex items-center justify-between gap-4">
          <div>
            {!isFirstRun && (
              <Link
                href="/jobs"
                className="inline-flex items-center gap-1 text-[13px] text-[#3E4947] hover:text-[#181C1C] mb-1.5"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  arrow_back
                </span>
                <span>Back to Jobs</span>
              </Link>
            )}
            <h1 className="font-display text-[32px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#181C1C]">
              {isFirstRun ? 'Match your first job' : 'Add a job'}
            </h1>
            <p className="text-[14px] text-[#3E4947] mt-1">
              Paste the full job description. Trace extracts exact requirements and matches them against your saved resume.
            </p>
          </div>
        </header>

        {loading ? (
          <JdMatchAnimationCard
            rawJd={rawJd}
            resumeLabel={lockedResume?.label || file?.name || 'Master Resume'}
          />
        ) : (
          formContent
        )}
      </div>
    </AppShell>
  );
}

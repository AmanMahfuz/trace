'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { JdMatchAnimationCard } from '@/components/JdMatchAnimationCard';
import { NewJobForm, type SavedResumeOption } from '@/components/NewJobForm';
import { Textarea } from '@/components/ui/FormControls';

export function DashboardQuickTailor({
  latestResumeId,
  latestResumeTitle,
  savedResumes = [],
}: {
  latestResumeId?: string;
  latestResumeTitle?: string;
  savedResumes?: SavedResumeOption[];
}) {
  const router = useRouter();
  const [rawJd, setRawJd] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const submittingRef = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || loading) return;
    setError(null);

    if (!latestResumeId) {
      setModalOpen(true);
      return;
    }

    const trimmedJd = rawJd.trim();
    if (trimmedJd.length < 30) {
      setError('Job description is too short (minimum 30 characters). Please paste the full JD.');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('rawJd', trimmedJd);
      fd.append('canonicalProfileId', latestResumeId);

      const res = await fetch('/api/ingest', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as {
        applicationId?: string;
        error?: string;
        code?: string;
      };

      if (res.status === 401) {
        router.push('/login');
        return;
      }
      if (!res.ok || !data.applicationId) {
        setError(data.error || 'Could not analyze resume and job description.');
        return;
      }

      router.push(`/prep/${data.applicationId}`);
    } catch {
      setError('Network error while analyzing. Please try again.');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Quick Tailor Intake"
      className="bg-surface border border-outline p-space-5 flex flex-col gap-space-3"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-space-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-2">
          <h2 className="font-title text-title-sm text-obsidian">
            Tailor Resume &amp; Spin Up Arena for a Role
          </h2>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="font-mono text-mono-xs text-primary hover:text-on-primary-container transition-colors duration-state-change text-left sm:text-right"
          >
            Using: {latestResumeTitle || 'No resume selected'} (Change)
          </button>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-space-3">
          <Textarea
            rows={2}
            value={rawJd}
            onChange={(e) => setRawJd(e.target.value)}
            placeholder="Paste a full job description or LinkedIn / Wellfound / company careers URL..."
            className="flex-1 min-h-[56px] resize-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="h-11 shrink-0 inline-flex items-center justify-center gap-space-2 px-space-5 rounded-full bg-primary text-on-primary hover:bg-obsidian font-label text-label-md font-semibold transition-colors duration-state-change disabled:opacity-50"
          >
            <span>{loading ? 'Analyzing…' : 'Analyze & Tailor'}</span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="font-body text-body-sm text-on-error-container bg-error-container border border-error/25 rounded-md px-space-3 py-space-2 flex items-center justify-between gap-space-3"
          >
            <span>{error}</span>
            <button
              type="submit"
              disabled={loading}
              className="shrink-0 font-semibold underline hover:no-underline"
            >
              Retry
            </button>
          </div>
        )}
      </form>

      {loading && (
        <div className="fixed inset-0 z-50 bg-[#F7FAF8] overflow-y-auto">
          <AppShell active="new" activeResumeId={latestResumeId} activeResumeTitle={latestResumeTitle}>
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
                resumeLabel={latestResumeTitle || 'Master Resume'}
              />
            </div>
          </AppShell>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50">
          <NewJobForm savedResumes={savedResumes} onClose={() => setModalOpen(false)} />
        </div>
      )}
    </section>
  );
}

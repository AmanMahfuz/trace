'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Select, TextInput } from '@/components/ui/FormControls';

export interface PracticeResumeOption {
  id: string;
  label: string;
  defaultRole?: string;
}

export function PracticeFromResumeButton({
  resumes,
  defaultResumeId,
  defaultRole = '',
  label = 'Practice without JD',
  variant = 'secondary',
}: {
  resumes: PracticeResumeOption[];
  defaultResumeId?: string;
  defaultRole?: string;
  label?: string;
  variant?: 'primary' | 'secondary' | 'compact';
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [resumeId, setResumeId] = useState(defaultResumeId || resumes[0]?.id || '');
  const [roleTitle, setRoleTitle] = useState(
    defaultRole || resumes[0]?.defaultRole || 'Software Developer'
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (resumes.length === 0) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRole = roleTitle.trim();
    if (!resumeId || cleanRole.length < 2) {
      setError('Pick a resume and enter a target role title.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/interview/practice-from-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resumeId, roleTitle: cleanRole }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        applicationId?: string;
        error?: string;
      };
      if (!res.ok || !data.applicationId) {
        setError(data.error || `Could not start practice (HTTP ${res.status}).`);
        setSubmitting(false);
        return;
      }
      setOpen(false);
      router.push(`/arena/${data.applicationId}/setup`);
    } catch {
      setError('Network error starting practice interview. Please try again.');
      setSubmitting(false);
    }
  };

  const buttonClass =
    variant === 'primary'
      ? 'inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium transition-colors'
      : variant === 'compact'
        ? 'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-outline bg-surface hover:bg-surface-subtle text-[12.5px] font-medium text-obsidian transition-colors whitespace-nowrap shrink-0'
        : 'inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#BDC9C6] bg-white hover:bg-[#F1F4F3] text-[#181C1C] text-[14px] font-medium transition-colors';

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClass}>
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          record_voice_over
        </span>
        <span>{label}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Practice interview from resume"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-[#BDC9C6] bg-white p-6 shadow-xl flex flex-col gap-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-[19px] font-semibold text-[#181C1C]">
                  Practice from your resume
                </h2>
                <p className="text-[13px] text-[#3E4947] mt-0.5">
                  No job description needed. The interviewer probes your real projects, metrics, and listed-only skills.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setOpen(false)}
                className="text-[#3E4947] hover:text-[#181C1C] p-1"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
              {resumes.length > 1 && (
                <label className="flex flex-col gap-1 text-[12.5px] font-medium text-[#181C1C]">
                  <span>Resume</span>
                  <Select
                    id="practice-resume-select"
                    name="practiceResumeId"
                    value={resumeId}
                    onChange={(e) => setResumeId(e.target.value)}
                  >
                    {resumes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </Select>
                </label>
              )}

              <label className="flex flex-col gap-1 text-[12.5px] font-medium text-[#181C1C]">
                <span>Target role</span>
                <TextInput
                  id="practice-role-title"
                  name="practiceRoleTitle"
                  type="text"
                  required
                  placeholder="e.g. Junior Backend Developer"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                />
              </label>

              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700"
                >
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-9 px-4 rounded-lg border border-[#BDC9C6] text-[13px] font-medium text-[#181C1C] hover:bg-[#F1F4F3]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-9 px-4 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[13px] font-medium disabled:opacity-50"
                >
                  {submitting ? 'Setting up…' : 'Open Interview Setup →'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

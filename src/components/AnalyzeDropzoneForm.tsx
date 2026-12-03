'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function AnalyzeDropzoneForm() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [rawJd, setRawJd] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !rawJd.trim()) {
      setError('Upload a PDF/DOCX resume and paste the job description.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('resume', file);
      formData.append('rawJd', rawJd);
      if (jobUrl.trim()) formData.append('jobUrl', jobUrl.trim());

      const res = await fetch('/api/ingest', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to analyze resume and job description');
      }

      router.push(`/prep/${data.applicationId}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unexpected error');
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div>
        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600">
          1. Canonical Resume (PDF or DOCX)
        </label>
        <input
          type="file"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="mt-2 block w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-700 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-zinc-800"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600">
          2. Job Posting URL (Optional)
        </label>
        <input
          type="url"
          value={jobUrl}
          onChange={(e) => setJobUrl(e.target.value)}
          placeholder="https://company.com/careers/role"
          className="mt-1.5 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600">
          3. Job Description
        </label>
        <textarea
          rows={6}
          value={rawJd}
          onChange={(e) => setRawJd(e.target.value)}
          placeholder="Paste the full job description here..."
          className="mt-1.5 w-full rounded-lg border border-zinc-300 p-3 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
        />
      </div>

      {error && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50"
      >
        {isSubmitting ? 'Extracting Canonical Profile & Gaps...' : 'Analyze & Open Prep Room'}
      </button>
    </form>
  );
}

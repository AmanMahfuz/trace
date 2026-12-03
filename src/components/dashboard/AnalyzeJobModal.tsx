'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export interface SavedResumeOption {
  id: string;
  title: string;
  is_active: boolean;
  skill_count: number;
}

export function AnalyzeJobModal({
  isOpen,
  onClose,
  savedResumes,
}: {
  isOpen: boolean;
  onClose: () => void;
  savedResumes: SavedResumeOption[];
}) {
  const router = useRouter();
  const hasSaved = savedResumes.length > 0;

  const [sourceMode, setSourceMode] = useState<'saved' | 'upload'>(
    hasSaved ? 'saved' : 'upload'
  );
  const [selectedResumeId, setSelectedResumeId] = useState<string>('auto');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [rawJd, setRawJd] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawJd.trim()) {
      setError('Paste a job description or job link first.');
      return;
    }
    if (sourceMode === 'upload' && !resumeFile) {
      setError('Select a PDF resume or switch to Use Saved Resume.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('rawJd', rawJd.trim());

      if (sourceMode === 'upload' && resumeFile) {
        formData.append('resume', resumeFile);
      } else {
        formData.append('canonicalProfileId', selectedResumeId);
      }

      const res = await fetch('/api/ingest', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Failed to analyze job');

      onClose();
      router.push(`/prep/${data.applicationId}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to analyze job');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-zinc-950">Analyze a new job</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Compare against your saved resumes, auto-pick the strongest ATS fit, and generate truthful bullet diffs before exporting a PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleAnalyze} className="mt-5 space-y-4">
          {/* Resume Source Switcher */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-zinc-700">
                Resume Source
              </label>
              {hasSaved && (
                <div className="flex rounded-lg bg-zinc-100 p-0.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setSourceMode('saved')}
                    className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                      sourceMode === 'saved'
                        ? 'bg-white text-zinc-900 shadow-2xs'
                        : 'text-zinc-500'
                    }`}
                  >
                    Saved Resumes ({savedResumes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceMode('upload')}
                    className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                      sourceMode === 'upload'
                        ? 'bg-white text-zinc-900 shadow-2xs'
                        : 'text-zinc-500'
                    }`}
                  >
                    Upload New PDF
                  </button>
                </div>
              )}
            </div>

            {sourceMode === 'saved' && hasSaved ? (
              <select
                value={selectedResumeId}
                onChange={(e) => setSelectedResumeId(e.target.value)}
                className="w-full rounded-xl border border-zinc-300 bg-zinc-50/60 px-3 py-2.5 text-xs font-medium text-zinc-900 focus:border-indigo-600 focus:bg-white focus:outline-none"
              >
                <option value="auto">
                  Auto-select best ATS match across all {savedResumes.length} saved resumes
                </option>
                {savedResumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title} ({r.skill_count} skills){r.is_active ? ' — Active Master' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="file"
                accept=".pdf,.docx"
                onChange={(e) => setResumeFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-xl border border-dashed border-zinc-300 bg-zinc-50/60 p-2.5 text-xs text-zinc-700 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white"
              />
            )}
          </div>

          {/* Job URL or Description */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-zinc-700">
              Job URL or Description
            </label>
            <textarea
              rows={5}
              value={rawJd}
              onChange={(e) => setRawJd(e.target.value)}
              placeholder="Paste job link or full job requirements..."
              className="w-full rounded-xl border border-zinc-300 p-3 text-xs leading-relaxed text-zinc-900 focus:border-indigo-600 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-zinc-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? 'Matching & Scoring...' : 'Start Analysis'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

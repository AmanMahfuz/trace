'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function DuplicateResumeButton({
  resumeId,
  variant = 'button',
}: {
  resumeId: string;
  variant?: 'button' | 'link';
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDuplicate = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/resumes/${resumeId}/duplicate`, {
        method: 'POST',
      });
      const data = (await res.json().catch(() => ({}))) as {
        resumeId?: string;
        error?: string;
      };
      if (!res.ok || !data.resumeId) {
        setError(data.error || 'Could not duplicate resume.');
        return;
      }
      router.push(`/resumes/${encodeURIComponent(data.resumeId)}`);
    } catch {
      setError('Network error duplicating resume.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleDuplicate()}
        className={
          variant === 'link'
            ? 'text-[13px] font-medium text-[#3E4947] hover:text-[#181C1C] disabled:opacity-50'
            : 'inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-white border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] text-[13px] font-medium transition-colors disabled:opacity-50'
        }
      >
        {loading ? 'Copying…' : 'Duplicate'}
      </button>
      {error && (
        <span role="alert" className="text-[11px] text-[#9F1239] mt-0.5">
          {error}
        </span>
      )}
    </span>
  );
}

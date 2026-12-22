'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function DeleteEntityButton({
  endpoint,
  label = 'Delete',
  ariaLabel,
  onDeleted,
  className,
}: {
  endpoint: string;
  label?: string;
  ariaLabel?: string;
  onDeleted?: () => void;
  className?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(endpoint, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Delete failed.');
        setConfirming(false);
        return;
      }
      setConfirming(false);
      onDeleted?.();
      router.refresh();
    } catch {
      setError('Network error.');
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  };

  if (confirming) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <button
          type="button"
          disabled={deleting}
          onClick={handleDelete}
          className="px-2 py-1 rounded-md bg-[#9F1239] text-white hover:bg-[#881337] text-[11px] font-medium disabled:opacity-50 transition-colors"
        >
          {deleting ? 'Deleting…' : 'Confirm'}
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => setConfirming(false)}
          className="px-2 py-1 rounded-md border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3] text-[11px] font-medium"
        >
          Cancel
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        aria-label={ariaLabel || label}
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
        className={
          className ||
          'inline-flex items-center px-2.5 py-1 rounded-lg border border-[#FECDD3] bg-white text-[#9F1239] hover:bg-[#FFE4E6] text-[12px] font-medium transition-colors'
        }
      >
        {label}
      </button>
      {error && (
        <span className="text-[11px] text-[#9F1239]" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

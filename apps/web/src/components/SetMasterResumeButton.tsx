'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function SetMasterResumeButton({ resumeId }: { resumeId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleClick = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch('/api/resumes/set-active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: resumeId, sourceTable: 'resumes' }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      disabled={loading}
      onClick={handleClick}
      className="text-[12px] font-medium text-[#005C55] hover:underline disabled:opacity-50"
    >
      {loading ? 'Setting…' : 'Set as Master'}
    </button>
  );
}

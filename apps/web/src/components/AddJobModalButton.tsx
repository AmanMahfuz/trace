'use client';

import { useRef, useState } from 'react';
import { NewJobForm, type SavedResumeOption } from '@/components/NewJobForm';

export function AddJobModalButton({
  savedResumes,
  initialResumeId,
  label = 'Add a job',
  icon = 'add',
  className = 'inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[14px] font-medium transition-colors',
}: {
  savedResumes: SavedResumeOption[];
  initialResumeId?: string;
  label?: string;
  icon?: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const handleClose = () => {
    setOpen(false);
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        className={className}
      >
        {icon ? (
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <span>{label}</span>
      </button>

      {open && (
        <NewJobForm
          savedResumes={savedResumes}
          initialResumeId={initialResumeId}
          onClose={handleClose}
        />
      )}
    </>
  );
}

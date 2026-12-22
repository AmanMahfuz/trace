import React from 'react';

interface TraceLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showBadge?: boolean;
  className?: string;
}

const SIZES = {
  sm: { box: 22, text: 'text-[15px]' },
  md: { box: 26, text: 'text-[17px]' },
  lg: { box: 32, text: 'text-[21px]' },
};

export function TraceLogo({
  size = 'md',
  showBadge = false,
  className = '',
}: TraceLogoProps) {
  const { box, text } = SIZES[size];

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={box}
        height={box}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Obsidian Rounded Frame */}
        <rect x="1.5" y="1.5" width="25" height="25" rx="6.5" fill="#0F172A" />
        {/* Master Resume Baseline Line */}
        <rect x="7" y="8" width="14" height="2.2" rx="1.1" fill="#94A3B8" />
        {/* Indigo Precision Diff Line */}
        <rect x="7" y="12.9" width="10" height="2.2" rx="1.1" fill="#6366F1" />
        {/* Emerald Verified Match Check Accent */}
        <circle cx="20" cy="14" r="1.6" fill="#10B981" />
        {/* Bottom Alignment Bar */}
        <rect x="7" y="17.8" width="14" height="2.2" rx="1.1" fill="#F8FAFC" />
      </svg>

      <span className={`font-headline font-bold tracking-[-0.03em] text-slate-900 ${text}`}>
        trace
      </span>

      {showBadge && (
        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-medium uppercase tracking-wider text-slate-600">
          Verified
        </span>
      )}
    </span>
  );
}

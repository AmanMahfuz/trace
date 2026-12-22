'use client';

export function ResumeExtractionAnimationCard({
  fileName,
  fileSizeKb,
  elapsedMs,
  scanStage,
  onCancel,
}: {
  fileName: string;
  fileSizeKb: number;
  elapsedMs: number;
  scanStage: number;
  onCancel: () => void;
}) {
  const progressPct =
    scanStage === 0 ? 15 : scanStage === 1 ? 40 : scanStage === 2 ? 68 : scanStage === 3 ? 88 : 96;

  const statusText =
    scanStage === 0
      ? 'Reading PDF layout & contact links...'
      : scanStage === 1
        ? 'Detecting experience, dates & bullets...'
        : scanStage === 2
          ? 'Parsing projects & education verbatim...'
          : 'Matching skills & running verbatim guard...';

  const completedBlocks = Math.min(4, scanStage + 1);

  return (
    <div className="rounded-xl bg-white border border-[#BDC9C6] overflow-hidden flex flex-col max-w-4xl">
      {/* Top Header */}
      <div className="px-6 py-4 border-b border-[#BDC9C6] bg-[#F1F4F3] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#E8F3F0] text-[#003733] inline-flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
              description
            </span>
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-[#181C1C]">
                {fileName}
              </span>
              <span className="font-mono text-[11px] text-[#3E4947]">
                {fileSizeKb} KB
              </span>
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="w-2 h-2 rounded-full bg-[#005C55] dot-pulse" aria-hidden="true" />
              <span className="text-[12px] text-[#3E4947]">{statusText}</span>
            </div>
          </div>
        </div>

        <span className="font-mono text-[12px] text-[#3E4947] bg-[#EBEFED] px-2.5 py-1 rounded-full tabular-nums">
          {(elapsedMs / 1000).toFixed(1).padStart(4, '0')}s
        </span>
      </div>

      {/* Thin 4px Progress Bar */}
      <div className="w-full h-1 bg-[#EBEFED] overflow-hidden">
        <div
          className="h-full bg-[#005C55] transition-all duration-300 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Split Extraction Stage */}
      <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch bg-[#F7FAF8]">
        {/* Left 5 Cols: Source PDF Sheet with Scan Beam */}
        <div className="md:col-span-5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#3E4947] uppercase tracking-wider">
              Source Document
            </span>
            <span className="font-mono text-[11px] text-[#3E4947] tabular-nums">
              {completedBlocks} / 4 blocks
            </span>
          </div>

          <div className="relative rounded-lg bg-white border border-[#BDC9C6] p-4 flex flex-col gap-2.5 overflow-hidden flex-1 min-h-[270px]">
            <div
              aria-hidden="true"
              className="scan-beam absolute inset-x-0 -top-12 h-12 pointer-events-none z-10"
            />

            {[
              { title: 'Profile & Contact', tag: 'PROFILE', sub: 'Name · Email · Phone · Links' },
              { title: 'Experience & Dates', tag: 'EXP', sub: 'Roles · Companies · Verbatim dates' },
              { title: 'Projects & Education', tag: 'PROJ', sub: 'Projects · Degrees · Scores' },
              { title: 'Skills & Extras', tag: 'SKILLS', sub: 'Tools · Certifications · Achievements' },
            ].map((block, idx) => {
              const isReading = scanStage === idx;
              const isDone = scanStage > idx;
              return (
                <div
                  key={block.tag}
                  className={`relative z-0 rounded p-2.5 border transition-colors duration-200 ${
                    isReading
                      ? 'bg-[#E8F3F0] border-[#0F766E]'
                      : isDone
                        ? 'bg-[#F1F4F3] border-transparent'
                        : 'bg-white border-transparent opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#181C1C]">{block.title}</span>
                    {(isReading || isDone) && (
                      <span className="font-mono text-[10px] text-[#005C55] font-bold">
                        {block.tag}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#3E4947] mt-0.5">{block.sub}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right 7 Cols: Extracted Structured Cards */}
        <div className="md:col-span-7 flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#3E4947] uppercase tracking-wider">
              Extracted Master Resume
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EBEFED] text-[#3E4947] text-[11px] font-medium">
              <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                verified_user
              </span>
              <span>Verbatim guard active</span>
            </span>
          </div>

          <div className="flex flex-col gap-2.5 flex-1 justify-between">
            {[
              {
                label: 'Profile & Links',
                activeText: 'Extracting name, email, phone & URLs…',
                doneText: 'Contact & links preserved',
                badge: 'Verified',
              },
              {
                label: 'Experience',
                activeText: 'Reading roles, dates & bullets…',
                doneText: 'Roles & dates locked verbatim',
                badge: 'Verbatim',
              },
              {
                label: 'Projects & Education',
                activeText: 'Parsing projects, degrees & scores…',
                doneText: 'Projects & degrees extracted',
                badge: 'Verbatim',
              },
              {
                label: 'Skills & Certifications',
                activeText: 'Categorizing technical skills…',
                doneText: 'Skills ready for review',
                badge: 'Ready',
              },
            ].map((card, idx) => {
              const isDone = scanStage > idx;
              const isActive = scanStage === idx;
              return (
                <div
                  key={card.label}
                  className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-3 transition-all duration-200 ${
                    isDone
                      ? 'bg-white border-[#BDC9C6]'
                      : isActive
                        ? 'bg-white border-[#005C55]'
                        : 'bg-[#F1F4F3] border-dashed border-[#BDC9C6] opacity-75'
                  }`}
                >
                  <div className="flex flex-col min-w-0">
                    <span className="text-[11px] font-medium text-[#3E4947]">{card.label}</span>
                    <span className="text-[13px] font-medium text-[#181C1C] truncate">
                      {isDone ? card.doneText : isActive ? card.activeText : 'Waiting for parser…'}
                    </span>
                  </div>
                  {isDone ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#CCFBF1] text-[#115E59] text-[11px] font-medium shrink-0">
                      <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                        check_circle
                      </span>
                      <span>{card.badge}</span>
                    </span>
                  ) : isActive ? (
                    <span className="px-2 py-0.5 rounded-full bg-[#E8F3F0] text-[#003733] font-mono text-[10px] font-semibold shrink-0">
                      PARSING
                    </span>
                  ) : (
                    <span className="font-mono text-[10px] text-[#6E7977] shrink-0">PENDING</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Summary Bar */}
      <div className="px-6 py-3 border-t border-[#BDC9C6] bg-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[12px] text-[#3E4947]">
          <span className="material-symbols-outlined text-[16px] text-[#005C55]" aria-hidden="true">
            shield
          </span>
          <span>Extracting verbatim claims without inventing details…</span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-[12px] font-medium text-[#3E4947] hover:text-[#181C1C]"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

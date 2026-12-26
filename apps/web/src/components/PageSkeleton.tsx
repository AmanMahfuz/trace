export function AppPageSkeleton({ titleWidth = 'w-44' }: { titleWidth?: string }) {
  return (
    <div className="min-h-screen w-full bg-[#F7FAF8] flex">
      {/* Sidebar placeholder */}
      <aside className="hidden md:flex w-[228px] shrink-0 border-r border-[#BDC9C6] bg-white p-4 flex-col gap-4">
        <div className="h-7 w-24 rounded bg-[#EBEFED] animate-pulse" />
        <div className="flex flex-col gap-2 pt-2">
          <div className="h-9 w-full rounded-lg bg-[#EBEFED] animate-pulse" />
          <div className="h-9 w-full rounded-lg bg-[#F1F4F3] animate-pulse" />
          <div className="h-9 w-full rounded-lg bg-[#F1F4F3] animate-pulse" />
          <div className="h-9 w-full rounded-lg bg-[#F1F4F3] animate-pulse" />
        </div>
      </aside>

      {/* Main content placeholder */}
      <main className="flex-1 p-6 sm:p-8 max-w-[1200px] flex flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className={`h-8 ${titleWidth} rounded-lg bg-[#EBEFED] animate-pulse`} />
            <div className="h-4 w-72 rounded bg-[#F1F4F3] animate-pulse" />
          </div>
          <div className="h-10 w-32 rounded-lg bg-[#EBEFED] animate-pulse" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="h-24 rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
          <div className="h-24 rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
          <div className="h-24 rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
        </div>

        <div className="h-64 rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
      </main>
    </div>
  );
}

export function StudioPageSkeleton() {
  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F7FAF8]">
      <header className="bg-white border-b border-[#BDC9C6] px-6 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-7 w-20 rounded bg-[#EBEFED] animate-pulse" />
          <div className="h-8 w-36 rounded bg-[#F1F4F3] animate-pulse" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-24 rounded-full bg-[#EBEFED] animate-pulse" />
          <div className="h-8 w-32 rounded-full bg-[#E8F3F0] animate-pulse" />
        </div>
      </header>

      <div className="bg-[#F1F4F3] border-b border-[#BDC9C6] px-6 py-2 flex items-center gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-7 w-20 rounded-full bg-white border border-[#BDC9C6] animate-pulse" />
        ))}
      </div>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 h-[560px] rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
        <div className="lg:col-span-6 h-[680px] rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
      </main>
    </div>
  );
}

export function PrepPageSkeleton() {
  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F7FAF8]">
      <header className="bg-white border-b border-[#BDC9C6] px-6 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-7 w-48 rounded bg-[#EBEFED] animate-pulse" />
          <div className="h-6 w-24 rounded-full bg-[#E8F3F0] animate-pulse" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-8 w-28 rounded-full bg-[#EBEFED] animate-pulse" />
          <div className="h-8 w-32 rounded-full bg-[#E8F3F0] animate-pulse" />
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 h-[680px] rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
        <div className="lg:col-span-6 h-[680px] rounded-xl bg-white border border-[#BDC9C6] animate-pulse" />
      </main>
    </div>
  );
}

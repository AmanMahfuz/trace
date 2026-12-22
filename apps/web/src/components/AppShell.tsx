import Link from 'next/link';
import { SignOutButton } from '@/components/SignOutButton';
import { TraceLogo } from '@/components/TraceLogo';

export function AppShell({
  active = 'home',
  activeResumeId,
  activeResumeTitle,
  latestApplicationId,
  userName,
  userEmail,
  children,
}: {
  active?: 'home' | 'new' | 'resume' | 'arena' | 'scorecards' | 'drills' | 'settings';
  activeResumeId?: string;
  activeResumeTitle?: string;
  latestApplicationId?: string;
  resumeCount?: number;
  jobCount?: number;
  arenaCount?: number;
  drillCount?: number;
  atsScore?: number | null;
  userName?: string;
  userEmail?: string;
  children: React.ReactNode;
}) {
  const navItems = [
    { key: 'home', label: 'Dashboard', href: '/dashboard', icon: 'home' },
    { key: 'resume', label: 'Resumes', href: '/resumes', icon: 'description' },
    { key: 'new', label: 'Jobs', href: '/jobs', icon: 'work' },
    { key: 'arena', label: 'Interviews', href: '/interviews', icon: 'mic' },
    { key: 'settings', label: 'Settings', href: '/settings', icon: 'settings' },
  ] as const;

  const initials = (userName || userEmail || 'TR')
    .split(/[\s@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden w-full flex flex-col md:flex-row items-stretch bg-[#F7FAF8] text-[#181C1C]">
      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 bg-white border-b border-[#BDC9C6]/60 px-4 h-14 flex items-center justify-between gap-3">
        <Link href="/dashboard" className="inline-flex items-center">
          <TraceLogo size="sm" />
        </Link>
        <div className="flex items-center gap-2">
          <Link
            href="/resumes"
            className="h-8 px-3 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] font-label text-xs font-medium inline-flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              description
            </span>
            <span>Resumes</span>
          </Link>
          <Link
            href="/jobs/new"
            className="h-8 px-3 rounded-lg bg-[#005C55] text-white font-label text-xs font-medium inline-flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              add
            </span>
            <span>Add a job</span>
          </Link>
          <SignOutButton variant="icon" />
        </div>
      </header>

      {/* Persistent 240px Left Sidebar matching Stitch (fixed; only right space scrolls) */}
      <aside className="hidden md:flex w-[240px] shrink-0 h-full overflow-y-auto bg-white border-r border-[#E2E8E5] flex-col justify-between p-4">
        <div className="flex flex-col gap-6">
          {/* Brand */}
          <Link href="/dashboard" className="flex items-center px-2 py-1">
            <TraceLogo size="md" />
          </Link>

          {/* 5-Item Navigation */}
          <nav aria-label="Main navigation" className="flex flex-col gap-1">
            {navItems.map((item) => {
              const isActive =
                active === item.key ||
                (item.key === 'arena' && (active === 'scorecards' || active === 'drills'));
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg font-label text-[14px] font-medium transition-colors duration-100 ${
                    isActive
                      ? 'bg-[#E8F3F0] text-[#003733]'
                      : 'text-[#3E4947] hover:bg-[#F1F4F3] hover:text-[#181C1C]'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-[20px] ${
                      isActive ? 'text-[#005C55]' : 'text-[#6E7977]'
                    }`}
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Bottom Pinned User Row */}
        <div className="pt-4 border-t border-[#EBEFED] flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#005C55] text-white inline-flex items-center justify-center font-label text-xs font-semibold shrink-0">
              {initials || 'TR'}
            </span>
            <div className="min-w-0">
              <p className="font-label text-[13px] font-semibold text-[#181C1C] truncate">
                {userName || userEmail?.split('@')[0] || 'Trace User'}
              </p>
              <p className="text-[12px] text-[#3E4947] truncate">
                {activeResumeTitle || userEmail || 'Base resume ready'}
              </p>
            </div>
          </div>
          <SignOutButton variant="icon" />
        </div>
      </aside>

      <div className="flex-1 min-w-0 md:h-full md:overflow-y-auto">{children}</div>
    </div>
  );
}

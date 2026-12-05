'use client';

import React, { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useSidebar } from './SidebarContext';
import { Wordmark } from '../primitives/Wordmark';
import { createClient } from '@/lib/supabase/client';
import {
  AnalyzeJobModal,
  type SavedResumeOption,
} from '@/components/dashboard/AnalyzeJobModal';
import {
  PanelLeftClose,
  ChevronRight,
  Plus,
  LayoutDashboard,
  FileText,
  Mic,
  Settings,
  Zap,
} from 'lucide-react';

const PUBLIC_ROUTES = ['/', '/login', '/privacy', '/terms', '/reset-password'];

function isFullBleedFocusRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith('/onboarding') ||
    pathname.startsWith('/resumes/') ||
    pathname.startsWith('/prep/') ||
    pathname.startsWith('/arena/')
  );
}

export function NavigationSidebar() {
  const {
    isOpen,
    closeSidebar,
    isCollapsed,
    toggleCollapse,
  } = useSidebar();
  const pathname = usePathname();
  const router = useRouter();
  const sidebarRef = useRef<HTMLDivElement>(null);

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [credits, setCredits] = useState<number | null>(null);
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [savedResumes, setSavedResumes] = useState<SavedResumeOption[]>([]);

  const isPublicPage = PUBLIC_ROUTES.includes(pathname ?? '');
  const isFocusMode = isFullBleedFocusRoute(pathname);

  useEffect(() => {
    if (isPublicPage || isFocusMode) return;
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setUserEmail(user.email || null);
        const metaName =
          (user.user_metadata?.full_name as string | undefined) ||
          (user.user_metadata?.name as string | undefined) ||
          null;
        setDisplayName(metaName);

        supabase
          .from('profiles')
          .select('credits, full_name')
          .eq('id', user.id)
          .single()
          .then(({ data }) => {
            if (data) {
              setCredits(data.credits);
              if (data.full_name) setDisplayName(data.full_name);
            }
          });
      } else {
        setUserEmail(null);
        setDisplayName(null);
        setCredits(null);
      }
    });
  }, [pathname, isPublicPage, isFocusMode]);

  const handleOpenAnalyzeModal = async () => {
    closeSidebar();
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data } = await supabase
        .from('canonical_profiles')
        .select('id, title, is_active, parsed_json')
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (data) {
        setSavedResumes(
          data.map((row) => {
            const parsed = (row.parsed_json ?? {}) as { skills?: unknown[] };
            return {
              id: row.id,
              title: row.title || 'Master Resume',
              is_active: Boolean(row.is_active),
              skill_count: Array.isArray(parsed.skills) ? parsed.skills.length : 0,
            };
          })
        );
      }
    }
    setAnalyzeOpen(true);
  };

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    closeSidebar();
    router.push('/');
    router.refresh();
  };

  if (isPublicPage || isFocusMode) {
    return null;
  }

  const navItemClass = (active: boolean) =>
    `flex items-center gap-2.5 px-3 py-2 rounded-(--radius-control) text-small font-medium transition-colors ${
      active
        ? 'bg-surface-selected text-action-primary'
        : 'text-content-secondary hover:text-content-primary hover:bg-surface-sunken'
    }`;

  const renderExpandedContent = () => (
    <div className="flex flex-col h-full justify-between">
      {/* Top Header, Primary Action, and 4 Destinations */}
      <div className="flex flex-col overflow-y-auto">
        <div className="h-14 px-4 flex items-center justify-between shrink-0">
          <Wordmark href="/dashboard" />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleCollapse}
              className="hidden md:flex w-7 h-7 rounded-(--radius-control) items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-sunken transition-colors cursor-pointer"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={closeSidebar}
              className="md:hidden w-7 h-7 rounded-(--radius-control) flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-sunken transition-colors cursor-pointer"
              aria-label="Close navigation"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 1 Primary Action Trigger */}
        <div className="px-3 pt-1 pb-4">
          <button
            type="button"
            onClick={handleOpenAnalyzeModal}
            className="w-full h-9 px-3 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action text-small font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Analyze New Job</span>
          </button>
        </div>

        {/* WORKSPACE Section (3 primary destinations) */}
        <div className="px-3 space-y-1">
          <div className="px-3 pb-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-content-tertiary">
            Workspace
          </div>

          <Link
            href="/dashboard"
            onClick={closeSidebar}
            className={navItemClass(pathname === '/dashboard')}
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            <span>Applications</span>
          </Link>

          <Link
            href="/resumes"
            onClick={closeSidebar}
            className={navItemClass(pathname === '/resumes' || pathname === '/resume')}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Master Resumes</span>
          </Link>

          <Link
            href="/practice"
            onClick={closeSidebar}
            className={navItemClass(pathname === '/practice')}
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>Practice Arena</span>
          </Link>
        </div>

        {/* ACCOUNT Section (1 destination) */}
        <div className="px-3 pt-5 space-y-1">
          <div className="px-3 pb-1 text-[10px] font-mono font-semibold uppercase tracking-wider text-content-tertiary">
            Account
          </div>

          <Link
            href="/settings"
            onClick={closeSidebar}
            className={navItemClass(pathname === '/settings')}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Profile &amp; Gate</span>
          </Link>
        </div>
      </div>

      {/* Bottom Profile & Credit Footer */}
      <div className="p-4 border-t border-border-subtle bg-surface-page space-y-2">
        <Link
          href="/settings"
          onClick={closeSidebar}
          className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface-raised px-2.5 py-1.5 text-xs hover:border-border-control transition-colors"
        >
          <span className="flex items-center gap-1.5 font-mono font-medium text-content-primary">
            <Zap className="w-3.5 h-3.5 text-action-primary shrink-0" />
            <span>{credits !== null ? `${credits} / 3 Credits` : '3 / 3 Credits'}</span>
          </span>
          <span className="text-[10px] font-semibold text-action-primary">Top up</span>
        </Link>

        <div className="flex items-center justify-between gap-2 text-xs text-content-secondary">
          <span className="truncate font-medium text-content-primary">
            {displayName || userEmail || 'Account'}
          </span>
          <button
            type="button"
            onClick={handleSignOut}
            className="shrink-0 text-action-primary hover:underline cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  const renderCollapsedContent = () => (
    <div className="flex flex-col h-full justify-between items-center py-3">
      <div className="flex flex-col items-center w-full gap-2">
        <button
          type="button"
          onClick={handleOpenAnalyzeModal}
          title="Analyze New Job"
          className="w-10 h-10 rounded-(--radius-control) bg-action-primary hover:bg-action-primary-hover text-content-on-action flex items-center justify-center transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="sr-only">Analyze New Job</span>
        </button>

        <Link
          href="/dashboard"
          title="Applications"
          className={`w-10 h-10 rounded-(--radius-control) flex items-center justify-center transition-colors ${
            pathname === '/dashboard'
              ? 'bg-surface-selected text-action-primary'
              : 'text-content-secondary hover:text-content-primary hover:bg-surface-sunken'
          }`}
        >
          <LayoutDashboard className="w-4 h-4" />
          <span className="sr-only">Applications</span>
        </Link>

        <Link
          href="/resumes"
          title="Master Resumes"
          className={`w-10 h-10 rounded-(--radius-control) flex items-center justify-center transition-colors ${
            pathname === '/resumes' || pathname === '/resume'
              ? 'bg-surface-selected text-action-primary'
              : 'text-content-secondary hover:text-content-primary hover:bg-surface-sunken'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span className="sr-only">Master Resumes</span>
        </Link>

        <Link
          href="/practice"
          title="Practice Arena"
          className={`w-10 h-10 rounded-(--radius-control) flex items-center justify-center transition-colors ${
            pathname === '/practice'
              ? 'bg-surface-selected text-action-primary'
              : 'text-content-secondary hover:text-content-primary hover:bg-surface-sunken'
          }`}
        >
          <Mic className="w-4 h-4" />
          <span className="sr-only">Practice Arena</span>
        </Link>

        <Link
          href="/settings"
          title="Profile & Gate"
          className={`w-10 h-10 rounded-(--radius-control) flex items-center justify-center transition-colors ${
            pathname === '/settings'
              ? 'bg-surface-selected text-action-primary'
              : 'text-content-secondary hover:text-content-primary hover:bg-surface-sunken'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span className="sr-only">Profile &amp; Gate</span>
        </Link>
      </div>

      <div className="flex flex-col items-center w-full px-2 pt-3 border-t border-border-subtle gap-2">
        <div
          className="font-mono text-eyebrow text-content-secondary"
          title={`${credits !== null ? credits : 3} credits`}
        >
          {credits !== null ? credits : 3}
        </div>

        <button
          type="button"
          onClick={toggleCollapse}
          aria-label="Expand sidebar"
          title="Expand sidebar"
          className="w-10 h-10 rounded-(--radius-control) border border-border-control flex items-center justify-center hover:bg-surface-sunken cursor-pointer text-content-primary transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* 1. Mobile Drawer Backdrop */}
      <div
        className={`md:hidden fixed inset-0 z-(--z-overlay) bg-content-primary/20 backdrop-blur-xs transition-opacity duration-(--duration-250) ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={closeSidebar}
        aria-hidden="true"
      />

      {/* 2. Mobile Drawer Panel */}
      <aside
        ref={sidebarRef}
        aria-label="Main Navigation Drawer"
        aria-hidden={!isOpen}
        className={`md:hidden fixed top-0 left-0 bottom-0 z-(--z-overlay) w-[220px] bg-surface-page border-r border-border-subtle shadow-(--shadow-overlay) transition-transform duration-(--duration-250) ease-(--ease-out) ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {renderExpandedContent()}
      </aside>

      {/* 3. Desktop Docked Left Sidebar (220px Fixed Rail) */}
      <aside
        aria-label={isCollapsed ? 'Main Navigation Sidebar, collapsed' : 'Main Navigation Sidebar'}
        style={{ width: isCollapsed ? 72 : 220 }}
        className="hidden md:flex flex-col shrink-0 border-r border-border-subtle bg-surface-page min-h-screen sticky top-0 transition-all duration-200"
      >
        {isCollapsed ? renderCollapsedContent() : renderExpandedContent()}
      </aside>

      <AnalyzeJobModal
        isOpen={analyzeOpen}
        onClose={() => setAnalyzeOpen(false)}
        savedResumes={savedResumes}
      />
    </>
  );
}

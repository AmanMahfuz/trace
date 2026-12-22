'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

export function SignOutButton({
  variant = 'text',
  className = '',
}: {
  variant?: 'text' | 'icon';
  className?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleSignOut = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  if (variant === 'icon') {
    return (
      <button
        type="button"
        onClick={handleSignOut}
        disabled={loading}
        title="Sign out"
        aria-label="Sign out"
        className={`w-7 h-7 rounded-md text-muted hover:text-error hover:bg-error-container/50 flex items-center justify-center shrink-0 transition-colors duration-state-change disabled:opacity-50 ${className}`}
      >
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          logout
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={loading}
      className={`font-label text-label-sm text-on-surface-variant hover:text-error transition-colors duration-state-change disabled:opacity-50 ${className}`}
    >
      {loading ? 'Signing out…' : 'Sign Out'}
    </button>
  );
}

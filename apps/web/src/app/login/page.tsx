'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Field, FieldStack, TextInput } from '@/components/ui/FormControls';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('error') === 'auth_failed') {
        return 'Google sign-in was interrupted. Please try again.';
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingJd] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const savedJd = window.sessionStorage.getItem('trace_pending_jd');
      if (savedJd && savedJd.trim().length > 0) {
        return savedJd.trim().slice(0, 60);
      }
    } catch {
      // ignore
    }
    return null;
  });

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (oauthErr) setError(oauthErr.message);
    } catch {
      setError('Could not start Google sign-in.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'signup') {
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      const supabase = createClient();
      if (mode === 'signin') {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) {
          setError(signInErr.message);
          return;
        }
        router.push('/dashboard');
        router.refresh();
      } else {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (signUpErr) {
          setError(signUpErr.message);
          return;
        }
        if (data.session) {
          router.push('/dashboard');
          router.refresh();
        } else {
          setNotice('Account created. Check your email to confirm your address.');
        }
      }
    } catch {
      setError('Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (nextMode: 'signin' | 'signup') => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F7FAF8] text-[#181C1C] font-body antialiased">
      {/* Left Brand Half */}
      <section className="lg:col-span-6 bg-[#F1F4F3] border-b lg:border-b-0 lg:border-r border-[#BDC9C6] px-6 py-6 sm:px-10 sm:py-8 lg:px-12 lg:py-10 flex flex-col justify-between gap-8">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 group">
            <span className="w-9 h-9 rounded-lg bg-[#005C55] text-white inline-flex items-center justify-center font-display text-base font-bold">
              T
            </span>
            <span className="font-display text-[20px] font-semibold tracking-tight text-[#181C1C]">
              Trace
            </span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#3E4947] hover:text-[#181C1C] transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_back
            </span>
            <span>Home</span>
          </Link>
        </div>

        <div className="max-w-md my-2 lg:my-0 flex flex-col gap-6">
          <h1 className="font-display text-[32px] sm:text-[36px] leading-[1.2] font-bold tracking-tight text-[#181C1C] text-balance">
            A calmer way to build your resume and prep for interviews.
          </h1>
          <p className="text-[15px] leading-[22px] text-[#3E4947] text-pretty">
            Built for fresh graduates and engineers who want parser-safe A4 resumes and honest, grounded interview practice.
          </p>

          <ul className="flex flex-col gap-4 pt-2">
            <li className="flex items-start gap-3">
              <span className="w-7 h-7 rounded-full bg-[#CCFBF1] text-[#115E59] inline-flex items-center justify-center shrink-0 mt-0.5">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  description
                </span>
              </span>
              <div>
                <p className="text-[15px] font-semibold text-[#181C1C]">Fix your resume</p>
                <p className="text-[13px] text-[#3E4947] leading-[18px]">
                  Single-column A4 output with live PDF preview and zero invented claims.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-7 h-7 rounded-full bg-[#CCFBF1] text-[#115E59] inline-flex items-center justify-center shrink-0 mt-0.5">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  fact_check
                </span>
              </span>
              <div>
                <p className="text-[15px] font-semibold text-[#181C1C]">Match a job</p>
                <p className="text-[13px] text-[#3E4947] leading-[18px]">
                  See exact keyword coverage and approve every tailored bullet line by line.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-7 h-7 rounded-full bg-[#CCFBF1] text-[#115E59] inline-flex items-center justify-center shrink-0 mt-0.5">
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  mic
                </span>
              </span>
              <div>
                <p className="text-[15px] font-semibold text-[#181C1C]">Practise the interview</p>
                <p className="text-[13px] text-[#3E4947] leading-[18px]">
                  Questions grounded in your real projects, with clear feedback on every answer.
                </p>
              </div>
            </li>
          </ul>
        </div>

        <p className="text-[12px] text-[#3E4947]">
          Your resume data stays yours. Export PDF or delete uploads anytime.
        </p>
      </section>

      {/* Right Form Card */}
      <main className="lg:col-span-6 px-4 py-8 sm:p-8 lg:p-12 flex items-center justify-center">
        <div className="w-full max-w-[420px] rounded-xl bg-white border border-[#BDC9C6] p-6 sm:p-8 flex flex-col gap-5 shadow-sm">
          {/* Mode Switcher */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 p-1 rounded-lg bg-[#EBEFED] border border-[#BDC9C6] gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`py-2 px-3 rounded text-[13px] font-medium transition-colors ${mode === 'signin'
                ? 'bg-white text-[#181C1C] shadow-xs'
                : 'text-[#3E4947] hover:text-[#181C1C]'
                }`}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`py-2 px-3 rounded text-[13px] font-medium transition-colors ${mode === 'signup'
                ? 'bg-white text-[#181C1C] shadow-xs'
                : 'text-[#3E4947] hover:text-[#181C1C]'
                }`}
            >
              Create account
            </button>
          </div>

          <div>
            <h2 className="font-display text-[24px] leading-[32px] font-semibold text-[#181C1C]">
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </h2>
            <p className="text-[13px] text-[#3E4947] mt-1">
              {mode === 'signin'
                ? 'Sign in to continue your base resume and job prep.'
                : 'Start tailoring your resume with zero invented claims.'}
            </p>
          </div>

          {pendingJd && (
            <div className="rounded-lg bg-[#E8F3F0] border border-[#005C55]/25 px-3.5 py-2.5 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[#005C55] shrink-0" aria-hidden="true" />
                <span className="font-mono text-[11px] text-[#005C55] uppercase tracking-wider font-medium">
                  Pending JD carried over
                </span>
              </div>
              <span className="text-[13px] font-medium text-[#181C1C] truncate">{pendingJd}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-[#FFDAD6] border border-[#BA1A1A]/25 px-3.5 py-2.5 text-[13px] text-[#93000A]"
            >
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-lg bg-[#CCFBF1] border border-[#0F766E]/25 px-3.5 py-2.5 text-[13px] text-[#115E59]">
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <FieldStack>
              <Field label="Email" htmlFor="login-email">
                <TextInput
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  inputMode="email"
                  autoComplete="email"
                />
              </Field>

              <Field label="Password" htmlFor="login-password">
                <TextInput
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  rightIcon={
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="text-[#3E4947] hover:text-[#181C1C] p-1"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        {showPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  }
                />
              </Field>

              {mode === 'signup' && (
                <Field label="Confirm password" htmlFor="login-confirm">
                  <TextInput
                    id="login-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete="new-password"
                  />
                </Field>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-1 inline-flex items-center justify-center px-4 py-2.5 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] disabled:opacity-50 text-[14px] font-medium transition-colors"
              >
                {loading
                  ? 'Please wait…'
                  : mode === 'signin'
                    ? 'Log in'
                    : 'Create account'}
              </button>
            </FieldStack>
          </form>

          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-[#EBEFED]" />
            <span className="text-[12px] text-[#6E7977]">or</span>
            <div className="flex-1 h-px bg-[#EBEFED]" />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogle}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-white border border-[#BDC9C6] text-[#181C1C] hover:bg-[#F1F4F3] disabled:opacity-50 text-[14px] font-medium transition-colors"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="pt-3 border-t border-[#EBEFED] text-center">
            <p className="text-[12px] text-[#3E4947]">
              {mode === 'signin' ? (
                <>
                  New to Trace?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="text-[#005C55] font-medium hover:underline"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="text-[#005C55] font-medium hover:underline"
                  >
                    Log in
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

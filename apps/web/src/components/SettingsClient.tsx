'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { SignOutButton } from '@/components/SignOutButton';
import { Field, Select, TextInput } from '@/components/ui/FormControls';

export function SettingsClient({
  initialName,
  userEmail,
}: {
  initialName: string;
  userEmail: string;
}) {
  const [name, setName] = useState(initialName);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [answerMode, setAnswerMode] = useState<string>(() => {
    if (typeof window === 'undefined') return 'type';
    return window.localStorage.getItem('trace_pref_answer_mode') || 'type';
  });
  const [difficulty, setDifficulty] = useState<string>(() => {
    if (typeof window === 'undefined') return 'medium';
    return window.localStorage.getItem('trace_pref_difficulty') || 'medium';
  });
  const [prefNotice, setPrefNotice] = useState<string | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);
    setProfileError(null);
    setSavingProfile(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({
        data: { full_name: name.trim() },
      });
      if (error) {
        setProfileError(error.message);
      } else {
        setProfileNotice('Profile saved.');
      }
    } catch {
      setProfileError('Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePrefs = () => {
    try {
      window.localStorage.setItem('trace_pref_answer_mode', answerMode);
      window.localStorage.setItem('trace_pref_difficulty', difficulty);
      setPrefNotice('Interview preferences saved.');
      window.setTimeout(() => setPrefNotice(null), 2500);
    } catch {
      setPrefNotice('Could not save preferences locally.');
    }
  };

  return (
    <div className="p-6 sm:p-8 max-w-[820px] flex flex-col gap-6">
      <header>
        <h1 className="font-display text-[32px] sm:text-[36px] leading-[1.15] font-bold tracking-tight text-[#181C1C]">
          Settings
        </h1>
        <p className="text-[14px] text-[#3E4947] mt-1">
          Account, interview defaults, and data privacy controls.
        </p>
      </header>

      {/* Account Profile */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-4"
      >
        <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">Account profile</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
          <Field label="Name" htmlFor="settings-name">
            <TextInput
              id="settings-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Email" htmlFor="settings-email">
            <TextInput
              id="settings-email"
              type="email"
              value={userEmail}
              disabled
            />
          </Field>
        </div>

        {profileError && (
          <p className="text-[13px] text-[#93000A] bg-[#FFDAD6] px-3 py-2 rounded-lg">
            {profileError}
          </p>
        )}
        {profileNotice && (
          <p className="text-[13px] text-[#115E59] bg-[#CCFBF1] px-3 py-2 rounded-lg">
            {profileNotice}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="px-4 py-2 rounded-lg bg-[#005C55] text-white hover:bg-[#0F766E] text-[13px] font-medium disabled:opacity-50 transition-colors"
          >
            {savingProfile ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>

      {/* Interview Preferences */}
      <section className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-4">
        <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
          Interview preferences
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
          <Field label="Default answer mode" htmlFor="settings-answer-mode">
            <Select
              id="settings-answer-mode"
              value={answerMode}
              onChange={(e) => setAnswerMode(e.target.value)}
            >
              <option value="type">Type</option>
              <option value="speak">Speak (Microphone)</option>
            </Select>
          </Field>
          <Field label="Default difficulty" htmlFor="settings-difficulty">
            <Select
              id="settings-difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </Select>
          </Field>
        </div>

        {prefNotice && (
          <p className="text-[13px] text-[#115E59] bg-[#CCFBF1] px-3 py-2 rounded-lg">
            {prefNotice}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSavePrefs}
            className="px-4 py-2 rounded-lg border border-[#BDC9C6] bg-white text-[#181C1C] hover:bg-[#F1F4F3] text-[13px] font-medium transition-colors"
          >
            Save preferences
          </button>
        </div>
      </section>

      {/* Session & Privacy */}
      <section className="rounded-xl bg-white border border-[#BDC9C6] p-6 flex flex-col gap-4">
        <h2 className="font-display text-[18px] font-semibold text-[#181C1C]">
          Session &amp; privacy
        </h2>
        <p className="text-[13px] text-[#3E4947]">
          Your resumes and tailored copies are isolated to your account via Row-Level Security. Never used for model training.
        </p>

        <div className="pt-3 border-t border-[#EBEFED] flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13px] font-medium text-[#181C1C]">Sign out of Trace</p>
            <p className="text-[12px] text-[#3E4947]">
              End your current session on this device.
            </p>
          </div>
          <SignOutButton />
        </div>
      </section>
    </div>
  );
}

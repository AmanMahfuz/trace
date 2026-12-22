'use client';

import { useMemo, useState } from 'react';
import {
  bulletMentionsSkill,
  gapBulletOptions,
  isSoftSkillRequirement,
  suggestPlacements,
  USE_KINDS,
  type GapGroup,
  type Placement,
  type ResumeLike,
  type UseKind,
} from '@trace/match-core';

export type GapDecisionStatus = 'used' | 'learning' | 'not_me' | 'skipped';

export interface GapDrawerProps {
  open: boolean;
  onToggleOpen: () => void;
  fitBand: 'strong' | 'partial' | 'weak';
  groups: GapGroup[];
  totalMissingCount: number;
  resume: ResumeLike;
  allItems: Array<{ itemId: string; kind: 'experience' | 'project'; name: string }>;
  decisions: Record<string, GapDecisionStatus>;
  savingSkill: string | null;
  onDecision: (skill: string, status: GapDecisionStatus) => void;
  onNotMeAllRemaining: (skills: string[]) => void;
  onAddSkills?: (skills: string[]) => Promise<boolean>;
  onAcceptBullet: (input: {
    skill: string;
    placement: Placement;
    use: UseKind;
    level: 'used_a_little' | 'comfortable' | 'strong';
    bulletText: string;
  }) => Promise<boolean>;
}

const LEVELS: Array<{ id: 'used_a_little' | 'comfortable' | 'strong'; label: string }> = [
  { id: 'used_a_little', label: 'Used a little' },
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'strong', label: 'Strong' },
];

const COURSE_OPTION_ID = '__course_or_tutorial__';

export function GapDrawer({
  open,
  onToggleOpen,
  fitBand,
  groups,
  totalMissingCount,
  resume,
  allItems,
  decisions,
  savingSkill,
  onDecision,
  onNotMeAllRemaining,
  onAddSkills,
  onAcceptBullet,
}: GapDrawerProps) {
  const [selectedSkillByFamily, setSelectedSkillByFamily] = useState<Record<string, string>>({});
  const [activeUsedSkill, setActiveUsedSkill] = useState<string | null>(null);
  const [selectedPlacementId, setSelectedPlacementId] = useState<string>('');
  const [useKind, setUseKind] = useState<UseKind>('built');
  const [level, setLevel] = useState<'used_a_little' | 'comfortable' | 'strong'>('comfortable');
  const [detail, setDetail] = useState('');
  const [bulletDraft, setBulletDraft] = useState('');
  const [quickSkills, setQuickSkills] = useState<string[]>([]);
  const [addingQuickSkills, setAddingQuickSkills] = useState(false);

  // Top 3 groups with at least one unanswered technical/hard-skill gap
  const visibleGroups = useMemo(() => {
    return groups
      .map((g) => ({
        ...g,
        unanswered: g.requirements.filter(
          (r) => !decisions[r.name] && !isSoftSkillRequirement(r.name)
        ),
      }))
      .filter((g) => g.unanswered.length > 0)
      .slice(0, 3);
  }, [groups, decisions]);

  const allUnansweredSkills = useMemo(() => {
    const names = new Set<string>();
    for (const g of groups) {
      for (const r of g.requirements) {
        if (!decisions[r.name] && !isSoftSkillRequirement(r.name)) names.add(r.name);
      }
    }
    return [...names];
  }, [groups, decisions]);

  const learnNextSkills = useMemo(
    () =>
      Object.entries(decisions)
        .filter(([, status]) => status === 'not_me' || status === 'learning')
        .map(([skill, status]) => ({ skill, status })),
    [decisions]
  );

  // Ranked placements for the currently expanded "Used it" skill
  const placements = useMemo<Placement[]>(() => {
    if (!activeUsedSkill) return [];
    const ranked = suggestPlacements(resume, activeUsedSkill);
    const seen = new Set(ranked.map((p) => p.itemId));
    const extras: Placement[] = allItems
      .filter((it) => !seen.has(it.itemId))
      .map((it) => ({
        itemId: it.itemId,
        kind: it.kind,
        name: it.name,
        score: 0,
        reason: 'Another item on your resume',
      }));
    return [
      ...ranked,
      ...extras,
      {
        itemId: COURSE_OPTION_ID,
        kind: 'project',
        name: 'Course or tutorial',
        score: -1,
        reason: 'Saved as learning only — never added as a work bullet',
      },
    ];
  }, [activeUsedSkill, resume, allItems]);

  const activePlacement = useMemo(() => {
    if (!selectedPlacementId) return null;
    return placements.find((p) => p.itemId === selectedPlacementId) ?? null;
  }, [placements, selectedPlacementId]);

  const isCourseSelected = activePlacement?.itemId === COURSE_OPTION_ID;

  const starterBullets = useMemo(() => {
    if (!activeUsedSkill || !activePlacement || isCourseSelected) return [];
    const altUse: UseKind = useKind === 'built' ? 'configured' : 'built';
    const primary = gapBulletOptions({
      skill: activeUsedSkill,
      itemName: activePlacement.name,
      itemKind: activePlacement.kind,
      use: useKind,
      detail: detail.trim() || undefined,
    });
    const secondary = gapBulletOptions({
      skill: activeUsedSkill,
      itemName: activePlacement.name,
      itemKind: activePlacement.kind,
      use: altUse,
    });
    return Array.from(new Set([...primary, ...secondary])).slice(0, 3);
  }, [activeUsedSkill, activePlacement, isCourseSelected, useKind, detail]);

  const handleOpenUsed = (skill: string) => {
    setActiveUsedSkill(skill);
    setSelectedPlacementId('');
    setUseKind('built');
    setLevel('comfortable');
    setDetail('');
    setBulletDraft('');
  };

  const candidateBulletText = (bulletDraft.trim() || starterBullets[0] || '').trim();
  const bulletHasSkill =
    !activeUsedSkill || !candidateBulletText
      ? true
      : bulletMentionsSkill(candidateBulletText, activeUsedSkill);

  const handleAccept = async () => {
    if (!activeUsedSkill || !activePlacement || isCourseSelected) return;
    const text = candidateBulletText;
    if (!text || !bulletMentionsSkill(text, activeUsedSkill)) return;
    const ok = await onAcceptBullet({
      skill: activeUsedSkill,
      placement: activePlacement,
      use: useKind,
      level,
      bulletText: text,
    });
    if (ok) {
      setActiveUsedSkill(null);
      setBulletDraft('');
      setDetail('');
    }
  };

  const activeQuestionCount = visibleGroups.length;

  return (
    <div className="border-t border-[#BDC9C6] bg-white z-20 shrink-0">
      <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggleOpen}
          className="flex items-center gap-2 text-left hover:text-[#005C55] transition-colors"
          aria-expanded={open}
        >
          <span className="material-symbols-outlined text-[16px] text-[#005C55]" aria-hidden="true">
            help_outline
          </span>
          <span className="text-[12px] font-semibold text-[#181C1C]">
            {activeQuestionCount > 0
              ? `${activeQuestionCount} gap question${activeQuestionCount === 1 ? '' : 's'}`
              : 'All gap questions answered'}
            {totalMissingCount > 0 && activeQuestionCount > 0
              ? ` (${allUnansweredSkills.length} unanswered)`
              : ''}
          </span>
          {learnNextSkills.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#F1F4F3] text-[#3E4947] font-mono text-[10px]">
              {learnNextSkills.length} learn next
            </span>
          )}
        </button>

        <div className="flex items-center gap-3">
          {open && allUnansweredSkills.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveUsedSkill(null);
                onNotMeAllRemaining(allUnansweredSkills);
              }}
              className="text-[11px] font-medium text-[#3E4947] hover:text-[#181C1C] underline"
            >
              Not me for all remaining
            </button>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            className="font-mono text-[10.5px] text-[#005C55] hover:underline"
          >
            {open ? 'Hide ↓' : 'Show ↑'}
          </button>
        </div>
      </div>

      {open && (
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pb-4 pt-1 flex flex-col gap-3 max-h-[46vh] overflow-y-auto">
          {/* Plain honesty banner */}
          <p className="text-[11.5px] text-[#78350F] bg-[#FEF3C7]/60 border border-[#B45309]/30 rounded-md px-3 py-1.5">
            {fitBand === 'weak'
              ? 'Weak fit — answer only where true. Nothing is added to your resume until you accept a bullet.'
              : 'Answer only where you really have the experience. Nothing is added to your resume until you accept a bullet.'}
          </p>

          {/* Multi-select quick add to Skills (listed only in Truth) */}
          {onAddSkills && allUnansweredSkills.length > 0 && (
            <div className="rounded-lg border border-[#BDC9C6] bg-[#F7FAF8] p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#3E4947] mr-1">
                  Quick add to Skills:
                </span>
                {allUnansweredSkills.map((skill) => {
                  const checked = quickSkills.includes(skill);
                  return (
                    <button
                      key={`qd-${skill}`}
                      type="button"
                      onClick={() =>
                        setQuickSkills((prev) =>
                          prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
                        )
                      }
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-colors ${
                        checked
                          ? 'bg-[#005C55] border-[#005C55] text-white'
                          : 'bg-white border-[#BDC9C6] text-[#181C1C] hover:border-[#005C55]'
                      }`}
                    >
                      {checked ? '✓ ' : '+ '}{skill}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={quickSkills.length === 0 || addingQuickSkills}
                onClick={async () => {
                  setAddingQuickSkills(true);
                  const ok = await onAddSkills(quickSkills);
                  setAddingQuickSkills(false);
                  if (ok) setQuickSkills([]);
                }}
                className="px-2.5 py-1 rounded bg-[#005C55] text-white text-[11px] font-medium hover:bg-[#0F766E] disabled:opacity-40 shrink-0"
              >
                {addingQuickSkills ? 'Adding…' : `Add selected to Skills${quickSkills.length ? ` (${quickSkills.length})` : ''}`}
              </button>
            </div>
          )}

          {visibleGroups.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {visibleGroups.map((group) => {
                const chosenSkill =
                  group.unanswered.find((r) => r.name === selectedSkillByFamily[group.family])
                    ?.name ?? group.unanswered[0]!.name;
                const isUsedExpanded = activeUsedSkill === chosenSkill;

                return (
                  <div
                    key={group.family}
                    className={`rounded-lg border p-3 flex flex-col gap-2 transition-colors ${
                      isUsedExpanded
                        ? 'border-[#005C55] bg-[#E8F3F0]/35'
                        : 'border-[#BDC9C6] bg-[#F7FAF8]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[#181C1C]">
                        {group.family}
                      </span>
                      <span className="font-mono text-[10px] text-[#6E7977]">
                        {group.unanswered.length} left
                      </span>
                    </div>

                    {/* Skill pills inside the family */}
                    <div className="flex flex-wrap gap-1">
                      {group.unanswered.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setSelectedSkillByFamily((prev) => ({
                              ...prev,
                              [group.family]: r.name,
                            }));
                            if (activeUsedSkill && activeUsedSkill !== r.name) {
                              setActiveUsedSkill(null);
                            }
                          }}
                          className={`px-2 py-0.5 rounded border text-[10.5px] font-medium transition-colors ${
                            chosenSkill === r.name
                              ? 'bg-[#005C55] border-[#005C55] text-white'
                              : 'bg-white border-[#BDC9C6] text-[#181C1C] hover:border-[#005C55]'
                          }`}
                        >
                          {r.name}
                        </button>
                      ))}
                    </div>

                    {/* Four one-tap buttons */}
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleOpenUsed(chosenSkill)}
                        className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                          isUsedExpanded
                            ? 'bg-[#005C55] border-[#005C55] text-white'
                            : 'bg-white border-[#005C55]/50 text-[#003733] hover:bg-[#E8F3F0]'
                        }`}
                      >
                        Used it
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveUsedSkill(null);
                          onDecision(chosenSkill, 'learning');
                        }}
                        className="px-2 py-1 rounded text-[11px] font-medium border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3]"
                      >
                        Learning it
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveUsedSkill(null);
                          onDecision(chosenSkill, 'not_me');
                        }}
                        className="px-2 py-1 rounded text-[11px] font-medium border border-[#BDC9C6] bg-white text-[#3E4947] hover:bg-[#F1F4F3]"
                      >
                        Not me
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveUsedSkill(null);
                          onDecision(chosenSkill, 'skipped');
                        }}
                        className="px-2 py-1 rounded text-[11px] font-medium border border-transparent text-[#6E7977] hover:text-[#181C1C]"
                      >
                        Skip
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[12px] text-[#3E4947]">
              No unanswered gap questions remaining for this job.
            </p>
          )}

          {/* Expanded One-Tap "Used it" Flow */}
          {activeUsedSkill && (
            <div className="rounded-lg border border-[#005C55] bg-[#F7FAF8] p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold text-[#003733]">
                  Where did you use <span className="underline">{activeUsedSkill}</span>?
                </span>
                <button
                  type="button"
                  onClick={() => setActiveUsedSkill(null)}
                  className="text-[11px] text-[#3E4947] hover:text-[#181C1C]"
                >
                  Cancel
                </button>
              </div>

              {/* Placement chips ranked by plausibility + reason */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#3E4947]">
                    Job or project (most plausible first)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {placements.map((p) => {
                      const active = selectedPlacementId === p.itemId;
                      return (
                        <button
                          key={p.itemId}
                          type="button"
                          onClick={() => {
                            setSelectedPlacementId(p.itemId);
                            setBulletDraft('');
                          }}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                            active
                              ? 'bg-[#005C55] border-[#005C55] text-white'
                              : 'bg-white border-[#BDC9C6] text-[#181C1C] hover:border-[#005C55]'
                          }`}
                        >
                          {p.name}
                          {p.itemId === COURSE_OPTION_ID ? '' : ` · ${p.kind}`}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[10.5px] text-[#6E7977]">
                    {activePlacement
                      ? activePlacement.reason
                      : 'Choose the exact job, project, or Course/tutorial.'}
                  </span>
                </div>

                {activePlacement && !isCourseSelected && (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="gap-drawer-detail"
                      className="font-mono text-[10px] uppercase tracking-wider text-[#3E4947]"
                    >
                      What did you do? (optional)
                    </label>
                    <input
                      id="gap-drawer-detail"
                      name="gapDrawerDetail"
                      type="text"
                      placeholder="e.g. auto-deployed sites from GitHub pushes"
                      value={detail}
                      onChange={(e) => {
                        setDetail(e.target.value);
                        setBulletDraft('');
                      }}
                      className="rounded-md border border-[#BDC9C6] bg-white px-2.5 py-1.5 text-[12px] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25"
                    />
                  </div>
                )}
              </div>

              {!activePlacement ? null : isCourseSelected ? (
                <div className="rounded-md bg-white border border-[#BDC9C6] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11.5px] text-[#3E4947]">
                    Courses and tutorials are saved to your <strong>Learn next</strong> list and are
                    <strong> never added as a work bullet</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onDecision(activeUsedSkill, 'learning');
                      setActiveUsedSkill(null);
                    }}
                    className="px-3 py-1 rounded-md bg-[#005C55] text-white hover:bg-[#0F766E] text-[11.5px] font-medium"
                  >
                    Save as Learning
                  </button>
                </div>
              ) : (
                <>
                  {/* One-tap How you used it & How well */}
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#6E7977] mr-1">
                        How:
                      </span>
                      {USE_KINDS.map((u) => (
                        <button
                          key={u.kind}
                          type="button"
                          onClick={() => {
                            setUseKind(u.kind);
                            setBulletDraft('');
                          }}
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors ${
                            useKind === u.kind
                              ? 'bg-[#E8F3F0] border-[#005C55] text-[#003733]'
                              : 'bg-white border-[#BDC9C6] text-[#3E4947]'
                          }`}
                        >
                          {u.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#6E7977] mr-1">
                        Level:
                      </span>
                      {LEVELS.map((lv) => (
                        <button
                          key={lv.id}
                          type="button"
                          onClick={() => setLevel(lv.id)}
                          className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors ${
                            level === lv.id
                              ? 'bg-[#E8F3F0] border-[#005C55] text-[#003733]'
                              : 'bg-white border-[#BDC9C6] text-[#3E4947]'
                          }`}
                        >
                          {lv.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Plain editable starter bullets */}
                  <div className="flex flex-col gap-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[#3E4947]">
                      Pick a plain starting bullet (editable)
                    </span>
                    <div className="flex flex-col gap-1">
                      {starterBullets.map((opt, idx) => (
                        <button
                          key={`sb-${idx}`}
                          type="button"
                          onClick={() => setBulletDraft(opt)}
                          className={`text-left rounded border px-2.5 py-1.5 text-[11.5px] transition-colors ${
                            (bulletDraft || starterBullets[0]) === opt
                              ? 'border-[#005C55] bg-[#E8F3F0]/70 text-[#003733] font-medium'
                              : 'border-[#BDC9C6] bg-white text-[#181C1C] hover:border-[#005C55]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                    <textarea
                      id="gap-drawer-bullet"
                      name="gapDrawerBullet"
                      rows={2}
                      value={bulletDraft || starterBullets[0] || ''}
                      onChange={(e) => setBulletDraft(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[#BDC9C6] bg-white px-2.5 py-1.5 text-[12px] text-[#181C1C] focus:outline-none focus:ring-2 focus:ring-[#005C55]/25"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {!bulletHasSkill && activeUsedSkill && (
                      <p className="text-[11px] text-[#9F1239] bg-[#FFE4E6]/60 border border-[#E11D48]/30 rounded px-2.5 py-1">
                        This bullet must actually mention <strong>{activeUsedSkill}</strong> before you can accept it.
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] text-[#6E7977]">
                        Confirmed for <strong>{activePlacement.name}</strong> only.
                      </span>
                      <button
                        type="button"
                        disabled={
                          savingSkill === activeUsedSkill ||
                          !candidateBulletText ||
                          !bulletHasSkill
                        }
                        onClick={() => void handleAccept()}
                        className="px-3.5 py-1.5 rounded-md bg-[#005C55] text-white hover:bg-[#0F766E] text-[12px] font-medium disabled:opacity-40"
                      >
                        {savingSkill === activeUsedSkill ? 'Saving…' : 'Accept bullet'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Learn next list */}
          {learnNextSkills.length > 0 && (
            <div className="pt-2 border-t border-[#EBEFED] flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#6E7977] mr-1">
                Learn next:
              </span>
              {learnNextSkills.map((item) => (
                <span
                  key={item.skill}
                  className="px-2 py-0.5 rounded-full bg-[#F1F4F3] border border-[#BDC9C6] text-[#3E4947]"
                >
                  {item.skill}
                  {item.status === 'learning' ? ' (learning)' : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

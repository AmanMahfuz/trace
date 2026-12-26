'use client';

import { useState } from 'react';
import {
  categorizeSkills,
  getRelatedSkillRecommendations,
  getSkillAutocomplete,
  normalizeSkillEntry,
  parseSkillInputText,
  SKILL_CATEGORY_LABELS,
  type ResumeDocument,
  type SkillCategoryKey,
} from '@/lib/schemas';
import { extractResumeMentionedSkills, moveArrayItem } from './sectionHelpers';
import { Checkbox, DateInput, Select, TextInput } from '@/components/ui/FormControls';
import { CommaListInput } from './CommaListInput';

const DEGREE_SUGGESTIONS = ['B.Tech', 'BCA', 'MCA', 'B.E.', 'B.Sc', 'M.Tech', 'MBA'];

const QUICK_TAP_SKILLS = [
  'TypeScript',
  'JavaScript',
  'Python',
  'React',
  'Next.js',
  'Node.js',
  'PostgreSQL',
  'SQL',
  'REST APIs',
  'Git',
  'Docker',
  'Playwright',
];

export function EducationEditor({
  doc,
  onChange,
  onDeleteItem,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
  onDeleteItem: (label: string, prevDoc: ResumeDocument) => void;
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const updateEdu = (idx: number, patch: Partial<ResumeDocument['education'][number]>) => {
    onChange({
      ...doc,
      education: doc.education.map((ed, i) => (i === idx ? { ...ed, ...patch } : ed)),
    });
  };

  return (
    <div className="flex flex-col gap-space-4">
      <div className="flex items-center justify-between">
        <span className="font-body text-body-sm text-on-surface-variant">
          Newest first by default. Toggle &ldquo;Hide score&rdquo; if you prefer not to show grades.
        </span>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...doc,
              education: [
                {
                  institution: '',
                  degree: '',
                  branch: '',
                  university: '',
                  location: '',
                  dates: '',
                  pursuing: false,
                  scoreType: 'CGPA',
                  score: '',
                  hideScore: false,
                  coursework: [],
                },
                ...doc.education,
              ],
            })
          }
          className="h-8 px-space-3 rounded-full bg-primary text-on-primary font-label text-label-sm font-semibold"
        >
          + Add Education
        </button>
      </div>

      <datalist id="trace-degree-suggestions">
        {DEGREE_SUGGESTIONS.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>

      {doc.education.length === 0 ? (
        <div className="rounded-lg border border-dashed border-outline-strong p-space-6 text-center text-body-sm text-muted">
          No education entries yet.
        </div>
      ) : (
        doc.education.map((edu, idx) => (
          <article
            key={idx}
            draggable
            onDragStart={() => setDragIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx !== null && dragIdx !== idx) {
                onChange({ ...doc, education: moveArrayItem(doc.education, dragIdx, idx) });
              }
              setDragIdx(null);
            }}
            className="rounded-lg border border-outline bg-surface-subtle p-space-4 flex flex-col gap-space-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-space-2">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-muted cursor-grab">
                  drag_indicator
                </span>
                <span className="font-title text-title-sm text-obsidian">
                  {[edu.degree, edu.institution].filter(Boolean).join(' — ') || `Education #${idx + 1}`}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() =>
                    onChange({ ...doc, education: moveArrayItem(doc.education, idx, idx - 1) })
                  }
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={idx === doc.education.length - 1}
                  onClick={() =>
                    onChange({ ...doc, education: moveArrayItem(doc.education, idx, idx + 1) })
                  }
                  className="h-7 px-2 rounded border border-outline bg-surface text-caption-xs disabled:opacity-30"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const copy = [...doc.education];
                    copy.splice(idx + 1, 0, structuredClone(edu));
                    onChange({ ...doc, education: copy });
                  }}
                  className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteItem(edu.degree || edu.institution || 'education', doc);
                    onChange({
                      ...doc,
                      education: doc.education.filter((_, i) => i !== idx),
                    });
                  }}
                  className="h-7 px-2.5 rounded border border-outline bg-surface text-caption-xs text-error"
                >
                  Delete
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[16px]">
              <TextInput
                type="text"
                list="trace-degree-suggestions"
                placeholder="Degree * (e.g. MCA, B.Tech)"
                value={edu.degree}
                onChange={(e) => updateEdu(idx, { degree: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="Branch or specialisation"
                value={edu.branch}
                onChange={(e) => updateEdu(idx, { branch: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="College or school *"
                value={edu.institution}
                onChange={(e) => updateEdu(idx, { institution: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="University or board"
                value={edu.university}
                onChange={(e) => updateEdu(idx, { university: e.target.value })}
              />
              <TextInput
                type="text"
                placeholder="Location"
                value={edu.location}
                onChange={(e) => updateEdu(idx, { location: e.target.value })}
              />
              <div className="flex items-center gap-[12px]">
                <DateInput
                  placeholder="Dates or expected year * (e.g. 2025 – 2027)"
                  value={edu.dates}
                  onChange={(e) => updateEdu(idx, { dates: e.target.value })}
                  containerClassName="flex-1"
                  className="flex-1"
                />
                <Checkbox
                  label="Pursuing"
                  checked={edu.pursuing}
                  onChange={(e) => updateEdu(idx, { pursuing: e.target.checked })}
                  className="shrink-0"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-[12px] items-center">
              <Select
                value={edu.scoreType}
                onChange={(e) => updateEdu(idx, { scoreType: e.target.value })}
                containerClassName="sm:col-span-3"
              >
                <option value="CGPA">CGPA</option>
                <option value="GPA">GPA</option>
                <option value="Percentage">Percentage</option>
                <option value="Grade">Grade</option>
              </Select>
              <TextInput
                type="text"
                placeholder="Score (e.g. 8.75)"
                value={edu.score}
                onChange={(e) => updateEdu(idx, { score: e.target.value })}
                className="sm:col-span-5"
              />
              <Checkbox
                label="Hide score in PDF"
                checked={edu.hideScore}
                onChange={(e) => updateEdu(idx, { hideScore: e.target.checked })}
                className="sm:col-span-4"
              />
            </div>

            <CommaListInput
              placeholder="Relevant coursework (comma-separated tags)"
              values={edu.coursework ?? []}
              onChangeValues={(coursework) => updateEdu(idx, { coursework })}
            />
          </article>
        ))
      )}
    </div>
  );
}

export function SkillsEditor({
  doc,
  onChange,
}: {
  doc: ResumeDocument;
  onChange: (next: ResumeDocument) => void;
}) {
  const [inputValue, setInputValue] = useState('');
  const [spellingCorrection, setSpellingCorrection] = useState<{
    from: string;
    to: string;
  } | null>(null);

  const groups = categorizeSkills(doc.skills, doc.skillGroups);
  const autocomplete = getSkillAutocomplete(inputValue, doc.skills);
  const related = getRelatedSkillRecommendations(doc.skills);
  const mentioned = extractResumeMentionedSkills(doc);

  const addSkills = (rawTokens: string[]) => {
    const nextSkills = [...doc.skills];
    const nextGroups = structuredClone(groups);
    let lastCorrection: { from: string; to: string } | null = null;

    for (const token of rawTokens) {
      const { skill, correctedFrom, category } = normalizeSkillEntry(token);
      if (!skill) continue;
      if (nextSkills.some((s) => s.toLowerCase() === skill.toLowerCase())) continue;
      nextSkills.push(skill);
      nextGroups[category].push(skill);
      if (correctedFrom) {
        lastCorrection = { from: correctedFrom, to: skill };
      }
    }

    if (lastCorrection) setSpellingCorrection(lastCorrection);
    onChange({ ...doc, skills: nextSkills, skillGroups: nextGroups });
  };

  const removeSkill = (skill: string) => {
    const nextSkills = doc.skills.filter((s) => s.toLowerCase() !== skill.toLowerCase());
    const nextGroups = { ...groups };
    (Object.keys(nextGroups) as SkillCategoryKey[]).forEach((cat) => {
      nextGroups[cat] = nextGroups[cat].filter((s) => s.toLowerCase() !== skill.toLowerCase());
    });
    onChange({ ...doc, skills: nextSkills, skillGroups: nextGroups });
  };

  const moveCategory = (skill: string, toCat: SkillCategoryKey) => {
    const nextGroups = structuredClone(groups);
    (Object.keys(nextGroups) as SkillCategoryKey[]).forEach((cat) => {
      nextGroups[cat] = nextGroups[cat].filter((s) => s.toLowerCase() !== skill.toLowerCase());
    });
    nextGroups[toCat].push(skill);
    onChange({ ...doc, skillGroups: nextGroups });
  };

  const commitInput = (raw: string) => {
    const tokens = parseSkillInputText(raw);
    if (tokens.length > 0) {
      addSkills(tokens);
      setInputValue('');
    }
  };

  return (
    <div className="flex flex-col gap-space-4">
      <div className="flex flex-col gap-space-2">
        <div className="flex flex-wrap gap-1.5 pb-1">
          {QUICK_TAP_SKILLS.map((skill) => {
            const added = doc.skills.some((s) => s.toLowerCase() === skill.toLowerCase());
            return (
              <button
                key={skill}
                type="button"
                onClick={() => (added ? removeSkill(skill) : addSkills([skill]))}
                className={`px-2.5 py-1 rounded-full text-caption-xs border transition-colors ${
                  added
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface text-obsidian border-outline hover:border-primary'
                }`}
              >
                {added ? '✓ ' : '+ '}
                {skill}
              </button>
            );
          })}
        </div>
        <label className="font-label text-label-sm text-obsidian">
          Add skills (comma, Enter, semicolon, or paste — brackets like{' '}
          <code className="font-mono text-mono-xs">AWS (S3, EC2)</code> stay intact)
        </label>
        <div className="flex gap-space-2">
          <TextInput
            type="text"
            value={inputValue}
            placeholder="Type a skill or paste React, Node.js, AWS (S3, EC2)..."
            onChange={(e) => {
              const val = e.target.value;
              // Split only if trailing comma outside brackets
              if (val.endsWith(',')) {
                const parsed = parseSkillInputText(val);
                if (parsed.length > 0 && !val.endsWith('(')) {
                  const openCount = (val.match(/\(/g) ?? []).length;
                  const closeCount = (val.match(/\)/g) ?? []).length;
                  if (openCount === closeCount) {
                    addSkills(parsed);
                    setInputValue('');
                    return;
                  }
                }
              }
              setInputValue(val);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ';') {
                e.preventDefault();
                commitInput(inputValue);
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              if (/[,\n;]/.test(pasted)) {
                e.preventDefault();
                commitInput(pasted);
              }
            }}
            containerClassName="flex-1"
          />
          <button
            type="button"
            onClick={() => commitInput(inputValue)}
            className="h-9 px-space-4 rounded bg-primary text-on-primary font-label text-label-sm font-semibold"
          >
            Add
          </button>
        </div>

        {autocomplete.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {autocomplete.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  addSkills([s]);
                  setInputValue('');
                }}
                className="px-2.5 py-1 rounded-full border border-primary/30 bg-primary-container/40 text-primary text-caption-xs hover:bg-primary-container"
              >
                + {s}
              </button>
            ))}
          </div>
        )}

        {spellingCorrection && (
          <div className="flex items-center justify-between rounded bg-surface-subtle border border-outline px-3 py-1.5 text-caption-xs">
            <span>
              Fixed <strong>{spellingCorrection.from}</strong> →{' '}
              <strong>{spellingCorrection.to}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                const { from, to } = spellingCorrection;
                const nextSkills = doc.skills.map((s) => (s === to ? from : s));
                const nextGroups = categorizeSkills(nextSkills);
                onChange({ ...doc, skills: nextSkills, skillGroups: nextGroups });
                setSpellingCorrection(null);
              }}
              className="text-primary font-semibold hover:underline"
            >
              Undo spelling fix
            </button>
          </div>
        )}
      </div>

      {/* Categorized Tags */}
      <div className="flex flex-col gap-space-3">
        {(Object.keys(SKILL_CATEGORY_LABELS) as SkillCategoryKey[]).map((cat) => (
          <div key={cat} className="rounded-lg border border-outline bg-surface-subtle p-space-3">
            <div className="font-mono text-mono-xs uppercase tracking-wider text-muted mb-2">
              {SKILL_CATEGORY_LABELS[cat]} ({groups[cat].length})
            </div>
            {groups[cat].length === 0 ? (
              <span className="text-caption-xs text-muted">None yet</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {groups[cat].map((skill) => (
                  <span
                    key={skill}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-surface border border-outline text-body-sm text-obsidian"
                  >
                    <span>{skill}</span>
                    <Select
                      aria-label={`Category for ${skill}`}
                      value={cat}
                      onChange={(e) => moveCategory(skill, e.target.value as SkillCategoryKey)}
                      containerClassName="w-[120px]"
                    >
                      {(Object.keys(SKILL_CATEGORY_LABELS) as SkillCategoryKey[]).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </Select>
                    <button
                      type="button"
                      aria-label={`Remove ${skill}`}
                      onClick={() => removeSkill(skill)}
                      className="text-muted hover:text-error font-bold px-0.5"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Local Zero-AI Recommendations */}
      {(mentioned.length > 0 || related.length > 0) && (
        <div className="rounded-lg border border-outline bg-surface p-space-3 flex flex-col gap-2.5">
          {mentioned.length > 0 && (
            <div>
              <div className="font-mono text-mono-xs uppercase text-primary mb-1.5">
                Found in your Projects &amp; Experience (click to add)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {mentioned.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => addSkills([s])}
                    className="px-2.5 py-1 rounded-full border border-primary/40 bg-primary-container/30 text-primary text-caption-xs hover:bg-primary-container"
                  >
                    + {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {related.length > 0 && (
            <div>
              <div className="font-mono text-mono-xs uppercase text-muted mb-1.5">
                Related skills (click to add if you know them)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {related.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => addSkills([s])}
                    className="px-2.5 py-1 rounded-full border border-outline bg-surface-subtle text-on-surface text-caption-xs hover:border-primary"
                  >
                    + {s}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

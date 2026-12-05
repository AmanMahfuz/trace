'use client';

import { useEffect, useRef, useState } from 'react';
import type { ResumeTree } from '@trace/engine';
import { FormattedBoldText } from '@/components/resume/BulletRefinerPopover';
import { highlightMatchedKeywords } from '@/lib/resume-builder/keywordHighlighter';

export function A4ResumePreview({
  tree,
  targetJdKeywords = [],
}: {
  tree: ResumeTree;
  targetJdKeywords?: string[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.72);

  // Dynamically scale the true 794px A4 sheet to fit the right preview pane cleanly
  useEffect(() => {
    const updateScale = () => {
      if (!containerRef.current) return;
      const availableWidth = containerRef.current.clientWidth;
      const nextScale = Math.min(0.88, Math.max(0.45, availableWidth / 794));
      setScale(nextScale);
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const contactItems = [
    tree.contact.location,
    tree.contact.phone,
    tree.contact.email,
    tree.contact.github,
    tree.contact.linkedin,
  ]
    .map((s) => (s ?? '').trim())
    .filter(Boolean);

  const hasExperience = tree.experience.length > 0;
  const hasProjects = tree.projects.length > 0;
  const hasEducation = tree.education.length > 0;
  const hasSkills = tree.skills.length > 0;

  const ExperienceSection = (
    <section className="mt-4">
      <h2 className="border-b border-zinc-300 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-zinc-900">
        Experience
      </h2>
      <div className="mt-2 space-y-2.5">
        {tree.experience.map((exp) => (
          <div key={exp.id}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[12.5px] font-bold text-zinc-900">
                {exp.title || 'Role Title'}
                {exp.company ? ` — ${exp.company}` : ''}
              </p>
              <span className="shrink-0 text-[11.5px] text-zinc-600">
                {[exp.startDate, exp.endDate].filter(Boolean).join(' – ')}
              </span>
            </div>
            {exp.bullets.length > 0 && (
              <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-[1.45] text-zinc-800">
                {exp.bullets.map((b) => (
                  <li key={b.id}>
                    <FormattedBoldText
                      text={highlightMatchedKeywords(b.text, targetJdKeywords)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );

  const ProjectsSection = (
    <section className="mt-4">
      <h2 className="border-b border-zinc-300 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-zinc-900">
        Projects
      </h2>
      {hasProjects ? (
        <div className="mt-2 space-y-2.5">
          {tree.projects.map((proj) => (
            <div key={proj.id}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-[12.5px] font-bold text-zinc-900">
                  {proj.name}
                  {proj.link && (
                    <span className="ml-2 font-normal text-[11px] text-zinc-500">
                      ({proj.link})
                    </span>
                  )}
                </p>
                {proj.tech && proj.tech.length > 0 && (
                  <span className="shrink-0 text-[11px] font-medium text-zinc-600">
                    {proj.tech.join(', ')}
                  </span>
                )}
              </div>
              {proj.bullets.length > 0 && (
                <ul className="mt-1 list-disc space-y-1 pl-4 text-[12px] leading-[1.45] text-zinc-800">
                  {proj.bullets.map((b) => (
                    <li key={b.id}>
                      <FormattedBoldText
                        text={highlightMatchedKeywords(b.text, targetJdKeywords)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 text-[11.5px] italic text-zinc-400">
          Add 2–3 technical projects in Step 4 with stack and measurable outcomes...
        </p>
      )}
    </section>
  );

  return (
    <div ref={containerRef} className="flex w-full justify-center">
      <div
        style={{
          width: 794 * scale,
          height: 1123 * scale,
        }}
        className="relative shrink-0"
      >
        <article
          style={{
            width: 794,
            height: 1123,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
          className="overflow-hidden bg-white px-[48px] py-[44px] text-zinc-900 shadow-[0_12px_40px_rgba(0,0,0,0.08)] ring-1 ring-zinc-200/90 font-sans"
        >
          {/* Left-Aligned ATS Header Block */}
          <header className="border-b border-zinc-200 pb-3">
            <h1 className="text-[22px] font-bold tracking-tight text-zinc-950">
              {tree.contact.name?.trim() || (
                <span className="text-zinc-300">Your Full Name</span>
              )}
            </h1>
            <p className="mt-1 text-[11.5px] text-zinc-600">
              {contactItems.length > 0 ? (
                contactItems.join('  |  ')
              ) : (
                <span className="text-zinc-400">
                  City, State  |  +91 XXXXXXXXXX  |  you@domain.com  |  github.com/username
                </span>
              )}
            </p>
          </header>

          {/* Summary (Only renders when user writes real text) */}
          {tree.summary?.trim() && (
            <section className="mt-4">
              <h2 className="border-b border-zinc-300 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-zinc-900">
                Summary
              </h2>
              <p className="mt-1.5 text-[12px] leading-[1.45] text-zinc-800">
                <FormattedBoldText
                  text={highlightMatchedKeywords(tree.summary.trim(), targetJdKeywords)}
                />
              </p>
            </section>
          )}

          {/* Technical Skills */}
          <section className="mt-4">
            <h2 className="border-b border-zinc-300 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-zinc-900">
              Technical Skills
            </h2>
            {hasSkills ? (
              <p className="mt-1.5 text-[12px] leading-[1.4] text-zinc-800">
                {tree.skills.join(', ')}
              </p>
            ) : (
              <p className="mt-1.5 text-[11.5px] italic text-zinc-400">
                Languages, frameworks, databases, and tools appear here in Step 5...
              </p>
            )}
          </section>

          {/* Dynamic Section Priority: Experience first if present, otherwise Projects first */}
          {hasExperience ? (
            <>
              {ExperienceSection}
              {ProjectsSection}
            </>
          ) : (
            ProjectsSection
          )}

          {/* Education */}
          <section className="mt-4">
            <h2 className="border-b border-zinc-300 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-zinc-900">
              Education
            </h2>
            {hasEducation ? (
              <div className="mt-2 space-y-1.5">
                {tree.education.map((edu) => (
                  <div
                    key={edu.id}
                    className="flex items-baseline justify-between gap-3 text-[12px]"
                  >
                    <div>
                      <span className="font-bold text-zinc-900">{edu.degree}</span>
                      {edu.school ? ` — ${edu.school}` : ''}
                      {edu.gpa ? (
                        <span className="ml-2 text-zinc-600">(CGPA: {edu.gpa})</span>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-[11.5px] text-zinc-600">
                      {edu.year}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-[11.5px] italic text-zinc-400">
                Degree, institution, graduation year, and CGPA appear here in Step 2...
              </p>
            )}
          </section>

          {/* Certifications (Only shown when added) */}
          {tree.certifications && tree.certifications.length > 0 && (
            <section className="mt-4">
              <h2 className="border-b border-zinc-300 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-zinc-900">
                Certifications &amp; Achievements
              </h2>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[12px] leading-[1.4] text-zinc-800">
                {tree.certifications.map((cert, idx) => (
                  <li key={idx}>{cert}</li>
                ))}
              </ul>
            </section>
          )}
        </article>
      </div>
    </div>
  );
}

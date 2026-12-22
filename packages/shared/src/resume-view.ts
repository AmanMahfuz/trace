import {
  DEFAULT_FRESHER_SECTIONS_ORDER,
  ensureHttpsUrl,
  formatShortUrlLabel,
  normalizeResume,
  type ResumeDocument,
} from './resume-document';
import { SKILL_CATEGORY_LABELS, type SkillCategoryKey } from './skill-catalog';

export interface ResumeViewBullet {
  id: string;
  text: string;
}

export interface ResumeViewSkillItem {
  id: string;
  name: string;
}

export interface ResumeViewSkillGroup {
  key: SkillCategoryKey;
  label: string;
  items: ResumeViewSkillItem[];
}

export interface ResumeViewExperienceItem {
  id: string;
  role: string;
  company: string;
  employmentType: string;
  location: string;
  dates: string;
  headerLeft: string;
  subtitleLine: string;
  bullets: ResumeViewBullet[];
}

export interface ResumeViewProjectItem {
  id: string;
  name: string;
  role: string;
  description: string;
  tech: string[];
  dates: string;
  headerLeft: string;
  links: Array<{ label: string; href: string }>;
  bullets: ResumeViewBullet[];
}

export interface ResumeViewEducationItem {
  id: string;
  degree: string;
  branch: string;
  institution: string;
  university: string;
  location: string;
  dates: string;
  scoreText: string;
  coursework: string[];
  headerLeft: string;
  subtitleLine: string;
}

export interface ResumeViewCertificationItem {
  id: string;
  name: string;
  issuer: string;
  date: string;
  credential: string;
  text: string;
}

export interface ResumeViewAchievementItem {
  id: string;
  title: string;
  date: string;
  detail: string;
  text: string;
}

export type ResumeViewSection =
  | { id: 'summary'; kind: 'summary'; title: string; text: string }
  | {
      id: 'skills';
      kind: 'skills';
      title: string;
      groups: ResumeViewSkillGroup[];
      flatSkills: ResumeViewSkillItem[];
    }
  | { id: 'experience'; kind: 'experience'; title: string; items: ResumeViewExperienceItem[] }
  | { id: 'projects'; kind: 'projects'; title: string; items: ResumeViewProjectItem[] }
  | { id: 'education'; kind: 'education'; title: string; items: ResumeViewEducationItem[] }
  | {
      id: 'certifications';
      kind: 'certifications';
      title: string;
      items: ResumeViewCertificationItem[];
    }
  | {
      id: 'achievements';
      kind: 'achievements';
      title: string;
      items: ResumeViewAchievementItem[];
    };

export interface ResumeViewExtraBlock {
  id: string;
  title: string;
  lines: string[];
}

export interface ResumeView {
  header: {
    name: string;
    title: string;
    contactParts: Array<{ text: string; href?: string }>;
  };
  sections: ResumeViewSection[];
  extras: ResumeViewExtraBlock[];
}

function formatEmploymentType(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean || clean === 'unknown' || clean === 'none' || clean === 'n/a') return '';
  const map: Record<string, string> = {
    full_time: 'Full-Time',
    'full-time': 'Full-Time',
    part_time: 'Part-Time',
    'part-time': 'Part-Time',
    internship: 'Internship',
    contract: 'Contract',
    freelance: 'Freelance',
  };
  return map[clean] || raw.trim().replace(/_/g, ' ');
}

export function buildResumeView(input: ResumeDocument | Record<string, unknown>): ResumeView {
  const data = normalizeResume(input);
  const hiddenSet = new Set(data.meta?.hiddenSections ?? []);
  const customTitles = data.meta?.sectionTitles ?? {};

  const contactParts: Array<{ text: string; href?: string }> = [];
  if (data.basics.location) contactParts.push({ text: data.basics.location });
  if (data.basics.email) {
    contactParts.push({ text: data.basics.email, href: `mailto:${data.basics.email}` });
  }
  if (data.basics.phone) contactParts.push({ text: data.basics.phone });

  const linkUrls = Array.from(
    new Set(
      [
        data.basics.linkedin,
        data.basics.github,
        data.basics.portfolio,
        ...data.basics.otherLinks.map((l) => l.url),
        ...data.basics.links,
      ].filter(Boolean)
    )
  );
  for (const rawUrl of linkUrls) {
    const label = formatShortUrlLabel(rawUrl);
    if (label) contactParts.push({ text: label, href: ensureHttpsUrl(rawUrl) });
  }

  // Skill groups with stable IDs
  let skillSeq = 0;
  const skillIdByLower = new Map<string, string>();
  const flatSkills: ResumeViewSkillItem[] = data.skills.map((name) => {
    const id = `skill-${skillSeq++}`;
    skillIdByLower.set(name.toLowerCase(), id);
    return { id, name };
  });

  const groups: ResumeViewSkillGroup[] = [];
  (['languages', 'frameworks', 'databases', 'tools', 'other'] as SkillCategoryKey[]).forEach(
    (cat) => {
      const items = data.skillGroups?.[cat] ?? [];
      if (items.length > 0) {
        groups.push({
          key: cat,
          label: SKILL_CATEGORY_LABELS[cat],
          items: items.map((name) => ({
            id: skillIdByLower.get(name.toLowerCase()) ?? `skill-${skillSeq++}`,
            name,
          })),
        });
      }
    }
  );
  if (groups.length === 0 && flatSkills.length > 0) {
    groups.push({ key: 'other', label: 'Skills', items: flatSkills });
  }

  const order = data.meta?.sectionsOrder?.length
    ? data.meta.sectionsOrder
    : [...DEFAULT_FRESHER_SECTIONS_ORDER];

  const sections: ResumeViewSection[] = [];
  const seenSections = new Set<string>();

  for (const key of order) {
    if (seenSections.has(key) || hiddenSet.has(key) || key === 'basics') continue;
    seenSections.add(key);

    if (key === 'summary' && data.summary) {
      sections.push({
        id: 'summary',
        kind: 'summary',
        title: customTitles.summary || 'Summary',
        text: data.summary,
      });
    } else if (key === 'skills' && (groups.length > 0 || flatSkills.length > 0)) {
      sections.push({
        id: 'skills',
        kind: 'skills',
        title: customTitles.skills || 'Technical Skills',
        groups,
        flatSkills,
      });
    } else if (key === 'experience' && data.experience.length > 0) {
      const items: ResumeViewExperienceItem[] = data.experience.map((exp, idx) => {
        const id = exp.id || `exp-${idx}`;
        const formattedType = formatEmploymentType(exp.employmentType);
        const headerLeft = [exp.role, exp.company].filter(Boolean).join(' — ');
        const subtitleLine = [formattedType, exp.location].filter(Boolean).join(' • ');
        return {
          id,
          role: exp.role,
          company: exp.company,
          employmentType: formattedType,
          location: exp.location,
          dates: exp.dates,
          headerLeft,
          subtitleLine,
          bullets: exp.bullets.map((text, bIdx) => ({
            id: exp.bulletIds?.[bIdx] || `${id}-b-${bIdx}`,
            text,
          })),
        };
      });
      sections.push({
        id: 'experience',
        kind: 'experience',
        title: customTitles.experience || 'Work Experience',
        items,
      });
    } else if (key === 'projects' && data.projects.length > 0) {
      const items: ResumeViewProjectItem[] = data.projects.map((proj, idx) => {
        const id = proj.id || `proj-${idx}`;
        const headerLeft = [
          proj.name,
          proj.role ? `(${proj.role})` : '',
          proj.tech.length > 0 ? `| ${proj.tech.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(' ');
        const links: Array<{ label: string; href: string }> = [];
        if (proj.liveUrl) {
          links.push({ label: formatShortUrlLabel(proj.liveUrl), href: ensureHttpsUrl(proj.liveUrl) });
        }
        if (proj.codeUrl) {
          links.push({ label: formatShortUrlLabel(proj.codeUrl), href: ensureHttpsUrl(proj.codeUrl) });
        }
        return {
          id,
          name: proj.name,
          role: proj.role,
          description: proj.description,
          tech: proj.tech,
          dates: proj.dates,
          headerLeft,
          links,
          bullets: proj.bullets.map((text, bIdx) => ({
            id: proj.bulletIds?.[bIdx] || `${id}-b-${bIdx}`,
            text,
          })),
        };
      });
      sections.push({
        id: 'projects',
        kind: 'projects',
        title: customTitles.projects || 'Projects',
        items,
      });
    } else if (key === 'education' && data.education.length > 0) {
      const items: ResumeViewEducationItem[] = data.education.map((edu, idx) => {
        const id = edu.id || `edu-${idx}`;
        const scoreText =
          !edu.hideScore && edu.score
            ? `${edu.scoreType ? `${edu.scoreType}: ` : ''}${edu.score}`
            : '';
        const headerLeft = [
          [edu.degree, edu.branch].filter(Boolean).join(' in '),
          edu.institution,
          edu.location,
        ]
          .filter(Boolean)
          .join(' — ');
        const subtitleLine = [
          edu.university,
          scoreText,
          edu.coursework.length > 0 ? `Coursework: ${edu.coursework.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(' • ');
        return {
          id,
          degree: edu.degree,
          branch: edu.branch,
          institution: edu.institution,
          university: edu.university,
          location: edu.location,
          dates: edu.dates,
          scoreText,
          coursework: edu.coursework,
          headerLeft,
          subtitleLine,
        };
      });
      sections.push({
        id: 'education',
        kind: 'education',
        title: customTitles.education || 'Education',
        items,
      });
    } else if (key === 'certifications') {
      const items: ResumeViewCertificationItem[] =
        data.certificationItems.length > 0
          ? data.certificationItems.map((c, idx) => ({
              id: c.id || `cert-${idx}`,
              name: c.name,
              issuer: c.issuer,
              date: c.date,
              credential: c.credential,
              text: [c.name, c.issuer, c.date, c.credential].filter(Boolean).join(' — '),
            }))
          : data.certifications.map((c, idx) => ({
              id: `cert-${idx}`,
              name: c,
              issuer: '',
              date: '',
              credential: '',
              text: c,
            }));
      if (items.length > 0) {
        sections.push({
          id: 'certifications',
          kind: 'certifications',
          title: customTitles.certifications || 'Certifications',
          items,
        });
      }
    } else if (key === 'achievements') {
      const items: ResumeViewAchievementItem[] =
        data.achievementItems.length > 0
          ? data.achievementItems.map((a, idx) => ({
              id: a.id || `ach-${idx}`,
              title: a.title,
              date: a.date,
              detail: a.detail,
              text: [a.title, a.date, a.detail].filter(Boolean).join(' — '),
            }))
          : data.achievements.map((a, idx) => ({
              id: `ach-${idx}`,
              title: a,
              date: '',
              detail: '',
              text: a,
            }));
      if (items.length > 0) {
        sections.push({
          id: 'achievements',
          kind: 'achievements',
          title: customTitles.achievements || 'Achievements',
          items,
        });
      }
    }
  }

  const extras: ResumeViewExtraBlock[] = [];
  if (data.extraSections?.languages?.length) {
    extras.push({
      id: 'extra-languages',
      title: 'Languages',
      lines: [data.extraSections.languages.join(', ')],
    });
  }
  const pushExtraEntries = (
    id: string,
    title: string,
    entries?: Array<{ title: string; organization: string; dates: string; detail: string }>
  ) => {
    if (!entries?.length) return;
    extras.push({
      id,
      title,
      lines: entries.map((e) =>
        [e.title, e.organization, e.dates, e.detail].filter(Boolean).join(' — ')
      ),
    });
  };
  pushExtraEntries('extra-volunteering', 'Volunteering', data.extraSections?.volunteering);
  pushExtraEntries('extra-publications', 'Publications', data.extraSections?.publications);
  pushExtraEntries('extra-positions', 'Positions of Responsibility', data.extraSections?.positions);
  for (const custom of data.extraSections?.custom ?? []) {
    if (custom.bullets.length > 0) {
      extras.push({
        id: custom.id,
        title: custom.heading,
        lines: custom.bullets,
      });
    }
  }

  return {
    header: {
      name: data.basics.name || 'Candidate Resume',
      title: data.basics.title,
      contactParts,
    },
    sections,
    extras,
  };
}

export function buildPlainAtsTextFromView(view: ResumeView): string {
  const lines: string[] = [];
  if (view.header.name) lines.push(view.header.name);
  if (view.header.title) lines.push(view.header.title);
  if (view.header.contactParts.length > 0) {
    lines.push(view.header.contactParts.map((c) => c.text).join(' | '));
  }

  for (const sec of view.sections) {
    lines.push('', sec.title.toUpperCase());
    if (sec.kind === 'summary') {
      lines.push(sec.text);
    } else if (sec.kind === 'skills') {
      for (const g of sec.groups) {
        lines.push(`${g.label}: ${g.items.map((i) => i.name).join(', ')}`);
      }
    } else if (sec.kind === 'experience') {
      for (const exp of sec.items) {
        lines.push(exp.dates ? `${exp.headerLeft} (${exp.dates})` : exp.headerLeft);
        if (exp.subtitleLine) lines.push(exp.subtitleLine);
        for (const b of exp.bullets) lines.push(`• ${b.text}`);
      }
    } else if (sec.kind === 'projects') {
      for (const proj of sec.items) {
        lines.push(proj.dates ? `${proj.headerLeft} (${proj.dates})` : proj.headerLeft);
        if (proj.description) lines.push(proj.description);
        for (const b of proj.bullets) lines.push(`• ${b.text}`);
      }
    } else if (sec.kind === 'education') {
      for (const edu of sec.items) {
        lines.push(edu.dates ? `${edu.headerLeft} (${edu.dates})` : edu.headerLeft);
        if (edu.subtitleLine) lines.push(edu.subtitleLine);
      }
    } else if (sec.kind === 'certifications') {
      for (const c of sec.items) lines.push(`• ${c.text}`);
    } else if (sec.kind === 'achievements') {
      for (const a of sec.items) lines.push(`• ${a.text}`);
    }
  }

  for (const ext of view.extras) {
    lines.push('', ext.title.toUpperCase(), ...ext.lines.map((l) => `• ${l}`));
  }

  return lines.join('\n');
}

export function buildPlainAtsText(input: ResumeDocument | Record<string, unknown>): string {
  return buildPlainAtsTextFromView(buildResumeView(input));
}

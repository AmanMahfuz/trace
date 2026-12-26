import { z } from 'zod';
import {
  normalizeSkillEntry,
  parseSkillInputText,
  SKILL_CATEGORY_KEYS,
  type SkillCategoryKey,
} from './skill-catalog';

export const DEFAULT_FRESHER_SECTIONS_ORDER = [
  'basics',
  'summary',
  'education',
  'skills',
  'projects',
  'experience',
  'certifications',
  'achievements',
] as const;

export const DEFAULT_EXPERIENCED_SECTIONS_ORDER = [
  'basics',
  'summary',
  'experience',
  'skills',
  'projects',
  'education',
  'certifications',
  'achievements',
] as const;

export const OtherLinkSchema = z.object({
  label: z.string().default(''),
  url: z.string().default(''),
});

export const SkillGroupsSchema = z.object({
  languages: z.array(z.string()).default([]),
  frameworks: z.array(z.string()).default([]),
  databases: z.array(z.string()).default([]),
  ai: z.array(z.string()).default([]),
  tools: z.array(z.string()).default([]),
  other: z.array(z.string()).default([]),
});

export const CertificationItemSchema = z.object({
  id: z.string().optional(),
  name: z.string().default(''),
  issuer: z.string().default(''),
  date: z.string().default(''),
  credential: z.string().default(''),
});

export const AchievementItemSchema = z.object({
  id: z.string().optional(),
  title: z.string().default(''),
  date: z.string().default(''),
  detail: z.string().default(''),
});

export const ExtraEntryItemSchema = z.object({
  title: z.string().default(''),
  organization: z.string().default(''),
  dates: z.string().default(''),
  detail: z.string().default(''),
});

export const CustomSectionSchema = z.object({
  id: z.string().default('custom-1'),
  heading: z.string().default('Custom Section'),
  bullets: z.array(z.string()).default([]),
});

export const ExtraSectionsSchema = z.object({
  languages: z.array(z.string()).default([]),
  volunteering: z.array(ExtraEntryItemSchema).default([]),
  publications: z.array(ExtraEntryItemSchema).default([]),
  positions: z.array(ExtraEntryItemSchema).default([]),
  custom: z.array(CustomSectionSchema).default([]),
});

export const ResumeLayoutSchema = z.object({
  fontSize: z.number().min(10).max(11.5).default(10.5),
  lineHeight: z.number().min(1.15).max(1.5).default(1.35),
  margin: z.number().min(36).max(54).default(40),
});

export const ResumeMetaSchema = z.object({
  sectionsOrder: z
    .array(z.string())
    .default([...DEFAULT_FRESHER_SECTIONS_ORDER]),
  hiddenSections: z.array(z.string()).default([]),
  sectionTitles: z.record(z.string(), z.string()).default({}),
  layout: ResumeLayoutSchema.default({
    fontSize: 10.5,
    lineHeight: 1.35,
    margin: 40,
  }),
});

export const ResumeDocumentSchema = z.object({
  basics: z.object({
    name: z.string().default(''),
    title: z.string().default(''),
    email: z.string().default(''),
    phone: z.string().default(''),
    location: z.string().default(''),
    linkedin: z.string().default(''),
    github: z.string().default(''),
    portfolio: z.string().default(''),
    otherLinks: z.array(OtherLinkSchema).default([]),
    links: z.array(z.string()).default([]),
  }),
  summary: z.string().default(''),
  skills: z.array(z.string()).default([]),
  skillGroups: SkillGroupsSchema.default({
    languages: [],
    frameworks: [],
    databases: [],
    ai: [],
    tools: [],
    other: [],
  }),
  experience: z
    .array(
      z.object({
        id: z.string().optional(),
        role: z.string().default(''),
        company: z.string().default(''),
        employmentType: z.string().default(''),
        location: z.string().default(''),
        startDate: z.string().default(''),
        endDate: z.string().default(''),
        current: z.boolean().default(false),
        dates: z.string().default(''),
        bullets: z.array(z.string()).default([]),
        bulletIds: z.array(z.string()).optional(),
        technologies: z.array(z.string()).default([]),
        sourceText: z.string().optional(),
      })
    )
    .default([]),
  projects: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().default(''),
        description: z.string().default(''),
        role: z.string().default(''),
        tech: z.array(z.string()).default([]),
        liveUrl: z.string().default(''),
        codeUrl: z.string().default(''),
        dates: z.string().default(''),
        bullets: z.array(z.string()).default([]),
        bulletIds: z.array(z.string()).optional(),
        sourceText: z.string().optional(),
      })
    )
    .default([]),
  education: z
    .array(
      z.object({
        id: z.string().optional(),
        institution: z.string().default(''),
        degree: z.string().default(''),
        branch: z.string().default(''),
        university: z.string().default(''),
        location: z.string().default(''),
        dates: z.string().default(''),
        pursuing: z.boolean().default(false),
        scoreType: z.string().default('CGPA'),
        score: z.string().default(''),
        hideScore: z.boolean().default(false),
        coursework: z.array(z.string()).default([]),
      })
    )
    .default([]),
  certifications: z.array(z.string()).default([]),
  certificationItems: z.array(CertificationItemSchema).default([]),
  achievements: z.array(z.string()).default([]),
  achievementItems: z.array(AchievementItemSchema).default([]),
  extraSections: ExtraSectionsSchema.default({
    languages: [],
    volunteering: [],
    publications: [],
    positions: [],
    custom: [],
  }),
  meta: ResumeMetaSchema.default({
    sectionsOrder: [...DEFAULT_FRESHER_SECTIONS_ORDER],
    hiddenSections: [],
    sectionTitles: {},
    layout: { fontSize: 10.5, lineHeight: 1.35, margin: 40 },
  }),
});

export type ResumeDocument = z.infer<typeof ResumeDocumentSchema>;

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function asString(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return '';
}

function normForHash(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim();
}

function hashContent(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function uniqueStableId(base: string, seen: Map<string, number>): string {
  const n = (seen.get(base) ?? 0) + 1;
  seen.set(base, n);
  return n === 1 ? base : `${base}-${n}`;
}

function toStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((item) => asString(item)).filter(Boolean);
  }
  if (typeof val === 'string') {
    return parseSkillInputText(val);
  }
  return [];
}

function parenBalance(text: string): { open: number; close: number } {
  let open = 0;
  let close = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(' || text[i] === '[' || text[i] === '{') open++;
    else if (text[i] === ')' || text[i] === ']' || text[i] === '}') close++;
  }
  return { open, close };
}

function sanitizeCorruptedSkill(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  // Heal previously corrupted nested/repeated parenthetical strings like:
  // "Supabase (Auth, Supabase (Auth, Row-Level Security), Supabase (Auth"
  const { open, close } = parenBalance(trimmed);
  if (open > 1 || open !== close) {
    const firstParen = trimmed.indexOf('(');
    if (firstParen > 0) {
      const prefix = trimmed.slice(0, firstParen).trim();
      const prefixLower = prefix.toLowerCase();
      // If the prefix repeats inside the string, collapse to a single clean "Prefix (unique inner terms)"
      if (trimmed.toLowerCase().indexOf(prefixLower, firstParen) !== -1) {
        const innerRaw = trimmed
          .slice(firstParen + 1)
          .replace(new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\(', 'gi'), '')
          .replace(/[()]/g, '');
        const innerParts = Array.from(
          new Set(
            innerRaw
              .split(',')
              .map((p) => p.trim())
              .filter(Boolean)
          )
        );
        return innerParts.length > 0 ? [`${prefix} (${innerParts.join(', ')})`] : [prefix];
      }
    }
    // Strip dangling unmatched '(' (and any unclosed tail if no ')') or dangling ')'
    if (open > close) {
      const lastOpen = trimmed.lastIndexOf('(');
      const beforeOpen = lastOpen > 0 ? trimmed.slice(0, lastOpen).trim() : '';
      return [beforeOpen || trimmed.replace(/\(/g, '').trim()].filter(Boolean);
    }
    if (close > open) {
      return [trimmed.replace(/^\)+|\)+$/g, '').trim()].filter(Boolean);
    }
  }
  return [trimmed];
}

function toSkillArray(val: unknown): string[] {
  const rawList = Array.isArray(val)
    ? val.map((item) => asString(item).trim()).filter(Boolean)
    : typeof val === 'string'
      ? parseSkillInputText(val)
      : [];

  // Stitch ONLY adjacent split parenthetical pairs (e.g. ["Supabase (Auth", "Row-Level Security)"])
  const stitched: string[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const curr = rawList[i];
    const currBal = parenBalance(curr);
    if (currBal.open > currBal.close && i + 1 < rawList.length) {
      const next = rawList[i + 1];
      const nextBal = parenBalance(next);
      if (nextBal.close > nextBal.open) {
        stitched.push(`${curr}, ${next}`);
        i++;
        continue;
      }
    }
    stitched.push(curr);
  }

  const healed = stitched.flatMap((item) =>
    sanitizeCorruptedSkill(item).flatMap((clean) => parseSkillInputText(clean))
  );

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const s of healed) {
    const clean = s.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(clean);
  }
  return deduped;
}

export function stripMarkdownBold(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*\*/g, '').trim();
}

function extractBullets(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((b) => {
      if (typeof b === 'string') return stripMarkdownBold(b);
      const rec = asRecord(b);
      return stripMarkdownBold(asString(rec.text));
    })
    .filter(Boolean);
}

export function formatShortUrlLabel(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\s+/g, '');
  if (!trimmed) return '';
  return trimmed.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');
}

export function ensureHttpsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\s+/g, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function categorizeSkills(
  skills: string[],
  existingGroups?: Partial<Record<SkillCategoryKey, string[]>>
): Record<SkillCategoryKey, string[]> {
  const groups: Record<SkillCategoryKey, string[]> = {
    languages: [],
    frameworks: [],
    databases: [],
    ai: [],
    tools: [],
    other: [],
  };
  const assigned = new Set<string>();
  const existingCatByLower = new Map<string, SkillCategoryKey>();

  if (existingGroups) {
    SKILL_CATEGORY_KEYS.forEach((cat) => {
      for (const item of existingGroups[cat] ?? []) {
        const clean = item.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!existingCatByLower.has(key)) {
          existingCatByLower.set(key, cat);
        }
      }
    });
  }

  // Iterate in `skills` order so `reorder_skills` reorders items inside every category too
  for (const raw of skills) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (assigned.has(key)) continue;
    const catalogCat = normalizeSkillEntry(clean).category;
    const prevCat = existingCatByLower.get(key);
    let targetCat: SkillCategoryKey;
    if (!prevCat || prevCat === 'other') {
      targetCat = catalogCat;
    } else if (prevCat === 'databases' && (catalogCat === 'tools' || catalogCat === 'ai')) {
      targetCat = catalogCat;
    } else if (catalogCat === 'ai' && prevCat !== 'ai') {
      targetCat = 'ai';
    } else {
      targetCat = prevCat;
    }
    groups[targetCat].push(clean);
    assigned.add(key);
  }

  return groups;
}

/**
 * Normalizes any resume shape (ResumeDocument, CandidateProfile, old resumes.content_json,
 * ResumeTree/ResumeSchema, or tailored application snapshot) into a single ResumeDocument.
 */
export function normalizeResume(input: unknown): ResumeDocument {
  const root = asRecord(input);
  const basicsObj = asRecord(root.basics);
  const contactObj = asRecord(root.contact);

  const rawOtherLinks = Array.isArray(basicsObj.otherLinks)
    ? basicsObj.otherLinks
        .map((item) => {
          const rec = asRecord(item);
          return { label: asString(rec.label), url: asString(rec.url) };
        })
        .filter((l) => l.url)
    : [];

  const flatLinksPool = Array.from(
    new Set(
      [
        ...toStringArray(basicsObj.links),
        ...toStringArray(root.links),
        asString(basicsObj.linkedin),
        asString(contactObj.linkedin),
        asString(root.linkedin_url),
        asString(basicsObj.github),
        asString(contactObj.github),
        asString(root.github_url),
        asString(basicsObj.portfolio),
        asString(basicsObj.website),
        asString(contactObj.website),
        asString(root.website_url),
        ...rawOtherLinks.map((l) => l.url),
      ].filter(Boolean)
    )
  );

  const linkedin =
    asString(basicsObj.linkedin) ||
    asString(contactObj.linkedin) ||
    asString(root.linkedin_url) ||
    flatLinksPool.find((u) => /linkedin\.com/i.test(u)) ||
    '';

  const github =
    asString(basicsObj.github) ||
    asString(contactObj.github) ||
    asString(root.github_url) ||
    flatLinksPool.find((u) => /github\.com/i.test(u)) ||
    '';

  const portfolio =
    asString(basicsObj.portfolio) ||
    asString(basicsObj.website) ||
    asString(contactObj.website) ||
    asString(root.website_url) ||
    flatLinksPool.find(
      (u) =>
        u !== linkedin &&
        u !== github &&
        !rawOtherLinks.some((ol) => ol.url === u)
    ) ||
    '';

  const remainingLinks = flatLinksPool.filter(
    (u) =>
      u !== linkedin &&
      u !== github &&
      u !== portfolio &&
      !rawOtherLinks.some((ol) => ol.url === u)
  );
  const otherLinks = [
    ...rawOtherLinks,
    ...remainingLinks.map((url) => ({ label: formatShortUrlLabel(url), url })),
  ];

  const links = Array.from(
    new Set([linkedin, github, portfolio, ...otherLinks.map((o) => o.url)].filter(Boolean))
  );

  const expSeen = new Map<string, number>();
  const experienceRaw = Array.isArray(root.experience) ? root.experience : [];
  const experience = experienceRaw
    .map((item) => {
      const exp = asRecord(item);
      const role = stripMarkdownBold(asString(exp.role) || asString(exp.title));
      const company = stripMarkdownBold(asString(exp.company));
      const startDate =
        asString(exp.start_date) || asString(exp.startDate) || asString(exp.start);
      const endDate =
        asString(exp.end_date) || asString(exp.endDate) || asString(exp.end);
      const current = Boolean(exp.current) || /^present$/i.test(endDate);
      const dates =
        asString(exp.dates) ||
        asString(exp.duration) ||
        [startDate, current ? 'Present' : endDate].filter(Boolean).join(' – ');

      const id =
        asString(exp.id) ||
        uniqueStableId(
          `exp_${hashContent(normForHash(`${role}|${company}|${dates}`))}`,
          expSeen
        );

      const combinedBullets = Array.from(
        new Set([
          ...extractBullets(exp.bullets),
          ...extractBullets(exp.responsibilities),
          ...extractBullets(exp.accomplishments),
        ])
      );
      const rawBulletIds = Array.isArray(exp.bulletIds) ? exp.bulletIds.map(asString) : [];
      const bulletSeen = new Map<string, number>();
      const bulletIds = combinedBullets.map((text, bIdx) => {
        const existing = rawBulletIds[bIdx];
        if (existing) {
          bulletSeen.set(existing, (bulletSeen.get(existing) ?? 0) + 1);
          return existing;
        }
        return uniqueStableId(`${id}.${hashContent(normForHash(text))}`, bulletSeen);
      });

      return {
        id,
        role,
        company,
        employmentType: asString(exp.employmentType) || asString(exp.employment_type),
        location: asString(exp.location),
        startDate,
        endDate,
        current,
        dates,
        bullets: combinedBullets,
        bulletIds,
        technologies: toStringArray(exp.technologies),
        sourceText: asString(exp.sourceText) || undefined,
      };
    })
    .filter((e) => e.role || e.company || e.dates || e.bullets.length > 0);

  const projSeen = new Map<string, number>();
  const projectsRaw = Array.isArray(root.projects) ? root.projects : [];
  const projects = projectsRaw
    .map((item) => {
      const proj = asRecord(item);
      const name = stripMarkdownBold(asString(proj.name));
      const id =
        asString(proj.id) ||
        uniqueStableId(`proj_${hashContent(normForHash(name))}`, projSeen);
      const liveUrl = asString(proj.liveUrl) || asString(proj.url);
      const codeUrl = asString(proj.codeUrl) || asString(proj.repoUrl);
      const bullets = extractBullets(proj.bullets);
      const rawBulletIds = Array.isArray(proj.bulletIds) ? proj.bulletIds.map(asString) : [];
      const bulletSeen = new Map<string, number>();
      const bulletIds = bullets.map((text, bIdx) => {
        const existing = rawBulletIds[bIdx];
        if (existing) {
          bulletSeen.set(existing, (bulletSeen.get(existing) ?? 0) + 1);
          return existing;
        }
        return uniqueStableId(`${id}.${hashContent(normForHash(text))}`, bulletSeen);
      });
      return {
        id,
        name,
        description: stripMarkdownBold(asString(proj.description)),
        role: stripMarkdownBold(asString(proj.role)),
        tech: toStringArray(proj.tech ?? proj.tech_stack),
        liveUrl,
        codeUrl,
        dates: asString(proj.dates) || asString(proj.link),
        bullets,
        bulletIds,
        sourceText: asString(proj.sourceText) || undefined,
      };
    })
    .filter((p) => p.name || p.tech.length > 0 || p.dates || p.bullets.length > 0);

  const educationRaw = Array.isArray(root.education) ? root.education : [];
  const education = educationRaw
    .map((item, idx) => {
      const edu = asRecord(item);
      const id = asString(edu.id) || `edu-${idx}`;
      const start = asString(edu.start_date);
      const end = asString(edu.end_date);
      const dates =
        asString(edu.dates) ||
        [start, end].filter(Boolean).join(' – ') ||
        asString(edu.graduation_year) ||
        asString(edu.grad_year) ||
        asString(edu.year);

      return {
        id,
        institution: asString(edu.institution) || asString(edu.school),
        degree: asString(edu.degree),
        branch: asString(edu.branch),
        university: asString(edu.university),
        location: asString(edu.location),
        dates,
        pursuing: Boolean(edu.pursuing) || /present|expected|pursuing/i.test(dates),
        scoreType: asString(edu.scoreType) || 'CGPA',
        score: asString(edu.score) || asString(edu.cgpa) || asString(edu.gpa),
        hideScore: Boolean(edu.hideScore),
        coursework: toStringArray(edu.coursework),
      };
    })
    .filter((ed) => ed.institution || ed.degree || ed.branch || ed.dates || ed.score);

  const rawCertItems = Array.isArray(root.certificationItems) ? root.certificationItems : [];
  const rawCertStrings = Array.isArray(root.certifications) ? root.certifications : [];
  const certificationItems =
    rawCertItems.length > 0
      ? rawCertItems
          .map((c) => {
            const rec = asRecord(c);
            return {
              name: asString(rec.name),
              issuer: asString(rec.issuer),
              date: asString(rec.date),
              credential: asString(rec.credential),
            };
          })
          .filter((c) => c.name || c.issuer || c.date || c.credential)
      : rawCertStrings
          .map((c) => {
            if (typeof c === 'string') {
              const parts = c.split(' — ').map((p) => p.trim());
              return {
                name: parts[0] ?? '',
                issuer: parts[1] ?? '',
                date: parts[2] ?? '',
                credential: '',
              };
            }
            const rec = asRecord(c);
            return {
              name: asString(rec.name),
              issuer: asString(rec.issuer),
              date: asString(rec.date),
              credential: asString(rec.credential),
            };
          })
          .filter((c) => c.name || c.issuer || c.date || c.credential);

  const certifications =
    rawCertStrings.length > 0
      ? rawCertStrings
          .map((c) => {
            if (typeof c === 'string') return c.trim();
            const rec = asRecord(c);
            return [asString(rec.name), asString(rec.issuer), asString(rec.date)]
              .filter(Boolean)
              .join(' — ');
          })
          .filter(Boolean)
      : certificationItems
          .map((c) => [c.name, c.issuer, c.date].filter(Boolean).join(' — '))
          .filter(Boolean);

  const rawAchItems = Array.isArray(root.achievementItems) ? root.achievementItems : [];
  const rawAchStrings = toStringArray(root.achievements);
  const achievementItems =
    rawAchItems.length > 0
      ? rawAchItems
          .map((a) => {
            const rec = asRecord(a);
            return {
              title: asString(rec.title),
              date: asString(rec.date),
              detail: asString(rec.detail),
            };
          })
          .filter((a) => a.title || a.detail)
      : rawAchStrings.map((str) => ({ title: str, date: '', detail: '' }));

  const achievements =
    rawAchStrings.length > 0
      ? rawAchStrings
      : achievementItems
          .map((a) => [a.title, a.date, a.detail].filter(Boolean).join(' — '))
          .filter(Boolean);

  const rawSkillGroups = asRecord(root.skillGroups);
  const flatSkills = toSkillArray(root.skills);
  const groupedSkillsList = [
    ...toSkillArray(rawSkillGroups.languages),
    ...toSkillArray(rawSkillGroups.frameworks),
    ...toSkillArray(rawSkillGroups.databases),
    ...toSkillArray(rawSkillGroups.ai),
    ...toSkillArray(rawSkillGroups.tools),
    ...toSkillArray(rawSkillGroups.other),
  ];
  const dedupedSkillMap = new Map<string, string>();
  for (const rawSkill of [...flatSkills, ...groupedSkillsList]) {
    const clean = rawSkill.trim();
    if (!clean) continue;
    const canonKey = normalizeSkillEntry(clean).skill.toLowerCase();
    if (!dedupedSkillMap.has(canonKey)) {
      dedupedSkillMap.set(canonKey, clean);
    }
  }
  const rawSkillSet = Array.from(dedupedSkillMap.values());
  // Collect inner parenthetical modifiers (e.g. "Auth", "Row-Level Security" inside "Supabase (Auth, Row-Level Security)")
  const coveredInnerTerms = new Set<string>();
  for (const skill of rawSkillSet) {
    const parenMatch = skill.match(/\(([^)]+)\)/);
    if (!parenMatch) continue;
    for (const part of parenMatch[1].split(',')) {
      const inner = part.trim().toLowerCase();
      if (inner) coveredInnerTerms.add(inner);
    }
  }
  // Drop bare duplicates when a more specific variant exists (e.g. "Ollama" + "Ollama (qwen2.5:3b)", "Supabase" + "Supabase (Auth, Row-Level Security)")
  // and drop standalone terms already covered inside a parenthesized modifier.
  const mergedSkills = rawSkillSet.filter((skill) => {
    const lower = skill.toLowerCase();
    if (coveredInnerTerms.has(lower)) return false;
    return !rawSkillSet.some((other) => {
      const otherLower = other.toLowerCase();
      if (otherLower === lower || otherLower.length <= lower.length) return false;
      return (
        otherLower.startsWith(`${lower} (`) ||
        otherLower.startsWith(`${lower},`) ||
        otherLower.endsWith(` ${lower}`)
      );
    });
  });
  const skillGroups = categorizeSkills(mergedSkills, {
    languages: toSkillArray(rawSkillGroups.languages),
    frameworks: toSkillArray(rawSkillGroups.frameworks),
    databases: toSkillArray(rawSkillGroups.databases),
    ai: toSkillArray(rawSkillGroups.ai),
    tools: toSkillArray(rawSkillGroups.tools),
    other: toSkillArray(rawSkillGroups.other),
  });

  const extraObj = asRecord(root.extraSections);
  const parseExtraEntries = (val: unknown) =>
    Array.isArray(val)
      ? val
          .map((item) => {
            const rec = asRecord(item);
            return {
              title: asString(rec.title),
              organization: asString(rec.organization),
              dates: asString(rec.dates),
              detail: asString(rec.detail),
            };
          })
          .filter((x) => x.title || x.organization || x.detail)
      : [];

  const customSections = Array.isArray(extraObj.custom)
    ? extraObj.custom
        .map((c, idx) => {
          const rec = asRecord(c);
          return {
            id: asString(rec.id) || `custom-${idx + 1}`,
            heading: asString(rec.heading) || 'Custom Section',
            bullets: extractBullets(rec.bullets),
          };
        })
        .filter((c) => c.heading || c.bullets.length > 0)
    : [];

  const metaObj = asRecord(root.meta);
  const layoutObj = asRecord(metaObj.layout);
  const rawOrder = toStringArray(metaObj.sectionsOrder);
  const defaultOrder =
    experience.length > 0
      ? [...DEFAULT_EXPERIENCED_SECTIONS_ORDER]
      : [...DEFAULT_FRESHER_SECTIONS_ORDER];
  const sectionsOrder =
    rawOrder.length > 0
      ? Array.from(new Set([...rawOrder, ...defaultOrder]))
      : defaultOrder;

  return ResumeDocumentSchema.parse({
    basics: {
      name:
        asString(basicsObj.name) ||
        asString(contactObj.name) ||
        asString(root.full_name) ||
        asString(root.name),
      title:
        asString(basicsObj.title) ||
        asString(contactObj.title) ||
        asString(root.headline) ||
        asString(root.title),
      email:
        asString(basicsObj.email) ||
        asString(contactObj.email) ||
        asString(root.email),
      phone:
        asString(basicsObj.phone) ||
        asString(contactObj.phone) ||
        asString(root.phone),
      location:
        asString(basicsObj.location) ||
        asString(contactObj.location) ||
        asString(root.location),
      linkedin,
      github,
      portfolio,
      otherLinks,
      links,
    },
    summary: stripMarkdownBold(
      asString(root.summary) ||
        asString(basicsObj.summary) ||
        asString(contactObj.summary)
    ),
    skills: mergedSkills,
    skillGroups,
    experience,
    projects,
    education,
    certifications,
    certificationItems,
    achievements,
    achievementItems,
    extraSections: {
      languages: toStringArray(extraObj.languages),
      volunteering: parseExtraEntries(extraObj.volunteering),
      publications: parseExtraEntries(extraObj.publications),
      positions: parseExtraEntries(extraObj.positions),
      custom: customSections,
    },
    meta: {
      sectionsOrder,
      hiddenSections: toStringArray(metaObj.hiddenSections),
      sectionTitles: asRecord(metaObj.sectionTitles) as Record<string, string>,
      layout: {
        fontSize:
          typeof layoutObj.fontSize === 'number'
            ? Math.min(11.5, Math.max(10, layoutObj.fontSize))
            : 10.5,
        lineHeight:
          typeof layoutObj.lineHeight === 'number'
            ? Math.min(1.5, Math.max(1.15, layoutObj.lineHeight))
            : 1.35,
        margin:
          typeof layoutObj.margin === 'number'
            ? Math.min(54, Math.max(36, layoutObj.margin))
            : 40,
      },
    },
  });
}

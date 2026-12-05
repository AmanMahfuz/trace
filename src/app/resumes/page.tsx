import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  MasterResumesClient,
  type MasterResumeItem,
} from '@/components/resume/MasterResumesClient';

function extractBulletStrings(items: unknown[]): string[] {
  return items
    .flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const bullets = (entry as { bullets?: unknown }).bullets;
      if (!Array.isArray(bullets)) return [];
      return bullets.map((b) =>
        typeof b === 'string'
          ? b
          : b && typeof b === 'object' && 'text' in b && typeof (b as { text?: unknown }).text === 'string'
            ? (b as { text: string }).text
            : ''
      );
    })
    .filter((b): b is string => b.trim().length > 0);
}

function computeQuickAtsHygieneScore(parsedJson: Record<string, unknown>): {
  score: number;
  warnings: string[];
} {
  const warnings: string[] = [];
  let score = 100;

  const summary = typeof parsedJson.summary === 'string' ? parsedJson.summary.trim() : '';
  const skills = Array.isArray(parsedJson.skills) ? parsedJson.skills : [];
  const experience = Array.isArray(parsedJson.experience) ? parsedJson.experience : [];
  const projects = Array.isArray(parsedJson.projects) ? parsedJson.projects : [];
  const education = Array.isArray(parsedJson.education) ? parsedJson.education : [];

  const allBullets = [
    ...extractBulletStrings(experience),
    ...extractBulletStrings(projects),
  ];

  if (!summary) {
    score -= 10;
    warnings.push('Missing summary section');
  } else if (summary.split(/\s+/).filter(Boolean).length > 32) {
    score -= 8;
    warnings.push('Summary exceeds 32 words');
  }

  if (skills.length < 5) {
    score -= 12;
    warnings.push('Fewer than 5 technical skills listed');
  }

  if (experience.length === 0 && projects.length === 0) {
    score -= 25;
    warnings.push('No projects or experience entries');
  }

  if (education.length === 0) {
    score -= 15;
    warnings.push('Missing education block');
  }

  const longBullets = allBullets.filter(
    (b) => b.split(/\s+/).filter(Boolean).length > 26
  );
  if (longBullets.length > 0) {
    score -= Math.min(15, longBullets.length * 5);
    warnings.push(`${longBullets.length} bullet(s) exceed 26 words`);
  }

  const quantifiedCount = allBullets.filter((b) =>
    /\b\d+(\.\d+)?(\+|%|x|ms|s|k|M)?\b/i.test(b)
  ).length;
  if (quantifiedCount < 3) {
    score -= 10;
    warnings.push(`Only ${quantifiedCount}/3 target quantified bullets`);
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    warnings,
  };
}

export default async function MasterResumesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: canonicalRows }, { data: studioRows }] = await Promise.all([
    supabase
      .from('canonical_profiles')
      .select('id, title, is_active, parsed_json, created_at, updated_at')
      .eq('user_id', user.id)
      .order('is_active', { ascending: false })
      .order('updated_at', { ascending: false }),
    supabase
      .from('resumes')
      .select('id, title, is_default, ats_score, content_json, created_at, updated_at')
      .eq('user_id', user.id)
      .order('is_default', { ascending: false })
      .order('updated_at', { ascending: false }),
  ]);

  const items: MasterResumeItem[] = [];

  for (const row of canonicalRows ?? []) {
    const data = (row.parsed_json ?? {}) as Record<string, unknown>;
    const hygiene = computeQuickAtsHygieneScore(data);
    items.push({
      id: row.id,
      sourceTable: 'canonical_profiles',
      title: row.title || 'Canonical Master Resume',
      isActive: Boolean(row.is_active),
      atsScore: hygiene.score,
      warnings: hygiene.warnings,
      skillCount: Array.isArray(data.skills) ? data.skills.length : 0,
      projectCount: Array.isArray(data.projects) ? data.projects.length : 0,
      updatedAt: row.updated_at || row.created_at,
      resumeData: data,
    });
  }

  for (const row of studioRows ?? []) {
    const data = (row.content_json ?? {}) as Record<string, unknown>;
    const hygiene = computeQuickAtsHygieneScore(data);
    items.push({
      id: row.id,
      sourceTable: 'resumes',
      title: row.title || 'Studio Draft',
      isActive: Boolean(row.is_default),
      atsScore: typeof row.ats_score === 'number' ? row.ats_score : hygiene.score,
      warnings: hygiene.warnings,
      skillCount: Array.isArray(data.skills) ? data.skills.length : 0,
      projectCount: Array.isArray(data.projects) ? data.projects.length : 0,
      updatedAt: row.updated_at || row.created_at,
      resumeData: data,
    });
  }

  return <MasterResumesClient initialItems={items} />;
}

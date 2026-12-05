/**
 * Wraps matched JD keywords in **bold** markers safely (max 3 per bullet, skipping already-bolded terms).
 */
export function highlightMatchedKeywords(
  bullet: string,
  targetKeywords: string[],
  maxBoldPerBullet = 3
): string {
  if (!bullet.trim() || targetKeywords.length === 0) return bullet;

  // Strip existing ** markers first to prevent nested ****
  let clean = bullet.replace(/\*\*/g, '');
  let boldCount = 0;

  // Sort longer keywords first (e.g., "Next.js" before "JS", "PostgreSQL" before "SQL")
  const sortedKeywords = Array.from(
    new Set(targetKeywords.map((k) => k.trim()).filter((k) => k.length >= 2))
  ).sort((a, b) => b.length - a.length);

  for (const kw of sortedKeywords) {
    if (boldCount >= maxBoldPerBullet) break;

    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?<!\\*\\*)\\b(${escaped})\\b(?!\\*\\*)`, 'i');

    if (regex.test(clean)) {
      clean = clean.replace(regex, '**$1**');
      boldCount += 1;
    }
  }

  return clean;
}

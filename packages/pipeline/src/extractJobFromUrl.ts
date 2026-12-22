import { scrapeJobUrl, validateSafeUrl } from '@/lib/scrape';

export class UrlBlockedError extends Error {
  constructor(
    public readonly url: string,
    message = 'This job board blocked automated fetching. Paste the job description text directly.'
  ) {
    super(message);
    this.name = 'UrlBlockedError';
  }
}

export function isSingleUrlInput(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function resolveJobDescriptionText(rawInput: string): Promise<{
  text: string;
  sourceUrl: string | null;
  scrapedTitle?: string;
  scrapedCompany?: string;
}> {
  const trimmed = rawInput.trim();
  if (!isSingleUrlInput(trimmed)) {
    return { text: trimmed, sourceUrl: null };
  }

  // Enforce full SSRF protection (protocol, private IP ranges, DNS resolution, redirect checks)
  try {
    await validateSafeUrl(trimmed);
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : 'Local or private network URLs are not allowed.';
    throw new UrlBlockedError(trimmed, message);
  }

  try {
    const scraped = await scrapeJobUrl(trimmed);
    return {
      text: scraped.raw_text,
      sourceUrl: trimmed,
      scrapedTitle: scraped.title,
      scrapedCompany: scraped.company,
    };
  } catch (err: unknown) {
    if (err instanceof UrlBlockedError) throw err;
    const msg = err instanceof Error ? err.message : '';
    if (/401|403|406|429|999/.test(msg)) {
      throw new UrlBlockedError(trimmed);
    }
    throw new UrlBlockedError(
      trimmed,
      msg || 'Timed out or blocked while reading that link. Paste the job description text directly.'
    );
  }
}

import { NextResponse } from 'next/server';

export const maxDuration = 30;
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';

const RequestSchema = z.object({
  repoUrl: z.string().min(10).max(300),
});

const KNOWN_TECH_TERMS = [
  'TypeScript',
  'JavaScript',
  'Python',
  'Java',
  'Go',
  'Rust',
  'React',
  'Next.js',
  'React Native',
  'Vue',
  'Node.js',
  'Express',
  'FastAPI',
  'Django',
  'Flask',
  'PostgreSQL',
  'MySQL',
  'SQLite',
  'MongoDB',
  'Redis',
  'Supabase',
  'Firebase',
  'Prisma',
  'Tailwind CSS',
  'Docker',
  'Kubernetes',
  'AWS',
  'GCP',
  'Vercel',
  'GitHub Actions',
  'GraphQL',
  'REST API',
  'Playwright',
  'Jest',
  'Vitest',
];

const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;

function isDisallowedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h !== 'github.com' && h !== 'www.github.com';
}

function parseGitHubRepoUrl(raw: string): { owner: string; repo: string } | null {
  try {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    // Block userinfo bypasses like https://github.com@evil.com/owner/repo
    if (url.username || url.password) return null;
    // Block custom ports
    if (url.port) return null;
    if (isDisallowedHost(url.hostname)) return null;
    const parts = url.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!SAFE_SEGMENT.test(owner) || !SAFE_SEGMENT.test(repo)) {
      return null;
    }
    if (owner === '.' || owner === '..' || repo === '.' || repo === '..') {
      return null;
    }
    return { owner, repo };
  } catch {
    return null;
  }
}

function cleanReadmeText(markdown: string): string {
  return markdown
    // Remove HTML tags/comments
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    // Remove fenced code blocks
    .replace(/```[\s\S]*?```/g, ' ')
    // Remove markdown images/badges
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    // Turn links [text](url) into text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Drop heading hashes and list markers
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[\-*+]\s+/gm, '')
    .replace(/[*_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

function humanizeRepoName(repo: string): string {
  return repo
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function POST(req: Request) {
  const enabled =
    process.env.ENABLE_GITHUB_IMPORT !== 'false' &&
    process.env.NEXT_PUBLIC_ENABLE_GITHUB_IMPORT !== 'false';
  if (!enabled) {
    return NextResponse.json(
      { error: 'GitHub README import is currently disabled.' },
      { status: 404 }
    );
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const allowed = await checkRateLimit(user.id, 'github-readme', 20);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Hourly rate limit exceeded (20/hour). Please try again shortly.' },
        { status: 429 }
      );
    }

    let body: z.infer<typeof RequestSchema>;
    try {
      body = RequestSchema.parse(await req.json());
    } catch {
      return NextResponse.json({ error: 'Enter a valid public GitHub repository URL.' }, { status: 400 });
    }

    const parsed = parseGitHubRepoUrl(body.repoUrl);
    if (!parsed) {
      return NextResponse.json(
        { error: 'Only public github.com/<owner>/<repo> URLs are supported.' },
        { status: 400 }
      );
    }

    const { owner, repo } = parsed;
    const baseHeaders = {
      'User-Agent': 'trace-resume-studio',
    };

    const [metaRes, readmeRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers: { ...baseHeaders, Accept: 'application/vnd.github+json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      }),
      fetch(`https://api.github.com/repos/${owner}/${repo}/readme`, {
        headers: { ...baseHeaders, Accept: 'application/vnd.github.raw+json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      }),
    ]);

    if (
      (metaRes.status >= 300 && metaRes.status < 400) ||
      (readmeRes.status >= 300 && readmeRes.status < 400)
    ) {
      return NextResponse.json(
        {
          error:
            'Redirecting URLs are not supported. Paste the canonical github.com/<owner>/<repo> URL.',
        },
        { status: 400 }
      );
    }

    if (
      metaRes.status === 429 ||
      (metaRes.status === 403 && metaRes.headers.get('x-ratelimit-remaining') === '0')
    ) {
      return NextResponse.json(
        {
          error:
            "GitHub's public API limit (~60 requests/hour per IP) was reached. Wait a bit or describe your project directly.",
        },
        { status: 429 }
      );
    }

    if (!metaRes.ok) {
      return NextResponse.json(
        { error: 'Could not read that GitHub repo — make sure it is public.' },
        { status: 404 }
      );
    }

    const meta = (await metaRes.json().catch(() => ({}))) as {
      name?: string;
      description?: string | null;
      language?: string | null;
      topics?: string[];
      html_url?: string;
    };

    const rawReadme = readmeRes.ok ? await readmeRes.text().catch(() => '') : '';
    const cleanedReadme = cleanReadmeText(rawReadme);
    const repoDesc = (meta.description || '').trim();
    const rawDescription =
      repoDesc && cleanedReadme && !cleanedReadme.toLowerCase().includes(repoDesc.toLowerCase())
        ? `${repoDesc}. ${cleanedReadme}`.slice(0, 600)
        : cleanedReadme || repoDesc || `${humanizeRepoName(meta.name || repo)} project on GitHub.`;

    const poolText = `${meta.language || ''} ${(meta.topics ?? []).join(' ')} ${rawDescription}`;
    const detectedTools: string[] = [];
    const seen = new Set<string>();
    const addTool = (t: string) => {
      const clean = t.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      detectedTools.push(clean);
    };

    if (meta.language) addTool(meta.language);
    for (const term of KNOWN_TECH_TERMS) {
      const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(term)}(?![a-z0-9])`, 'i');
      if (re.test(poolText)) addTool(term);
    }
    for (const topic of (meta.topics ?? []).slice(0, 5)) {
      if (topic.length <= 24 && detectedTools.length < 10) {
        addTool(topic);
      }
    }

    return NextResponse.json({
      name: humanizeRepoName(meta.name || repo),
      codeUrl: meta.html_url || `https://github.com/${owner}/${repo}`,
      tools: detectedTools.slice(0, 10),
      rawDescription,
    });
  } catch {
    return NextResponse.json(
      { error: 'Timed out or could not read that GitHub repository.' },
      { status: 502 }
    );
  }
}

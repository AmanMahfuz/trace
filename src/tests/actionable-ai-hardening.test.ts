import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetUser = vi.fn();
const mockCheckRateLimit = vi.fn();
const mockCallAI = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: mockGetUser,
    },
  }),
}));

vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: unknown[]) => mockCheckRateLimit(...args),
}));

vi.mock('@/lib/ai/provider', () => ({
  callAI: (...args: unknown[]) => mockCallAI(...args),
}));

describe('Actionable AI hardening guards', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-qa-1' } } });
    mockCheckRateLimit.mockResolvedValue(true);
    delete process.env.ENABLE_COPILOT;
    delete process.env.NEXT_PUBLIC_ENABLE_COPILOT;
    delete process.env.ENABLE_GITHUB_IMPORT;
    delete process.env.NEXT_PUBLIC_ENABLE_GITHUB_IMPORT;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
  });

  it('copilot returns 404 when feature flag is off', async () => {
    const { POST } = await import('@/app/api/resumes/copilot/route');
    const req = new Request('http://localhost/api/resumes/copilot', {
      method: 'POST',
      body: JSON.stringify({
        message: 'I know React',
        resumeContext: { skills: [], experience: [], projects: [], education: [] },
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(404);
    expect(mockCallAI).not.toHaveBeenCalled();
  });

  it('copilot rejects fabricated source_quote, invented metrics, unmentioned skills, and uses bulletId', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    mockCallAI.mockResolvedValueOnce({
      reply: 'Drafted edits based on your message.',
      followUpQuestion: null,
      patches: [
        // Fabricated quote -> must be rejected
        {
          action: 'add_skills',
          source_quote: 'I built Kubernetes clusters',
          skills: ['React'],
        },
        // Valid quote + React allowed, Docker NOT in user words -> only React survives
        {
          action: 'add_skills',
          source_quote: 'built a college fest website with React',
          skills: ['React', 'Docker'],
        },
        // Valid bulletId update with invented number -> must be rejected
        {
          action: 'update_bullet',
          source_quote: 'fest website',
          bulletId: 'proj_1.b1',
          after: 'Built a fest website used by 5000 students.',
        },
      ],
    });

    const req = new Request('http://localhost/api/resumes/copilot', {
      method: 'POST',
      body: JSON.stringify({
        message: 'I built a college fest website with React and I know React',
        resumeContext: {
          skills: [],
          experience: [],
          projects: [
            {
              id: 'proj_1',
              name: 'Fest Site',
              tech: ['React'],
              dates: '',
              bullets: [{ id: 'proj_1.b1', text: 'Built a fest website for college students.' }],
            },
          ],
          education: [],
        },
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.patches).toHaveLength(1);
    expect(json.patches[0].action).toBe('add_skills');
    expect(json.patches[0].payload.skills).toEqual(['React']);
  });

  it('github-readme returns 404 when feature flag is off', async () => {
    const { POST } = await import('@/app/api/resumes/github-readme/route');
    const req = new Request('http://localhost/api/resumes/github-readme', {
      method: 'POST',
      body: JSON.stringify({ repoUrl: 'https://github.com/vercel/next.js' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(404);
  });

  it('github-readme blocks SSRF URLs, userinfo bypass, non-GitHub hosts, redirects, and handles rate limits', async () => {
    process.env.ENABLE_GITHUB_IMPORT = 'true';
    const { POST } = await import('@/app/api/resumes/github-readme/route');

    const badUrls = [
      'http://localhost/owner/repo',
      'http://127.0.0.1/owner/repo',
      'https://github.com@evil.com/owner/repo',
      'https://gitlab.com/owner/repo',
      'https://github.com:8443/owner/repo',
    ];

    for (const repoUrl of badUrls) {
      const req = new Request('http://localhost/api/resumes/github-readme', {
        method: 'POST',
        body: JSON.stringify({ repoUrl }),
      });
      const res = await POST(req);
      expect(res.status, repoUrl).toBe(400);
    }

    // Redirect rejected
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 302 }));
    const redirectRes = await POST(
      new Request('http://localhost/api/resumes/github-readme', {
        method: 'POST',
        body: JSON.stringify({ repoUrl: 'https://github.com/owner/redirect-repo' }),
      })
    );
    expect(redirectRes.status).toBe(400);

    // Rate limit (403 + x-ratelimit-remaining: 0) -> 429 clear message
    global.fetch = vi.fn().mockResolvedValue(
      new Response('rate limited', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0' },
      })
    );
    const rlRes = await POST(
      new Request('http://localhost/api/resumes/github-readme', {
        method: 'POST',
        body: JSON.stringify({ repoUrl: 'https://github.com/owner/repo' }),
      })
    );
    expect(rlRes.status).toBe(429);
    const rlJson = await rlRes.json();
    expect(rlJson.error).toMatch(/60 requests\/hour/i);

    // Private / missing repo -> 404
    global.fetch = vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 }));
    const missingRes = await POST(
      new Request('http://localhost/api/resumes/github-readme', {
        method: 'POST',
        body: JSON.stringify({ repoUrl: 'https://github.com/owner/private-repo' }),
      })
    );
    expect(missingRes.status).toBe(404);
  });
});

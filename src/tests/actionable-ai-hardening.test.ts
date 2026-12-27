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
    process.env.ENABLE_COPILOT = 'false';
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

  it('copilot is enabled by default when env flags are unset', async () => {
    const { POST } = await import('@/app/api/resumes/copilot/route');
    const req = new Request('http://localhost/api/resumes/copilot', {
      method: 'POST',
      body: JSON.stringify({
        message: 'Add a degree at Harvard',
        resumeContext: { skills: [], experience: [], projects: [], education: [] },
      }),
    });
    const res = await POST(req);
    expect(res.status).not.toBe(404);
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
    process.env.ENABLE_GITHUB_IMPORT = 'false';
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

  it('copilot adds B.Sc Mathematics from MG University verbatim with skippable questions and app-written copy', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'I have a BSc in Mathematics from MG University',
          resumeContext: { skills: [], experience: [], projects: [], education: [] },
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockCallAI).not.toHaveBeenCalled();
    const json = await res.json();
    expect(json.statusMessage).toBe("Here's a card to review.");
    expect(json.statusMessage).not.toMatch(/\b(noted|added|saved|updated)\b/i);
    expect(json.patches).toHaveLength(1);
    expect(json.patches[0].action).toBe('add_education');
    expect(json.patches[0].payload).toMatchObject({
      degree: 'B.Sc',
      branch: 'Mathematics',
      institution: 'MG University',
      dates: '',
      score: '',
      datesMissing: true,
    });
    expect(json.patches[0].source_quote).toContain('MG University');
    expect(json.followUpQuestions).toEqual([
      'Which college?',
      'When did you finish, or when will you?',
    ]);
  });

  it('copilot updates existing matching education entry with only user numbers', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'I finished in 2021 with 8.1 CGPA',
          resumeContext: {
            skills: [],
            experience: [],
            projects: [],
            education: [
              {
                degree: 'B.Sc',
                branch: 'Mathematics',
                institution: 'MG University',
                university: 'MG University',
                dates: '',
                score: '',
                scoreType: 'CGPA',
              },
            ],
          },
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.statusMessage).toBe("Here's a card to review.");
    expect(json.patches).toHaveLength(1);
    expect(json.patches[0].action).toBe('update_education');
    expect(json.patches[0].payload).toMatchObject({
      targetIndex: 0,
      degree: 'B.Sc',
      dates: '2021',
      score: '8.1',
      scoreType: 'CGPA',
      datesMissing: false,
    });
  });

  it('copilot asks questions and adds nothing for vague degree at Harvard', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'Add a degree at Harvard',
          resumeContext: { skills: [], experience: [], projects: [], education: [] },
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.patches).toEqual([]);
    expect(json.followUpQuestions.length).toBeGreaterThanOrEqual(1);
    expect(json.statusMessage).toBe('');
  });

  it('copilot asks where Docker was used instead of adding unproven skill', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'Add Docker to my skills',
          resumeContext: { skills: [], experience: [], projects: [], education: [] },
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockCallAI).not.toHaveBeenCalled();
    const json = await res.json();
    expect(json.patches).toEqual([]);
    expect(json.followUpQuestions[0]).toMatch(/where have you used docker/i);
    expect(json.statusMessage).toBe('');
  });

  it('copilot shows plain message when AI is unavailable', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');
    mockCallAI.mockRejectedValueOnce(new Error('AI disabled'));

    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'Help me tighten my summary based on what I have built',
          resumeContext: {
            summary: 'Software builder working on web tools.',
            skills: ['Python'],
            experience: [],
            projects: [],
            education: [],
          },
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.patches).toEqual([]);
    expect(json.aiUnavailable).toBe(true);
    expect(json.statusMessage).toMatch(/temporarily unavailable/i);
  });

  it('reconcileExtractedEducation keeps MG University verbatim and parses messy brain-dump education', async () => {
    const { reconcileExtractedEducation, parseEducationFromText } = await import('@trace/shared');

    const reverted = reconcileExtractedEducation(
      'education also in mg university 2018 to 2021 bsc in maths',
      [
        {
          institution: 'Mahatma Gandhi University',
          degree: 'BSc',
          branch: 'Mathematics',
          dates: '2018 – 2021',
          score: '8.9', // invented, not in rawText!
        },
      ]
    );
    expect(reverted[0].institution).toBe('MG University');
    expect(reverted[0].degree).toBe('B.Sc');
    expect(reverted[0].dates).toBe('2018 – 2021');
    expect(reverted[0].score).toBeNull();

    const parsedMessy = parseEducationFromText(
      'education also in mg university 2018 to 2021 bsc in maths'
    );
    expect(parsedMessy).toMatchObject({
      degree: 'B.Sc',
      branch: 'Mathematics',
      institution: 'MG University',
      dates: '2018 – 2021',
    });
  });

  it('copilot refuses target-role tailoring without evidence immediately without calling AI', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'make my resume better for a DevOps job',
          resumeContext: { skills: ['React'], experience: [], projects: [], education: [] },
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockCallAI).not.toHaveBeenCalled();
    const json = await res.json();
    expect(json.patches).toEqual([]);
    expect(json.followUpQuestions).toHaveLength(1);
    expect(json.followUpQuestions[0]).toMatch(/devops/i);
    expect(json.followUpQuestions[0]).toMatch(/can't invent/i);
    expect(json.statusMessage).toBe('');
  });

  it('copilot resolves cleanly with timeout fallback when AI stalls past COPILOT_TIMEOUT_MS', async () => {
    process.env.ENABLE_COPILOT = 'true';
    process.env.COPILOT_TIMEOUT_MS = '50';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    mockCallAI.mockImplementationOnce(() => new Promise(() => {}));

    const start = Date.now();
    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'Help me tighten my summary based on what I have built',
          resumeContext: {
            summary: 'Software builder working on web tools.',
            skills: ['Python'],
            experience: [],
            projects: [],
            education: [],
          },
        }),
      })
    );
    const elapsed = Date.now() - start;

    expect(res.status).toBe(200);
    expect(elapsed).toBeLessThan(1500);
    const json = await res.json();
    expect(json.patches).toEqual([]);
    expect(json.aiUnavailable).toBe(true);
    expect(json.statusMessage).toMatch(/took too long/i);
  });

  it('copilot returns deterministic fallback message on 0-patch refusal with no followUpQuestion', async () => {
    process.env.ENABLE_COPILOT = 'true';
    const { POST } = await import('@/app/api/resumes/copilot/route');

    mockCallAI.mockResolvedValueOnce({
      patches: [],
      followUpQuestion: null,
      suggestedSection: null,
    });

    const res = await POST(
      new Request('http://localhost/api/resumes/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: 'Please improve my wording overall',
          resumeContext: {
            summary: 'Software builder working on web tools.',
            skills: ['Python'],
            experience: [],
            projects: [],
            education: [],
          },
        }),
      })
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.patches).toEqual([]);
    expect(json.aiUnavailable).toBe(false);
    expect(json.statusMessage).toBe(
      "I couldn't do that yet. You can edit any section directly in the Studio tabs."
    );
  });
});

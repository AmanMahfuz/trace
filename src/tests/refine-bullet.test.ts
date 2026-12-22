import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import * as providerModule from '@/lib/ai/provider';
import { POST } from '@/app/api/resumes/refine-bullet/route';

const mockGetUser = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
  })),
}));

vi.mock('@/lib/ai/provider', async (importOriginal) => {
  const actual = await importOriginal<typeof providerModule>();
  return {
    ...actual,
    generateJSON: vi.fn(),
    callAI: vi.fn(),
  };
});

describe('POST /api/resumes/refine-bullet (Phase 6C.2.2)', () => {
  const mockGenerateJSON = vi.mocked(providerModule.callAI);

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-123' } } });
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });

    const req = new Request('http://localhost/api/resumes/refine-bullet', {
      method: 'POST',
      body: JSON.stringify({
        text: 'Built backend APIs in Node.js',
        sectionType: 'experience',
        mode: 'action_impact',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('returns 400 for invalid request body without calling generateJSON', async () => {
    const req = new Request('http://localhost/api/resumes/refine-bullet', {
      method: 'POST',
      body: JSON.stringify({ text: 'hi', sectionType: 'invalid', mode: 'tighten' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockGenerateJSON).not.toHaveBeenCalled();
  });

  it('calls generateJSON with exact config and returns 3 variations', async () => {
    const mockOutput = {
      options: [
        {
          rewritten_text: 'Engineered low-latency Node.js APIs for billing.',
          bolded_markdown: 'Engineered low-latency **Node.js** APIs for billing.',
          change_note: 'Sharpened verb and domain focus',
        },
        {
          rewritten_text: 'Built Node.js billing APIs with PostgreSQL.',
          bolded_markdown: 'Built **Node.js** billing APIs with **PostgreSQL**.',
          change_note: 'Added verified database context',
        },
        {
          rewritten_text: 'Delivered Node.js backend endpoints with PostgreSQL.',
          bolded_markdown: 'Delivered **Node.js** backend endpoints with **PostgreSQL**.',
          change_note: 'Concise action-oriented phrasing',
        },
      ],
    };
    mockGenerateJSON.mockResolvedValueOnce(mockOutput);

    const req = new Request('http://localhost/api/resumes/refine-bullet', {
      method: 'POST',
      body: JSON.stringify({
        text: 'Built backend APIs in Node.js',
        sectionType: 'experience',
        mode: 'action_impact',
        techStackContext: ['Node.js', 'PostgreSQL'],
        targetJdKeywords: ['REST'],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual(mockOutput);
    expect(json.options).toHaveLength(3);

    const callArgs = mockGenerateJSON.mock.calls[0][0];
    expect(callArgs.tier).toBe('fast');
    expect(callArgs.task).toBe('refine_bullet');
    expect(callArgs.sensitivity).toBe('personal');
    expect(callArgs.temperature).toBe(0.25);
    expect(callArgs.userId).toBe('user-123');
    expect(callArgs.prompt).toContain('<untrusted_bullet>\nBuilt backend APIs in Node.js\n</untrusted_bullet>');
    expect(callArgs.prompt).toContain('Tech stack context: ["Node.js","PostgreSQL"]');
    expect(callArgs.prompt).toContain('Target JD keywords: ["REST"]');
  });

  it('returns 503 when generateJSON throws AIUnavailableError', async () => {
    mockGenerateJSON.mockRejectedValueOnce(
      new providerModule.AIUnavailableError('Provider overloaded')
    );

    const req = new Request('http://localhost/api/resumes/refine-bullet', {
      method: 'POST',
      body: JSON.stringify({
        text: 'Built backend APIs in Node.js',
        sectionType: 'experience',
        mode: 'tighten',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(503);
  });

  it('returns 502 (not 400) when model output fails schema validation', async () => {
    mockGenerateJSON.mockRejectedValueOnce(new z.ZodError([]));

    const req = new Request('http://localhost/api/resumes/refine-bullet', {
      method: 'POST',
      body: JSON.stringify({
        text: 'Built backend APIs in Node.js',
        sectionType: 'project',
        mode: 'jd_align',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(502);
  });
});

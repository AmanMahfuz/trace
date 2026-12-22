import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/applications/[id]/verify-skill/route';
import { validateRefinedOption } from '@/lib/tailoring/factGuard';

const mockGetUser = vi.fn();
const mockSingleApp = vi.fn();
const mockInsertSingle = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: (table: string) => {
      if (table === 'applications') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: mockSingleApp,
              }),
            }),
          }),
        };
      }
      return {
        insert: (row: unknown) => ({
          select: () => ({
            single: () => mockInsertSingle(row),
          }),
        }),
      };
    },
  }),
}));

describe('POST /api/applications/[id]/verify-skill', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockSingleApp.mockResolvedValue({ data: { id: 'app-1' }, error: null });
    mockInsertSingle.mockImplementation(async (row: Record<string, unknown>) => ({
      data: { id: 'diff-1', ...row },
      error: null,
    }));
  });

  it('rejects a vague example with HTTP 400', async () => {
    const req = new NextRequest('http://localhost/api/applications/app-1/verify-skill', {
      method: 'POST',
      body: JSON.stringify({
        skill: 'Docker',
        whereUsed: 'Lab',
        whatDid: 'used it',
        result: 'ok',
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: 'app-1' }) });
    expect(res.status).toBe(400);
    expect(mockInsertSingle).not.toHaveBeenCalled();
  });

  it('rejects an exaggerated claim when factGuard detects unsupported numbers or tools', () => {
    const guard = validateRefinedOption(
      { rewritten_text: 'Containerized Node.js API with Kubernetes reducing latency by 95%' },
      ['Containerized Node.js API for Campus Ride Share'],
      ['Containerized Node.js API for Campus Ride Share']
    );

    expect(guard.valid).toBe(false);
    expect(guard.reasons.length).toBeGreaterThan(0);
  });

  it('saves a valid candidate-typed bullet with status pending (requires explicit approval)', async () => {
    const req = new NextRequest('http://localhost/api/applications/app-1/verify-skill', {
      method: 'POST',
      body: JSON.stringify({
        skill: 'Docker',
        whereUsed: 'Campus Ride Share',
        whatDid: 'Containerized Node.js API with Docker',
        result: 'Cut local setup time to 2 minutes',
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: 'app-1' }) });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.diff.status).toBe('pending');
    expect(json.diff.suggested_text).toBe(
      'Containerized Node.js API with Docker (Campus Ride Share) — Cut local setup time to 2 minutes'
    );
  });
});

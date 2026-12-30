import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { normalizeResume } from '@/lib/schemas';
import {
  reorderResumeForTrack,
  reviewResumeWithoutJd,
} from '@/components/resume-builder/resumeReview';

const mockGetUser = vi.fn();
const mockSingle = vi.fn();
const mockSaveMasterResume = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: mockSingle,
          }),
        }),
      }),
    }),
  }),
}));

vi.mock('@/lib/resumes/saveMasterResume', () => ({
  saveMasterResume: (...args: unknown[]) => mockSaveMasterResume(...args),
}));

const VALID_ID = '89a4e9b6-a584-4feb-966b-466030f4f0da';

describe('No-JD Resume Studio review & track reorder', () => {
  it('reviewResumeWithoutJd flags thin bullets, weak openers, repeated verbs, missing basics/dates, listed-only skills, and overflow', () => {
    const doc = normalizeResume({
      basics: { name: 'Rohan', title: '', links: [] },
      summary: '',
      skills: ['Docker'],
      education: [{ degree: 'B.Tech', institution: 'NIT', dates: '' }],
      experience: [],
      projects: [
        {
          name: 'Tiny App',
          tech: [],
          bullets: [
            'Worked on login page.',
            'Built feature one with basic helper methods inside repo.',
            'Built feature two with basic helper methods inside repo.',
            'Built feature three with basic helper methods inside repo.',
          ],
        },
      ],
    });

    const items = reviewResumeWithoutJd(doc, 'Resume currently spills onto 2 pages.');
    const ids = new Set(items.map((i) => i.id));
    expect(ids.has('page-overflow')).toBe(true);
    expect(ids.has('missing-basics')).toBe(true);
    expect(ids.has('thin-bullets')).toBe(true);
    expect(ids.has('weak-openers')).toBe(true);
    expect(ids.has('repeated-verb')).toBe(true);
    expect(ids.has('edu-missing-dates')).toBe(true);
    expect(ids.has('listed-only-skills')).toBe(true);
    expect(ids.has('summary-missing')).toBe(true);
    expect(ids.has('projects-no-tech')).toBe(true);
    expect(ids.has('no-outcomes')).toBe(true);
    expect(items[0].severity).toBe('high');
  });

  it('reviewResumeWithoutJd reports zero high/medium issues on a clean strong resume', () => {
    const doc = normalizeResume({
      basics: {
        name: 'Rohan Nair',
        title: 'Backend Developer',
        links: ['https://github.com/rohan'],
      },
      summary:
        'Backend Developer with a B.Tech in Computer Science focused on reliable Python APIs, PostgreSQL databases, and automated testing across team projects.',
      skills: ['Python', 'FastAPI', 'PostgreSQL'],
      education: [{ degree: 'B.Tech', branch: 'CS', institution: 'NIT', dates: '2021 – 2025' }],
      experience: [
        {
          role: 'Backend Intern',
          company: 'KiteLabs',
          dates: 'May 2024 – Jul 2024',
          bullets: [
            'Engineered 12 REST API endpoints using Python and FastAPI backed by PostgreSQL with row-level checks.',
            'Automated regression checks with pytest across 4 core order workflows prior to deployment.',
          ],
        },
      ],
      projects: [],
    });

    const items = reviewResumeWithoutJd(doc, null);
    expect(items.filter((i) => i.severity === 'high' || i.severity === 'medium')).toEqual([]);
  });

  it('reorderResumeForTrack bubbles matching items first without altering or inventing facts', () => {
    const doc = normalizeResume({
      skills: ['Figma', 'HTML', 'PostgreSQL', 'Python', 'FastAPI'],
      projects: [
        {
          name: 'Landing UI',
          tech: ['Figma', 'HTML'],
          bullets: ['Designed a static landing page for a student club.'],
        },
        {
          name: 'PulseQueue API',
          tech: ['Python', 'FastAPI', 'PostgreSQL'],
          bullets: ['Implemented background job retries with FastAPI and PostgreSQL.'],
        },
      ],
      experience: [],
    });

    const backendDoc = reorderResumeForTrack(doc, 'backend');
    expect(backendDoc.projects[0].name).toBe('PulseQueue API');
    expect(backendDoc.skills.slice(0, 3).sort()).toEqual(['FastAPI', 'PostgreSQL', 'Python']);
    expect([...backendDoc.skills].sort()).toEqual([...doc.skills].sort());
    expect(backendDoc.projects.map((p) => p.bullets)).toEqual(
      [...doc.projects].reverse().map((p) => p.bullets)
    );
  });
});

describe('POST /api/resumes/[id]/duplicate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockSaveMasterResume.mockResolvedValue({ resumeId: 'new-copy-id' });
  });

  it('rejects invalid UUID (400) and unauthenticated requests (401)', async () => {
    const { POST } = await import('@/app/api/resumes/[id]/duplicate/route');
    const badRes = await POST(new NextRequest('http://localhost'), {
      params: Promise.resolve({ id: 'bad-id' }),
    });
    expect(badRes.status).toBe(400);

    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    const unauthRes = await POST(new NextRequest('http://localhost'), {
      params: Promise.resolve({ id: VALID_ID }),
    });
    expect(unauthRes.status).toBe(401);
  });

  it('returns 404 when source resume is missing', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'not found' } });
    const { POST } = await import('@/app/api/resumes/[id]/duplicate/route');
    const res = await POST(new NextRequest('http://localhost'), {
      params: Promise.resolve({ id: VALID_ID }),
    });
    expect(res.status).toBe(404);
  });

  it('duplicates resume with setAsMaster: false and clean (Copy) title', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: VALID_ID,
        title: 'Base Resume',
        content_json: { basics: { name: 'Rohan Nair' }, skills: ['Python'] },
      },
      error: null,
    });
    const { POST } = await import('@/app/api/resumes/[id]/duplicate/route');
    const res = await POST(new NextRequest('http://localhost'), {
      params: Promise.resolve({ id: VALID_ID }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      resumeId: 'new-copy-id',
      id: 'new-copy-id',
      title: 'Base Resume (Copy)',
    });
    expect(mockSaveMasterResume).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        title: 'Base Resume (Copy)',
        setAsMaster: false,
      })
    );
  });
});

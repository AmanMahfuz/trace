import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToBuffer } from '@react-pdf/renderer';
import { extractText } from 'unpdf';
import { normalizeResume, ResumeDocumentSchema, type CandidateProfile } from '@/lib/schemas';
import { saveMasterResume } from '../../apps/web/src/lib/resumes/saveMasterResume';
import { TraceA4PdfDocument } from '@/components/resume/TraceA4PdfDocument';
import type { SupabaseClient } from '@supabase/supabase-js';

describe('ResumeDocument Round-Trip: extraction -> save -> normalize -> PDF -> extract text', () => {
  it('preserves every date, bullet, link, branch, score, certification, and achievement end-to-end', async () => {
    const extractedProfile: CandidateProfile = {
      full_name: 'Aman Mahfuz',
      email: 'aman@example.com',
      phone: '+91-9876543210',
      location: 'Bengaluru, India',
      links: ['https://github.com/aman-trace', 'https://linkedin.com/in/aman-trace'],
      summary: 'Systems-focused full-stack engineer building deterministic career tools.',
      skills: ['TypeScript', 'Next.js', 'PostgreSQL', 'Docker'],
      skill_categories: {
        languages: ['TypeScript'],
        frameworks_libraries: ['Next.js'],
        databases_infrastructure: ['PostgreSQL', 'Docker'],
        tools_platforms: [],
      },
      explicit_skills: ['Docker'],
      demonstrated_skills: [
        { skill: 'TypeScript', evidence_source: 'Experience: Software Intern' },
        { skill: 'PostgreSQL', evidence_source: 'Project: Trace Engine' },
      ],
      inferred_skills: [],
      experience: [
        {
          role: 'Software Engineering Intern',
          company: 'Acme Cloud',
          employment_type: 'internship',
          start_date: 'May 2024',
          end_date: 'Aug 2024',
          duration: 'May 2024 – Aug 2024',
          responsibilities: ['Built REST APIs in TypeScript'],
          accomplishments: ['Reduced p95 query latency by 35%'],
          bullets: [
            'Built REST APIs in TypeScript for multi-tenant billing',
            'Reduced p95 query latency by 35% with PostgreSQL indexing',
          ],
          technologies: ['TypeScript', 'PostgreSQL'],
        },
      ],
      projects: [
        {
          name: 'Trace Engine',
          tech: ['Next.js', 'PostgreSQL'],
          dates: 'Jan 2025 – Mar 2025',
          bullets: [
            'Implemented fact-locked diffing pipeline with zero hallucinated claims',
          ],
          evidence_summary: null,
        },
      ],
      education: [
        {
          institution: 'NIT Trichy',
          degree: 'MCA',
          branch: 'Computer Applications',
          start_date: '2025',
          end_date: '2027',
          dates: '2025 – 2027',
          graduation_year: '2027',
          score: '8.75 CGPA',
        },
      ],
      certifications: ['AWS Certified Cloud Practitioner'],
      achievements: ['Smart India Hackathon 2024 Finalist'],
      evidence_references: [],
      extraction_quality: {
        confidence: 'high',
        missing_information: [],
        warnings: [],
      },
    };

    // Capture what saveMasterResume writes to resumes.content_json and canonical_profiles.parsed_json
    let savedContentJson: unknown = null;
    let savedCanonicalJson: unknown = null;

    const mockSupabase = {
      from: (table: string) => {
        if (table === 'resumes') {
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
            insert: (payload: { content_json: unknown }) => {
              savedContentJson = payload.content_json;
              return {
                select: () => ({
                  single: async () => ({ data: { id: 'resume-rt-1' }, error: null }),
                }),
              };
            },
          };
        }
        if (table === 'canonical_profiles') {
          return {
            update: () => ({
              eq: () => ({
                neq: async () => ({ error: null }),
              }),
            }),
            upsert: async (payload: { parsed_json: unknown }) => {
              savedCanonicalJson = payload.parsed_json;
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    } as unknown as SupabaseClient;

    // 1. Extraction -> ResumeDocument -> saveMasterResume
    const preSaveDoc = normalizeResume(extractedProfile);
    const { resumeId } = await saveMasterResume({
      supabase: mockSupabase,
      userId: 'user-1',
      title: 'Master Resume',
      content: preSaveDoc,
    });
    expect(resumeId).toBe('resume-rt-1');

    // 2. Validate saved content_json against ResumeDocumentSchema
    const fromContentJson = ResumeDocumentSchema.parse(normalizeResume(savedContentJson));
    const fromCanonicalJson = ResumeDocumentSchema.parse(normalizeResume(savedCanonicalJson));
    expect(fromCanonicalJson).toEqual(fromContentJson);

    // 3. Render PDF from ResumeDocument and extract PDF text
    const pdfBuffer = await renderToBuffer(
      React.createElement(TraceA4PdfDocument, { data: fromContentJson }) as Parameters<
        typeof renderToBuffer
      >[0]
    );
    expect(pdfBuffer.byteLength).toBeGreaterThan(1000);

    const extracted = await extractText(new Uint8Array(pdfBuffer));
    const pdfText = Array.isArray(extracted.text)
      ? extracted.text.join('\n')
      : String(extracted.text);

    // 4. Assert every date, bullet, link, branch, score, certification, and achievement survives
    expect(pdfText).toContain('Aman Mahfuz');
    expect(pdfText).toContain('github.com/aman-trace');
    expect(pdfText).toContain('linkedin.com/in/aman-trace');
    expect(pdfText).toContain('May 2024 – Aug 2024');
    expect(pdfText).toContain('Built REST APIs in TypeScript for multi-tenant billing');
    expect(pdfText).toContain('Reduced p95 query latency by 35% with PostgreSQL indexing');
    expect(pdfText).toContain('Jan 2025 – Mar 2025');
    expect(pdfText).toContain('Implemented fact-locked diffing pipeline with zero hallucinated claims');
    expect(pdfText).toContain('Computer Applications');
    expect(pdfText).toContain('2025 – 2027');
    expect(pdfText).toContain('8.75 CGPA');
    expect(pdfText).toContain('AWS Certified Cloud Practitioner');
    expect(pdfText).toContain('Smart India Hackathon 2024 Finalist');
  });

  it('normalizes legacy saved rows and tailored application shapes into ResumeDocument', () => {
    const legacyRow = {
      basics: {
        name: 'Legacy User',
        email: 'legacy@example.com',
        github: 'https://github.com/legacy',
        summary: 'Legacy summary',
      },
      education: [{ school: 'Old Univ', degree: 'B.Tech', grad_year: 2024, cgpa: '8.1' }],
      experience: [
        {
          title: 'Backend Dev',
          company: 'OldCo',
          startDate: '2023',
          endDate: '2024',
          bullets: [{ id: '1', text: 'Maintained APIs' }],
        },
      ],
      certifications: [{ name: 'CKAD', issuer: 'CNCF', date: '2024' }],
      achievements: ['Dean List'],
    };

    const doc = normalizeResume(legacyRow);
    expect(doc.basics.name).toBe('Legacy User');
    expect(doc.basics.links).toEqual(['https://github.com/legacy']);
    expect(doc.summary).toBe('Legacy summary');
    expect(doc.education[0]).toMatchObject({
      institution: 'Old Univ',
      degree: 'B.Tech',
      branch: '',
      dates: '2024',
      score: '8.1',
    });
    expect(doc.experience[0]).toMatchObject({
      role: 'Backend Dev',
      company: 'OldCo',
      dates: '2023 – 2024',
      bullets: ['Maintained APIs'],
    });
    expect(doc.certifications).toEqual(['CKAD — CNCF — 2024']);
    expect(doc.achievements).toEqual(['Dean List']);
  });
});

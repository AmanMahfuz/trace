import { describe, it, expect } from 'vitest';
import {
  CandidateProfileSchema,
  JobSpecSchema,
  type CandidateProfile,
  type JobSpec,
} from '@/lib/schemas/ingest';
import {
  containsSkillToken,
  evaluateCandidateJobMatch,
} from '@/lib/intelligence/matching';

function makeProfile(overrides: Partial<CandidateProfile> = {}): CandidateProfile {
  return CandidateProfileSchema.parse({
    full_name: 'Alex Morgan',
    skills: [],
    experience: [],
    projects: [],
    education: [],
    ...overrides,
  });
}

function makeJobSpec(overrides: Partial<JobSpec> = {}): JobSpec {
  return JobSpecSchema.parse({
    company_name: 'Acme AI',
    role_title: 'Backend Engineer',
    required_skills: [],
    preferred_skills: [],
    responsibilities: [],
    ...overrides,
  });
}

describe('Phase 3 Matching Intelligence Engine', () => {
  it('1. gives demonstrated skills significantly higher credit than explicit-only skills', () => {
    const job = makeJobSpec({
      required_skills: ['TypeScript', 'PostgreSQL'],
      responsibilities: ['Build REST APIs'],
    });

    const demonstratedProfile = makeProfile({
      skills: ['TypeScript', 'PostgreSQL'],
      demonstrated_skills: [
        { skill: 'TypeScript', evidence_source: 'Experience: Backend Intern at Acme' },
        { skill: 'PostgreSQL', evidence_source: 'Project: QueryPulse' },
      ],
      experience: [
        {
          role: 'Backend Intern',
          company: 'Acme',
          bullets: ['Built REST APIs in TypeScript and PostgreSQL.'],
        },
      ],
    });

    const explicitOnlyProfile = makeProfile({
      skills: ['TypeScript', 'PostgreSQL'],
      explicit_skills: ['TypeScript', 'PostgreSQL'],
      experience: [
        {
          role: 'Intern',
          company: 'Beta',
          bullets: ['Assisted with documentation.'],
        },
      ],
    });

    const demoMatch = evaluateCandidateJobMatch({ profile: demonstratedProfile, jobSpec: job });
    const explicitMatch = evaluateCandidateJobMatch({ profile: explicitOnlyProfile, jobSpec: job });

    expect(demoMatch.dimensions.skill_demonstration.score).toBe(100);
    expect(explicitMatch.dimensions.skill_demonstration.score).toBe(45);
    expect(demoMatch.overall_score!).toBeGreaterThan(explicitMatch.overall_score!);
    expect(explicitMatch.gaps.weak_evidence_skills).toEqual(['TypeScript', 'PostgreSQL']);
  });

  it('2. never classifies inferred skills as demonstrated or matched_required', () => {
    const job = makeJobSpec({
      required_skills: ['Linux', 'Docker'],
    });

    const profile = makeProfile({
      skills: ['Docker'],
      demonstrated_skills: [{ skill: 'Docker', evidence_source: 'Project: ContainerLab' }],
      inferred_skills: [{ skill: 'Linux', rationale: 'Used Docker containers' }],
      projects: [{ name: 'ContainerLab', tech: ['Docker'], bullets: ['Containerized app.'] }],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    expect(res.matched_required).toEqual(['Docker']);
    expect(res.matched_required).not.toContain('Linux');
    expect(res.true_gaps).toContain('Linux');
    const linuxMatch = res.skill_matches.find((m) => m.skill === 'Linux');
    expect(linuxMatch?.match_strength).toBe('inferred');
  });

  it('3. ensures Java does not match JavaScript', () => {
    expect(containsSkillToken('Built frontend with JavaScript and React', 'Java')).toBe(false);

    const job = makeJobSpec({ required_skills: ['Java'] });
    const profile = makeProfile({
      skills: ['JavaScript'],
      projects: [{ name: 'WebApp', tech: ['JavaScript'], bullets: ['Built UI in JavaScript.'] }],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    expect(res.matched_required).toEqual([]);
    expect(res.true_gaps).toEqual(['Java']);
  });

  it('4. ensures Go does not match Google or MongoDB', () => {
    expect(containsSkillToken('Deployed on Google Cloud with MongoDB', 'Go')).toBe(false);

    const job = makeJobSpec({ required_skills: ['Go'] });
    const profile = makeProfile({
      skills: ['MongoDB', 'GCP'],
      projects: [
        {
          name: 'CloudStore',
          tech: ['MongoDB'],
          bullets: ['Hosted on Google Cloud Platform using MongoDB.'],
        },
      ],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    expect(res.matched_required).toEqual([]);
    expect(res.true_gaps).toEqual(['Go']);
  });

  it('5. ensures C does not match unrelated words like React or Docker', () => {
    expect(containsSkillToken('React, Docker, TypeScript, Architecture', 'C')).toBe(false);
    expect(containsSkillToken('Systems programming in C and Linux', 'C')).toBe(true);
  });

  it('6. normalizes existing skill aliases and synonyms correctly', () => {
    const job = makeJobSpec({
      required_skills: ['PostgreSQL', 'TypeScript', 'Next.js'],
    });

    const profile = makeProfile({
      skills: ['postgres', 'ts', 'nextjs'],
      projects: [
        {
          name: 'App',
          tech: ['postgres', 'ts', 'nextjs'],
          bullets: ['Built with postgres, ts, and nextjs.'],
        },
      ],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    expect(res.matched_required).toEqual(['PostgreSQL', 'TypeScript', 'Next.js']);
    expect(res.dimensions.skill_demonstration.score).toBe(100);
  });

  it('7. returns unknown for missing eligibility information (never assumes eligible)', () => {
    const job = makeJobSpec({
      required_skills: ['TypeScript'],
      min_grad_year: 2025,
      max_grad_year: 2026,
      zero_backlogs_required: true,
      location: 'Bengaluru',
    });

    const profile = makeProfile({
      skills: ['TypeScript'],
      location: null,
      education: [],
    });

    const res = evaluateCandidateJobMatch({
      profile,
      jobSpec: job,
      userBaseline: null,
    });

    expect(res.eligibility.overall).toBe('unknown');
    const gradCond = res.eligibility.conditions.find((c) => c.condition === 'grad_year');
    const backlogCond = res.eligibility.conditions.find((c) => c.condition === 'backlogs');
    const locCond = res.eligibility.conditions.find((c) => c.condition === 'location_employment');
    expect(gradCond?.status).toBe('unknown');
    expect(backlogCond?.status).toBe('unknown');
    expect(locCond?.status).toBe('unknown');
    expect(res.gaps.unverified_eligibility.length).toBeGreaterThanOrEqual(3);
  });

  it('8. returns unknown when CGPA and percentage scales mismatch', () => {
    const job = makeJobSpec({
      required_skills: ['Python'],
      min_cgpa: 7.5,
    });

    const profile = makeProfile({
      skills: ['Python'],
      education: [{ degree: 'B.Tech', institution: 'State Univ', score: '78%' }],
    });

    const res = evaluateCandidateJobMatch({
      profile,
      jobSpec: job,
      userBaseline: { aggregate_pct: 78 },
    });

    const cgpaCond = res.eligibility.conditions.find((c) => c.condition === 'cgpa');
    expect(cgpaCond?.status).toBe('unknown');
    expect(cgpaCond?.reason).toContain('scales differ');
  });

  it('9. detects experience deficits when JD requires more years than candidate has', () => {
    const job = makeJobSpec({
      required_skills: ['TypeScript'],
      experience_range: '3-5 years',
      responsibilities: ['Architect distributed TypeScript systems'],
    });

    const profile = makeProfile({
      skills: ['TypeScript'],
      experience: [
        {
          role: 'Intern',
          company: 'Acme',
          employment_type: 'internship',
          duration: '3 months',
          bullets: ['Built TypeScript endpoints'],
        },
      ],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    const expCond = res.eligibility.conditions.find((c) => c.condition === 'experience');
    expect(expCond?.status).toBe('ineligible');
    expect(res.eligibility.overall).toBe('ineligible');
    expect(res.gaps.experience_gaps.length).toBeGreaterThan(0);
  });

  it('10. produces null overall_score and insufficient_data for empty/insufficient JD', () => {
    const job = makeJobSpec({
      company_name: 'Unknown Company',
      role_title: 'Multiple Roles',
      required_skills: [],
      responsibilities: [],
      required_qualifications: [],
    });

    const profile = makeProfile({
      skills: ['TypeScript', 'React'],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    expect(res.overall_score).toBeNull();
    expect(res.score_band).toBe('insufficient_data');
  });

  it('11. does not award artificial full marks for missing dimensions', () => {
    const job = makeJobSpec({
      required_skills: ['TypeScript'],
      preferred_skills: [],
      responsibilities: [],
      required_qualifications: [],
      domain_keywords: [],
    });

    const profile = makeProfile({
      skills: ['TypeScript'],
      demonstrated_skills: [{ skill: 'TypeScript', evidence_source: 'Project: CLI' }],
      projects: [{ name: 'CLI', tech: ['TypeScript'], bullets: ['Built CLI in TypeScript.'] }],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    expect(res.dimensions.skill_demonstration.score).toBe(100);
    expect(res.dimensions.experience_relevance.score).toBeNull();
    expect(res.dimensions.qualification_fit.score).toBeNull();
    expect(res.dimensions.preferred_alignment.score).toBeNull();
  });

  it('12. preserves candidate and JD evidence references on skill matches', () => {
    const job = makeJobSpec({
      required_skills: ['PostgreSQL'],
      evidence_excerpts: [
        {
          requirement: 'PostgreSQL',
          category: 'must_have',
          excerpt: 'Strong experience designing PostgreSQL schemas',
        },
      ],
    });

    const profile = makeProfile({
      skills: ['PostgreSQL'],
      demonstrated_skills: [
        { skill: 'PostgreSQL', evidence_source: 'Experience: Intern at CloudScale' },
      ],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    expect(res.skill_matches[0]).toEqual({
      skill: 'PostgreSQL',
      requirement_type: 'required',
      match_strength: 'demonstrated',
      candidate_evidence: 'Experience: Intern at CloudScale',
      jd_evidence: 'Strong experience designing PostgreSQL schemas',
    });
  });

  it('13. generates preparation priorities derived from actual gaps', () => {
    const job = makeJobSpec({
      required_skills: ['Kubernetes', 'Docker'],
      experience_range: '2+ years',
    });

    const profile = makeProfile({
      skills: ['Docker'],
      explicit_skills: ['Docker'],
      experience: [],
    });

    const res = evaluateCandidateJobMatch({ profile, jobSpec: job });
    const titles = res.preparation_priorities.map((p) => p.title);
    expect(titles.some((t) => t.includes('Eligibility blocker'))).toBe(true);
    expect(titles.some((t) => t.includes('Kubernetes'))).toBe(true);
    expect(titles.some((t) => t.includes('Docker'))).toBe(true);
  });

  it('14. remains compatible with legacy gap_analysis_json containing only 3 arrays', () => {
    const legacyGap = {
      matched_required: ['TypeScript'],
      framing_gaps: ['Docker'],
      true_gaps: ['Kubernetes'],
    };

    expect(Array.isArray(legacyGap.matched_required)).toBe(true);
    expect(Array.isArray(legacyGap.framing_gaps)).toBe(true);
    expect(Array.isArray(legacyGap.true_gaps)).toBe(true);

    // Phase 3 MatchAnalysis always preserves these 3 top-level arrays
    const res = evaluateCandidateJobMatch({
      profile: makeProfile({ skills: ['TypeScript'] }),
      jobSpec: makeJobSpec({ required_skills: ['TypeScript', 'Kubernetes'] }),
    });
    expect(Array.isArray(res.matched_required)).toBe(true);
    expect(Array.isArray(res.framing_gaps)).toBe(true);
    expect(Array.isArray(res.true_gaps)).toBe(true);
  });
});

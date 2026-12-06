import { describe, it, expect } from 'vitest';
import {
  CandidateProfileSchema,
  JobSpecSchema,
  type CandidateProfile,
  type JobSpec,
} from '@/lib/schemas/ingest';
import {
  containsSkillToken,
  estimateCandidateYears,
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

  // Phase 6B.4 Regression Tests
  it('15. Experience: handles 0 vs 5+, 2 vs 3, exact match, exceeding max, missing candidate exp, and missing JD exp', () => {
    const jd5Plus = makeJobSpec({ required_skills: ['TypeScript'], experience_range: '5+ years' });
    const cand0 = makeProfile({
      skills: ['TypeScript'],
      demonstrated_skills: [{ skill: 'TypeScript', evidence_source: 'Project: CLI' }],
      projects: [{ name: 'CLI', tech: ['TypeScript'], bullets: ['Built TypeScript CLI.'] }],
    });
    const r0 = evaluateCandidateJobMatch({ profile: cand0, jobSpec: jd5Plus });
    expect(r0.dimensions.experience_relevance.score).toBe(0);
    expect(r0.eligibility.overall).toBe('ineligible');
    expect(r0.score_band).not.toBe('strong');

    const cand2 = makeProfile({
      skills: ['TypeScript'],
      demonstrated_skills: [{ skill: 'TypeScript', evidence_source: 'Experience: SWE at Co' }],
      experience: [
        { role: 'SWE', company: 'Co', start_date: '2022-01', end_date: '2024-01', bullets: ['Built TypeScript APIs.'] },
      ],
    });
    const r2vs3 = evaluateCandidateJobMatch({
      profile: cand2,
      jobSpec: makeJobSpec({
        required_skills: ['TypeScript'],
        responsibilities: ['Build TypeScript APIs'],
        experience_range: '3+ years',
      }),
    });
    expect(r2vs3.eligibility.overall).toBe('ineligible');
    expect(r2vs3.dimensions.experience_relevance.score!).toBeLessThan(75);
    expect(r2vs3.score_band).not.toBe('strong');

    const rExact = evaluateCandidateJobMatch({
      profile: cand2,
      jobSpec: makeJobSpec({ required_skills: ['TypeScript'], experience_range: '2-4 years' }),
    });
    expect(rExact.dimensions.experience_relevance.score).toBe(100);
    expect(rExact.eligibility.overall).toBe('eligible');

    const cand6 = makeProfile({
      skills: ['TypeScript'],
      experience: [
        { role: 'SWE', company: 'Co', start_date: '2019-01', end_date: '2025-01', bullets: ['Built TypeScript.'] },
      ],
    });
    const rMax = evaluateCandidateJobMatch({
      profile: cand6,
      jobSpec: makeJobSpec({ required_skills: ['TypeScript'], experience_range: '1-3 years' }),
    });
    expect(rMax.eligibility.overall).toBe('ineligible');
    expect(rMax.eligibility.conditions.find((c) => c.condition === 'experience')?.reason).toContain('exceeds maximum');

    const candUnclear = makeProfile({
      skills: ['TypeScript'],
      experience: [{ role: 'SWE', company: 'Co', bullets: ['Built TypeScript.'] }],
    });
    const rMissingCandExp = evaluateCandidateJobMatch({
      profile: candUnclear,
      jobSpec: makeJobSpec({ required_skills: ['TypeScript'], experience_range: '2+ years' }),
    });
    expect(rMissingCandExp.eligibility.conditions.find((c) => c.condition === 'experience')?.status).toBe('unknown');

    const rMissingJdExp = evaluateCandidateJobMatch({
      profile: cand2,
      jobSpec: makeJobSpec({ required_skills: ['TypeScript'], experience_range: null }),
    });
    expect(rMissingJdExp.dimensions.experience_relevance.score).toBeNull();
  });

  it('16. Qualifications: distinguishes degree level from subject overlap and supports genuine equivalencies', () => {
    const bsMl = makeProfile({
      skills: ['Python'],
      education: [{ degree: 'B.S. in Machine Learning', institution: 'State Univ' }],
    });
    const phdJd = makeJobSpec({
      required_skills: ['Python'],
      required_qualifications: ['PhD in Machine Learning'],
    });
    const rBsVsPhd = evaluateCandidateJobMatch({ profile: bsMl, jobSpec: phdJd });
    expect(rBsVsPhd.dimensions.qualification_fit.score).toBe(0);
    expect(rBsVsPhd.gaps.missing_qualifications).toContain('PhD in Machine Learning');

    const phdMl = makeProfile({
      skills: ['Python'],
      education: [{ degree: 'Ph.D. in Machine Learning', institution: 'State Univ' }],
    });
    const rPhd = evaluateCandidateJobMatch({ profile: phdMl, jobSpec: phdJd });
    expect(rPhd.dimensions.qualification_fit.score).toBe(100);

    // Genuine equivalency: B.E. Computer Science satisfies Bachelor's in Computer Science
    const beCs = makeProfile({
      skills: ['TypeScript'],
      education: [{ degree: 'B.E. in Computer Science', institution: 'VTU' }],
    });
    const rEquiv = evaluateCandidateJobMatch({
      profile: beCs,
      jobSpec: makeJobSpec({
        required_skills: ['TypeScript'],
        required_qualifications: ["Bachelor's degree in Computer Science"],
      }),
    });
    expect(rEquiv.dimensions.qualification_fit.score).toBe(100);

    // Missing qualification info cannot satisfy degree requirement
    const noEdu = makeProfile({ skills: ['Python'], education: [] });
    const rNoEdu = evaluateCandidateJobMatch({ profile: noEdu, jobSpec: phdJd });
    expect(rNoEdu.dimensions.qualification_fit.score).toBe(0);
  });

  it('17. GPA: handles explicit 4.0 and 10.0 scales while keeping ambiguous or mismatched scales unknown', () => {
    const gpa4Jd = makeJobSpec({
      required_skills: ['TypeScript'],
      min_cgpa: 3.0,
      eligibility_restrictions: ['Minimum 3.0/4.0 GPA required'],
    });
    const cand4 = makeProfile({
      skills: ['TypeScript'],
      education: [{ degree: 'B.S.', institution: 'Univ', score: '4.0/4.0 GPA' }],
    });
    expect(
      evaluateCandidateJobMatch({ profile: cand4, jobSpec: gpa4Jd }).eligibility.conditions.find(
        (c) => c.condition === 'cgpa'
      )?.status
    ).toBe('eligible');

    const cgpa10Jd = makeJobSpec({ required_skills: ['TypeScript'], min_cgpa: 7.0 });
    const cand8 = makeProfile({
      skills: ['TypeScript'],
      education: [{ degree: 'B.Tech', institution: 'Univ', score: '8.0/10 CGPA' }],
    });
    expect(
      evaluateCandidateJobMatch({ profile: cand8, jobSpec: cgpa10Jd }).eligibility.conditions.find(
        (c) => c.condition === 'cgpa'
      )?.status
    ).toBe('eligible');

    // Ambiguous 4.0 without scale vs 3.0/10 -> unknown (never silently passes)
    const cgpa10LowJd = makeJobSpec({
      required_skills: ['TypeScript'],
      min_cgpa: 3.0,
      eligibility_restrictions: ['Minimum 3.0/10 CGPA'],
    });
    const candAmbiguous = makeProfile({
      skills: ['TypeScript'],
      education: [{ degree: 'B.S.', institution: 'Univ', score: '4.0' }],
    });
    expect(
      evaluateCandidateJobMatch({ profile: candAmbiguous, jobSpec: cgpa10LowJd }).eligibility.conditions.find(
        (c) => c.condition === 'cgpa'
      )?.status
    ).toBe('unknown');

    // Incompatible explicit scales (4.0/4.0 vs 3.0/10) -> unknown
    expect(
      evaluateCandidateJobMatch({ profile: cand4, jobSpec: cgpa10LowJd }).eligibility.conditions.find(
        (c) => c.condition === 'cgpa'
      )?.status
    ).toBe('unknown');
  });

  it('18. Eligibility: distinguishes no explicit conditions, all satisfied, failed, unknown, and failed+unknown precedence', () => {
    const cand = makeProfile({
      skills: ['TypeScript'],
      education: [{ degree: 'B.Tech', institution: 'Univ', graduation_year: '2025', score: '8.5/10 CGPA' }],
      experience: [{ role: 'SWE', company: 'Co', start_date: '2022-01', end_date: '2025-01', bullets: ['TS'] }],
    });

    // No explicit conditions -> eligible (not unexplained unknown)
    const noCondRes = evaluateCandidateJobMatch({
      profile: cand,
      jobSpec: makeJobSpec({ required_skills: ['TypeScript'] }),
    });
    expect(noCondRes.eligibility.overall).toBe('eligible');
    expect(noCondRes.eligibility.conditions).toEqual([]);

    // All explicit conditions satisfied -> eligible
    const allOkRes = evaluateCandidateJobMatch({
      profile: cand,
      jobSpec: makeJobSpec({
        required_skills: ['TypeScript'],
        min_grad_year: 2024,
        max_grad_year: 2026,
        min_cgpa: 7.5,
        zero_backlogs_required: true,
        experience_range: '2-4 years',
      }),
      userBaseline: { grad_year: 2025, aggregate_pct: 8.5, active_backlogs: 0 },
    });
    expect(allOkRes.eligibility.overall).toBe('eligible');

    // One condition unknown, none failed -> unknown
    const oneUnknownRes = evaluateCandidateJobMatch({
      profile: cand,
      jobSpec: makeJobSpec({
        required_skills: ['TypeScript'],
        min_grad_year: 2024,
        zero_backlogs_required: true,
      }),
      userBaseline: { grad_year: 2025, active_backlogs: null },
    });
    expect(oneUnknownRes.eligibility.overall).toBe('unknown');

    // One condition failed while another is unknown -> ineligible takes precedence
    const failPlusUnknownRes = evaluateCandidateJobMatch({
      profile: cand,
      jobSpec: makeJobSpec({
        required_skills: ['TypeScript'],
        min_grad_year: 2026,
        zero_backlogs_required: true,
      }),
      userBaseline: { grad_year: 2025, active_backlogs: null },
    });
    expect(failPlusUnknownRes.eligibility.overall).toBe('ineligible');
  });

  it('19. Required vs descriptive technologies: never promotes tools_and_technologies to required_skills', () => {
    const profile = makeProfile({ skills: ['TypeScript', 'Docker'] });

    const toolsOnlyRes = evaluateCandidateJobMatch({
      profile,
      jobSpec: makeJobSpec({
        required_skills: [],
        tools_and_technologies: ['Excel', 'Slack'],
      }),
    });
    expect(toolsOnlyRes.skill_matches).toEqual([]);
    expect(toolsOnlyRes.overall_score).toBeNull();
    expect(toolsOnlyRes.score_band).toBe('insufficient_data');

    const preferredOnlyRes = evaluateCandidateJobMatch({
      profile,
      jobSpec: makeJobSpec({
        required_skills: [],
        preferred_skills: ['Docker'],
        responsibilities: ['Containerize services'],
      }),
    });
    expect(preferredOnlyRes.skill_matches.map((s) => s.requirement_type)).toEqual(['preferred']);
    expect(preferredOnlyRes.dimensions.skill_demonstration.score).toBeNull();
  });

  it('20. Experience interval integrity: merges overlapping, contained, consecutive, and duplicate employment dates without double-counting', () => {
    // 1. Two consecutive periods: 2 yrs + 1 yr = 3 yrs
    expect(
      estimateCandidateYears(
        makeProfile({
          experience: [
            { role: 'SWE', company: 'A', start_date: '2022-01', end_date: '2024-01' },
            { role: 'SWE', company: 'B', start_date: '2024-01', end_date: '2025-01' },
          ],
        })
      ).years
    ).toBe(3);

    // 2. Two overlapping periods: Jan 2022-Jan 2024 & Jan 2023-Jan 2025 = 3 yrs (not 4!)
    const overlappingProfile = makeProfile({
      skills: ['TypeScript'],
      experience: [
        { role: 'SWE', company: 'Job A', start_date: '2022-01', end_date: '2024-01', bullets: ['Built TypeScript.'] },
        { role: 'SWE', company: 'Job B', start_date: '2023-01', end_date: '2025-01', bullets: ['Built TypeScript.'] },
      ],
    });
    expect(estimateCandidateYears(overlappingProfile).years).toBe(3);
    const overlapMatch = evaluateCandidateJobMatch({
      profile: overlappingProfile,
      jobSpec: makeJobSpec({ required_skills: ['TypeScript'], experience_range: '4+ years' }),
    });
    expect(overlapMatch.eligibility.overall).toBe('ineligible');

    // 3. One period fully contained inside another: 2021-01..2025-01 + 2022-01..2023-01 = 4 yrs
    expect(
      estimateCandidateYears(
        makeProfile({
          experience: [
            { role: 'SWE', company: 'A', start_date: '2021-01', end_date: '2025-01' },
            { role: 'Advisor', company: 'B', start_date: '2022-01', end_date: '2023-01' },
          ],
        })
      ).years
    ).toBe(4);

    // 4. Multiple overlapping intervals: 2021-01..2023-01, 2022-01..2024-01, 2023-06..2024-07 = 3.5 yrs
    expect(
      estimateCandidateYears(
        makeProfile({
          experience: [
            { role: 'A', company: 'A', start_date: '2021-01', end_date: '2023-01' },
            { role: 'B', company: 'B', start_date: '2022-01', end_date: '2024-01' },
            { role: 'C', company: 'C', start_date: '2023-06', end_date: '2024-07' },
          ],
        })
      ).years
    ).toBe(3.5);

    // 5. Non-overlapping periods: 1 yr + 2 yrs = 3 yrs
    expect(
      estimateCandidateYears(
        makeProfile({
          experience: [
            { role: 'A', company: 'A', start_date: '2020-01', end_date: '2021-01' },
            { role: 'B', company: 'B', start_date: '2022-01', end_date: '2024-01' },
          ],
        })
      ).years
    ).toBe(3);

    // 6. Current employment with open-ended end date ('Present' and null)
    const openEnded = estimateCandidateYears(
      makeProfile({
        experience: [
          { role: 'A', company: 'A', start_date: '2024-01', end_date: 'Present' },
          { role: 'B', company: 'B', start_date: '2024-06', end_date: null },
        ],
      })
    );
    expect(openEnded.years).not.toBeNull();
    expect(openEnded.years!).toBeGreaterThanOrEqual(2);

    // 7. Invalid or missing dates
    const invalidDates = estimateCandidateYears(
      makeProfile({
        experience: [
          { role: 'A', company: 'A', start_date: 'invalid-date', end_date: '2024-01' },
          { role: 'B', company: 'B', start_date: null, end_date: null },
        ],
      })
    );
    expect(invalidDates.years).toBeNull();
    expect(invalidDates.hasUnclearDates).toBe(true);

    // 8. Duplicate employment entries (both dated and duration-only)
    expect(
      estimateCandidateYears(
        makeProfile({
          experience: [
            { role: 'SWE', company: 'DupCo', start_date: '2022-01', end_date: '2024-01' },
            { role: 'SWE', company: 'DupCo', start_date: '2022-01', end_date: '2024-01' },
          ],
        })
      ).years
    ).toBe(2);
    expect(
      estimateCandidateYears(
        makeProfile({
          experience: [
            { role: 'Intern', company: 'DupCo', duration: '6 months', employment_type: 'internship' },
            { role: 'Intern', company: 'DupCo', duration: '6 months', employment_type: 'internship' },
          ],
        })
      ).years
    ).toBe(0.25);
  });
});

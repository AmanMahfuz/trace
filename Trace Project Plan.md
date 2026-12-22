# Trace: Project Plan

December 2026 · Draft 1

## Goal

A job seeker adds a resume and a job description (JD), fixes the gaps honestly, downloads a better resume and then practises a realistic interview for that job.

## User flow

```text
Login → Onboarding (first time only, when user has 0 saved resumes)

Has a resume:  upload → engine extracts → check and save
No resume:     enter details → AI writes it (improves wording only, never adds skills/experience) → check and save

Both → My Resume page (/resumes/[id])
         ├─ Download PDF (no JD needed, uses TraceA4PdfDocument)
         └─ Match with a job → /jobs/new → compare → accept changes → download

Returning users (≥ 1 saved resume) → /dashboard
```

**First time:** sign in → upload resume → paste JD → see the comparison → approve changes (all, or one by one) → preview and download → set up interview → interview → report.

**Second time onward:** Home → New job → paste JD → resume choice (last used is preselected; pick a saved one or upload new) → same steps.

## Pages

| Page | What the user does | Must handle |
| --- | --- | --- |
| Sign in | Signs in with Google | Failed sign-in |
| Home | Sees past jobs, starts a new one | Empty state for first-timers |
| New job | Picks or uploads a resume, pastes the JD | Unreadable PDF, very short JD |
| Review | Sees matched, missing and weak points; accepts or rejects each change | Nothing to improve, analysis failure |
| Resume | Previews and downloads the PDF | Preview and download must be identical |
| Interview setup | Chooses round, length and difficulty | Mic check (voice version) |
| Interview room | Answers the interviewer | Refresh or lost connection resumes where it stopped |
| Report | Reads the verdict and feedback, retries weak areas | Interview ended early |

## Resume rules

- Nothing is invented. A missing keyword becomes a question: “Have you used Docker? Where?” It is added only if the user gives a real example.
- Each change shows the old text, the new text and why it helps this JD.
- “Approve all” applies only to rewording and reordering. Anything that adds a new claim needs its own yes.
- Every job gets its own resume version. The original is never overwritten.

## Interview simulator

The difference from question, answer, score is that the interviewer has a plan, listens, and decides what to do next.

### The session

| Stage | About (30 min) | What happens |
| --- | --- | --- |
| Opening | 3 min | Greeting, the agenda, “tell me about yourself” |
| Resume deep dive | 7 min | Picks one project and digs into what the candidate personally did |
| Technical | 10 min | Fundamentals from the JD, getting harder or easier with the answers |
| Scenario | 5 min | A real problem from the role: a bug, a design choice, a deadline clash |
| Behavioural | 3 min | One past situation, with follow-ups |
| Your questions | 2 min | The candidate asks, the interviewer answers, then closes |

### What the interviewer can do after each answer

- **Dig deeper:** “Why that database? What would break at 100 times the users?”
- **Challenge a vague claim:** “You said you improved performance. By how much, and how did you measure it?”
- **Hint** when the candidate is stuck, and note that a hint was needed.
- **Redirect** a long or off-topic answer, politely interrupting.
- **Return** to something said earlier that doesn’t match.
- **Move on** once it has enough evidence, without saying whether the answer was right.

### How it works

1. **Planner** (before the session): reads the resume, JD and gaps, then writes a hidden list of skills to test and claims to verify.
2. **Interviewer** (live): holds the stage, the clock and the transcript, and picks one of the moves above. It never shows scores.
3. **Evaluator** (after): a separate step that judges the transcript against a fixed rubric and quotes the candidate as evidence.

The interviewer has a style the user picks: friendly HR, strict senior engineer or fast-moving startup founder. A company’s real process is only copied if the JD or user describes it.

### The report

- A verdict: likely to pass, borderline or not yet, labelled as practice feedback and not a real hiring prediction.
- Ratings for technical depth, clarity, ownership and problem solving, each with a quote.
- The three weakest answers, with what a stronger answer would cover using only the candidate’s real experience.
- Weak areas are saved, and the next interview tests them again.

### Text first, then voice

Build text mode with a visible timer first and get the interviewer’s decisions right. Then add voice on the same interviewer: speaking, pauses and interruptions. Your repo has a Gemini Live hook to start from; test it before relying on it.

## Data to store

| Record | Holds |
| --- | --- |
| resumes | Original file and parsed content |
| jobs | JD text and extracted requirements |
| applications | One resume plus one job |
| suggestions | Each proposed change and its accept or reject status |
| resume\_versions | The final approved resume |
| interviews | Settings, hidden plan, current stage |
| turns | Each question, answer and chosen move |
| reports | Ratings, quotes, weak areas |

## Build order

The interview is the biggest part, so finish the resume path first.

| Step | Build | Done when |
| --- | --- | --- |
| 1 | All pages with fake data | You can click through the whole flow |
| 2 | Upload, parsing and JD input | Your real resume reads correctly |
| 3 | Comparison and approval | Every accept or reject is saved |
| 4 | PDF preview and download | Both match on three different resumes |
| 5 | Give steps 2–4 to 3 freshers | They download without your help |
| 6 | Planner and text interviewer | Follow-ups clearly depend on the answers |
| 7 | Evaluator and report | Each rating has a real quote behind it |
| 8 | Voice | A full session runs without breaking |

Before each step, check which of your existing engines already does the job and connect that one.

## Later, not now

Payments, coding editor, video avatar, job search, cover letters and analytics.

# match-core

Pure TypeScript core for JD matching: no UI, no database, no AI calls, no dependencies.
34 tests (`npm test`), typecheck clean (`npm run typecheck`), demo (`npx tsx scripts/demo.ts`).

## What it does

| Function | Purpose |
|---|---|
| `indexResume(resume)` | Gives every experience, project and bullet a stable ID made from its content |
| `dedupeRequirements(reqs)` | Merges duplicates ("LLM", "LLMs", a phrase that lists "LLM" as an alias) |
| `matchRequirement` / `matchAll` | One grade per requirement: proven, mentioned, listed, missing, with proof hits sorted strongest first |
| `scoreEvidence` / `scoreResume` | Weighted score (must 2, nice 1; credit 1, 0.7, 0.4, 0) |
| `applySuggestions(snapshot, suggestions)` | Applies accepted suggestions; skips stale ones; idempotent; never mutates inputs; returns word-level changes |
| `summarizeChange(before, after, reqs)` | Score before and after, newly proven requirements |
| `checkSuggestionFacts(...)` | Rejects invented numbers, tools not proven for the item, stronger ownership, markdown, no-ops, too many keywords, big length changes |

Matching uses whole-term rules, so Java does not match JavaScript, SQL does not match PostgreSQL, `js` does not match Node.js, React and React Native are separate, and C does not match C++.

## Rules the rest of the app must follow

1. Index the **locked snapshot once**. Generate suggestions from that indexing (their `bulletId` and `itemId` come from `indexResume(snapshot)`). Always call `applySuggestions(snapshot, suggestions)` with the snapshot, never with an already tailored resume.
2. `tailored = applySuggestions(snapshot, suggestions).resume` is the only tailored resume. Preview, PDF, ATS text, interview setup and the saved copy all read it. Score = `scoreResume(tailored, requirements)`.
3. Hover preview = apply with the hovered suggestion's status set to `accepted` on a copy. Nothing is saved.
4. Run `checkSuggestionFacts` on every model rewrite. Pass `allowedTerms` (terms the resume already proves elsewhere) and `extraFacts` (the user's confirmed gap answers). Rejected rewrites are never shown. If the guard fails softly (for example too many keywords), keep the suggestion pending and exclude it from Apply all.
5. Store plain text only. No `**` in resume text.

## What the JD extractor must return

Requirements as short atomic terms, each with `level` (`must` or `nice`). For compound phrases ("LLM application development"), add aliases (`["LLM"]`). A phrase matched only through an alias can never grade above `mentioned`.

## Not included

- The AI call that writes suggestions (use your `callAI` and validate output with `checkSuggestionFacts`).
- UI, animations, database writes, PDF.
- The skill dictionary in `src/aliases.ts` is a starter list (about 55 groups). Add the skills your users have.

## Resume shape

Anything that structurally matches `ResumeLike` (`summary`, flat `skills: string[]`, `experience[]` and `projects[]` with `bullets: string[]`). Other fields (basics, education, links) are carried through unchanged. If your skills are stored in categories, flatten them for matching and keep the categories separate.

## Truth and credibility checks (src/truth.ts)

- `checkResumeTruth(resume, { now })` returns flags with severity (critical, warning, info), the exact quote, a plain message and a question for the user: end date before start, future roles, overlapping roles, superlatives ("expert", "flawless"), ownership words that do not fit an intern, trainee or fellow title, numbers an interviewer will ask about, padded skills lists, and skills that appear only in the skills list.
- `checkTailoringTruth(snapshot, tailored, confirmed)` flags every keyword ADDED to an item that does not already show it. This is the rule that keeps tailoring honest: a keyword may only be surfaced in an item whose own name, tech list or bullets already show it, or that the user confirmed for that item.
- `termsProvenInItem(resume, itemId)` gives the allowed terms for one item. Pass these (plus the user's confirmations) as `allowedTerms` to `checkSuggestionFacts`. Never pass terms proven only elsewhere or only in the skills list.
- Nothing here edits the resume. The user decides on every flag.

## Easy gap answers (src/gaps.ts)

- `groupGaps(gaps)`: 7 gaps become a few questions by family ("Docker, Kubernetes, AWS" is one question), heaviest first.
- `suggestPlacements(resume, skill)`: ranks the user's OWN jobs and projects by how plausible it is that the skill was used there, with a reason. It only orders a dropdown. The user still confirms.
- `gapBulletOptions({ skill, itemName, itemKind, use, detail })`: plain, truthful starting bullets from one tap (built, deployed, tested, integrated, configured). No numbers, no outcomes. An AI may polish them, then `checkSuggestionFacts` (allowedTerms = [skill]) must pass.
- `validateBrainDump(userText, claims, gaps)`: the user writes ONE paragraph; an AI maps it to claims; code accepts a claim only if the skill is a real gap, the quote is word for word in the paragraph, and the quote mentions the skill.
- New suggestion types: `append_bullet` (always added at the end) and `add_skill`. Apply order: rewrites, then reorders, then additions.
- After applying a gap bullet, `checkTailoringTruth(snapshot, tailored, { [itemId]: [skill] })` passes only because the user confirmed the skill for that item.

## Update: generic labels and numbers in words

- `matchRequirement` now treats generic labels ("Databases", "Cloud platforms", "Version control", "Testing", "Frontend frameworks") as satisfied by any member tool; the hit carries `via` (for example `via: "PostgreSQL"`). Labels whose members the resume does not show stay missing.
- `checkResumeTruth` now flags amounts written as words ("by about a third", "halved", "doubled") and scans the summary for them, not only bullets.

## Tailoring engine (src/plan.ts, src/concepts.ts)

Built and tested on a real resume and the "Junior Cybersecurity Analyst" job (`scripts/user-case.ts`, `test/user-case.test.ts`).

- **Reads every line.** `makeChecker(requirement)` understands any-of requirements ("Python or Bash scripting", "Wireshark, Nmap, or Burp Suite"), generic labels ("Databases"), aliases, and related wording for ideas such as authentication ("audited Supabase RLS permissions"). Related wording is always weak: it grades "mentioned" at most, never "proven".
- **`planTailoring(resume, requirements)`** returns only necessary, honest suggestions:
  - surface a keyword in a bullet only when the same project already lists it ("..., using Python.")
  - reorder bullets only when a clearly better line exists (a weak hit never pushes a strong opening line down)
  - reorder projects (never jobs) and put the skills the job asks for first
  - never touches the headline or job titles, never adds a tool no item shows
  - also returns `emphasis` (the exact words worth bolding per bullet), `summaryFacts` (proven lines an AI may use for a summary) and `trimCandidates`.
- **`triageSuggestions`** labels each suggestion safe, review or reject (fact guard plus truth check on the result). "Apply all safe" must apply only the safe ones.
- **`describeFit`** says plainly when a job is a weak fit, and what to do about it.
- **`checkTitleTruth`** flags a headline that copies the target role, adds a role you have not held, or lists tools.
- **`groupGaps`** now groups security style gaps: 11 gaps become 3 questions.

## DevOps case (scripts/devops-case.ts)

A second real case: the same resume against "Junior DevOps Engineer". Result: 16% (weak fit, 18% of must-haves), 3 safe suggestions, 14 gaps in 6 groups (CI/CD and automation, Cloud and containers, Linux and command line, Monitoring and web servers, Networking, Deployment and configuration). The dictionary now knows Linux, Bash, Terraform, Jenkins, GitHub Actions, Nginx, Prometheus, Grafana, ELK, CloudWatch, so the fact guard also blocks adding those tools where no item shows them. New concepts: deployment (related wording such as "deployed", Vercel, Netlify) and automated testing workflows.

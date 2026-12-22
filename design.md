# Trace — Design System & UI Specification (`DESIGN.md`)
**Version:** 1.0 • **Date:** December 2026  
**Aesthetic Direction:** High-craft light editorial SaaS inspired by **Linear**, **Raycast**, and **Reactive Resume**.  
**Core Mandate:** Paper-first clarity, razor-sharp typography, zero toy clutter, zero mascots, zero decorative gradients, and strict visual enforcement of Trace's anti-hallucination engine.

---

## 1. Visual Tokens & Color Palette

### Surfaces & Backgrounds
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `bg-canvas` | `#F8FAFC` | Primary application background & workspace canvas |
| `bg-surface` | `#FFFFFF` | Cards, navigation rails, modals, editor panes, A4 sheet |
| `bg-desk` | `#F1F5F9` | Recessed desk surface behind the live A4 PDF preview canvas |
| `bg-subtle` | `#F8FAFC` | Table row hover, code/quote insets, secondary input fills |

### Ink & Typography Hierarchy
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `ink-primary` | `#0F172A` | Primary headings, active obsidian buttons, resume body text |
| `ink-secondary` | `#475569` | Body copy, descriptions, table metadata, secondary labels |
| `ink-muted` | `#64748B` | Captions, mono eyebrows, timestamps, placeholder hints |
| `ink-inverse` | `#FFFFFF` | Text on `#0F172A` obsidian or `#4F46E5` indigo solid buttons |

### Borders & Hairlines
| Token | Hex | Usage |
| :--- | :--- | :--- |
| `border-hairline` | `#E2E8F0` | Primary `1px` structural borders across cards, rails, and panes |
| `border-input` | `#CBD5E1` | Form inputs, secondary outline buttons, segmented controls |
| `border-focus` | `#4F46E5` | Active card selection (`1.5px`), active tab indicators, focus rings |

### Semantic & Brand Accents (Strictly Restrained)
| Token | Hex | Soft Tint Fill | Usage |
| :--- | :--- | :--- | :--- |
| `accent-indigo` | `#4F46E5` | `#EEF2FF` | Primary brand actions, active nav pills, ATS match uplift, inline AI refiner |
| `semantic-emerald` | `#10B981` | `#ECFDF5` | Verified claims, accepted diffs, `✓ Eligible` badges, `3.5+` rubric scores |
| `semantic-amber` | `#F59E0B` | `#FFFBEB` | True skill gaps (`Docker`, `Redis`), missing-keyword verification prompts, `Borderline` verdicts |
| `semantic-rose` | `#DC2626` | `#FFF5F5` | Original strikethrough text in diffs, weak interview answers, `End Session` destructive action |

---

## 2. Typography & Scale

* **Primary UI Font:** `Inter` (fallbacks: `-apple-system, BlinkMacSystemFont, sans-serif`)
* **Monospace / Telemetry Font:** `JetBrains Mono` with `font-variant-numeric: tabular-nums` for ATS scores, timers, stage steppers, and diff metadata.
* **Resume A4 Document Font:** `Inter` (`10pt–10.5pt`) or `Source Serif 4` for single-column, ATS-parseable vector PDF output.

| Role | Size / Line-Height | Weight | Tracking |
| :--- | :--- | :--- | :--- |
| **Hero Display** | `48px` / `1.10` | `700` Bold | `-0.03em` |
| **Page Title (`H1`)** | `24px–26px` / `1.20` | `700` Bold | `-0.02em` |
| **Section Heading (`H2`)** | `16px–18px` / `1.30` | `600` Semi-Bold | `-0.01em` |
| **Card Title (`H3`)** | `14px–15px` / `1.35` | `600` Semi-Bold | `0` |
| **Body Copy** | `13px–14px` / `1.55` | `400` Regular | `0` |
| **Table & UI Control** | `12px–13px` / `1.40` | `500` Medium | `0` |
| **Mono Eyebrow / Tag** | `10px–11px` / `1.20` | `600` Semi-Bold | `+0.06em` (Uppercase) |

---

## 3. Spatial Architecture & Layout Rules

1. **Zero Dead Space & Deliberate Rhythm:** Maintain tight vertical cadence (`16px` inside cards, `18px–24px` between workspace blocks, `32px–48px` max hero spacing). Never allow empty vertical gaps (`> 80px`) above the fold.
2. **Locked `100vh` Studio Viewports:** High-focus workspaces (`/resumes/[id]`, `/prep/[id]`, `/arena/[id]`) lock to `100vh` with independent internal pane scrolling so the top toolbar and A4 paper preview remain anchored.
3. **Persistent App Shell (`/dashboard`, `/resumes`, `/jobs`, `/arena`):**
   * **Desktop (`1440px`):** `220px` fixed left navigation rail (`#FFFFFF`, `1px solid #E2E8F0` right border) with lowercase `trace.` brand mark, 4 primary nav links, and a bottom pinned card showing `Active Master Resume` + `Interview Credits`.
   * **Focused War-Room Views (`/prep/[id]`, `/arena/[id]`):** Collapse the left sidebar into a clean `56px` top header bar with `← Command Center` return navigation to maximize split-screen workspace width.
   * **Mobile (`390px`):** `52px` top bar, collapsible drawer menu, `44px–48px` minimum touch targets, horizontal scrollable filter pills, and sticky bottom primary action bars.
4. **Paper-First A4 Canvas:** Every resume view renders a proportional white A4 sheet (`aspect-ratio: 210 / 297`, `36px–40px` margins, `0 4px 20px rgba(15, 23, 42, 0.06)` ambient shadow) centered on `#F1F5F9` desk surface, with a live `A4 Visual` | `ATS Raw Parser Stream` toggle.

---

## 4. Anti-Hallucination & Trust UI Patterns

1. **Missing-Keyword Verification Gate:** Never auto-insert missing JD keywords (`Docker`, `Redis`, etc.) into bullets. Render them inside `#FFFBEB` amber cards asking *"Have you used [Keyword] in any project or coursework?"* with an inline evidence input (`Verify & Add Bullet`).
2. **Git-Style Line-by-Line Diffs:** Every proposed rewrite displays:
   * `Original` block (`#FFF5F5` fill, strikethrough muted text)
   * `Proposed` block (`#ECFDF5` fill, bolded matched JD keywords)
   * `Why:` single-line rationale tying the change to the JD
   * Explicit `Accept` / `Reject` buttons (`Approve Safe Rewordings` applies strictly to rewording/reordering, never unverified claims).
3. **Immutable Master Resume:** Job tailoring always operates on an isolated branch (`ISOLATED BRANCH • MASTER UNTOUCHED`).
4. **Zero Live Scores in Arena:** `/arena/[id]` hides numerical scores during active questioning so candidates focus on technical reasoning; `/report/[id]` grades 4 separate 0–4 dimensions (`Technical Depth`, `Problem Solving`, `Ownership`, `Communication Clarity`) with **verbatim transcript quotes** as evidence.

---

## 5. Complete 9-Page Route & Layout Matrix

| Step | Page | Route | Desktop Layout (`1440×1024`) | Mobile Layout (`390×844`) |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Public Landing & Live Proof** | `/` | Centered editorial hero + full-width 2-pane interactive product stage (`Truthful Diff` / `Missing Skill Gate` / `Arena Probe` + live A4 preview) + 3-col footer strip | Stacked hero, single-card interactive diff preview, sticky bottom `Continue with Google` CTA |
| **2** | **Sign In** | `/login` | 50/50 split: Left OAuth + Magic Link + carried-over JD pill; Right `#F8FAFC` RLS & zero-training architecture card | Single auth card + carried-over JD pill + 3-line trust card below |
| **3** | **Eligibility & Setup** | `/onboarding` | Centered `840px` single-page setup: 4-col Academic Eligibility Gates + 2-col Master Resume fork (`Upload PDF/DOCX` vs `5-Step Guided Builder`) | 2×2 eligibility grid + stacked resume source cards + sticky bottom CTA |
| **4** | **Command Center** | `/dashboard` | Left `220px` rail + 4-card KPI strip + full-width Quick-Tailor JD intake bar + 8/4 split (`Application Pipeline` table + `Weak-Area Radar`) | 2×2 KPI strip + Quick-Tailor card + stacked job cards + compact Radar |
| **5** | **Master Resume Studio** | `/resumes/[id]` | Locked `100vh` 3-pane studio: `230px` Section Rail + `450px` Structured Editor (with inline `✦ Refine` popover & 5-Step Guided Builder) + Live A4 Canvas | `Edit` / `Preview A4` toggle + horizontal section pills + stacked cards + sticky PDF download bar |
| **6** | **Job Tailoring & Diffs** | `/prep/[id]` | Locked `100vh` 2-pane split (`48%` 3-tier skill matrix, missing-keyword prompts, git-style diffs + `52%` live tailored A4 preview) | `Diffs` / `A4 PDF` toggle + compact skill strip + stacked diff cards + sticky bottom action bar |
| **7** | **Interview Setup** | `/arena/[id]/setup` | Centered `740px` calibration card: 3 Interviewer Persona cards (`Strict Senior Engineer`, `Startup Founder`, `Friendly HR`), Text/Voice + duration toggles, 3-item Claim-Defense Syllabus | Stacked persona cards + segmented format/length pills + focus syllabus + sticky bottom start button |
| **8** | **Live Interview Room** | `/arena/[id]` | Locked `100vh` distraction-free stage: Top 6-stage stepper + countdown clock (`no scores`), centered `780px` transcript stream, sticky composer dock | Compact `Stage X/6` + timer header + scrollable transcript + sticky bottom composer |
| **9** | **Report & Autopsy** | `/report/[id]` & `/why-not/[id]` | **Report:** Verdict banner + 4-col 0–4 quote-backed rubric grid + side-by-side weakest answers vs. real-resume rewrites. **Autopsy:** 42/58 split (`Context Input` vs. `Confirmed vs. Inferred` diagnosis) | **Report:** Verdict card + 2×2 rubric strip + stacked weak answer/rewrite cards. **Autopsy:** Stacked context input + Confirmed/Inferred cards + sticky pin-to-dashboard CTA |

---

## 6. Component & Quality Checklist for Implementation

* [ ] All borders use `1px solid #E2E8F0` (or `1.5px solid #4F46E5` for active selection); zero drop-shadow abuse.
* [ ] Every numeric badge, timer, and ATS percentage uses `tabular-nums` (`font-mono`).
* [ ] All primary buttons meet `36px–44px` desktop height and `44px–48px` mobile touch target height.
* [ ] Live A4 preview and downloaded PDF render from the exact same `TraceA4PdfDocument` React-PDF tree.
* [ ] Every AI rewrite and report score displays explicit provenance (`Grounded in Master` or verbatim candidate quote).
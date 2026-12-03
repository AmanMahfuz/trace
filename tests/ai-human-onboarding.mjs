import { chromium } from 'playwright';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import fs from 'fs';
import { authenticateTestContext } from './helpers/create-test-session.mjs';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const BASE_URL = process.env.TRACE_URL || 'http://localhost:3000';

const PERSONAS = [
  {
    name: 'Persona A — Has Resume + Target JD',
    testEmail: 'rohan-qa@example.com',
    goal: `
      You are a 2026 B.Tech CSE fresher testing Trace.
      1. Open ${BASE_URL}/onboarding (assume test session is active, or log in if redirected to /login).
      2. Fill Step 1 Eligibility Baseline: Graduation Year 2026, Branch "B.Tech CSE", CGPA "8.2", Active Backlogs "0 Backlogs", then click Continue.
      3. On Step 2 ("How are you starting today?"), choose Path A ("I already have a resume"): upload the resume file, expand the optional JD box, paste a job description requiring "Next.js, TypeScript, PostgreSQL, min 7.5 CGPA", and submit.
      4. Verify you land on /prep/[id] and check that Eligibility, Honest Odds, and Truthful Diffs render clearly without errors.
    `,
    fixtureFile: path.resolve('tests/fixtures/sample-fresher-resume.pdf'),
  },
  {
    name: 'Persona B — No Resume Yet (Scratch Studio)',
    testEmail: 'meera-qa@example.com',
    goal: `
      You are a 2026 MCA (AI) fresher with NO resume yet.
      1. Open ${BASE_URL}/onboarding.
      2. Fill Step 1 Eligibility Baseline: Graduation Year 2026, Branch "MCA (AI)", CGPA "8.7", Active Backlogs "0 Backlogs", then click Continue.
      3. On Step 2, choose Path B ("I don't have a resume yet" -> Open Resume Studio).
      4. Verify the studio is full-screen (no left dashboard sidebar) and pre-filled with MCA (AI) and 2026.
      5. Fill Contact info (Name: Meera Nair, City: Kochi, Kerala, Phone: +91 9876543210, Email: meera@example.com), add 1 Project with 3 fact slots, and click Save Resume.
    `,
    fixtureFile: null,
  },
];

async function getNextHumanAction(page, persona, history) {
  const screenshotBuffer = await page.screenshot({ type: 'jpeg', quality: 70 });
  const visibleText = await page.evaluate(() => document.body.innerText.slice(0, 4000));
  const interactiveElements = await page.evaluate(() => {
    const els = Array.from(
      document.querySelectorAll('button, a, input, textarea, select, [role="button"]')
    );
    return els
      .filter((el) => el.offsetParent !== null)
      .slice(0, 45)
      .map((el, idx) => ({
        index: idx,
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || '',
        text: (el.innerText || el.getAttribute('placeholder') || el.getAttribute('aria-label') || '')
          .trim()
          .slice(0, 80),
      }));
  });

  const prompt = `
You are a real human QA tester evaluating the web app Trace.
GOAL: ${persona.goal}
CURRENT URL: ${page.url()}
PREVIOUS ACTIONS: ${JSON.stringify(history.slice(-6))}
VISIBLE PAGE TEXT:
${visibleText}

INTERACTIVE ELEMENTS:
${JSON.stringify(interactiveElements)}

Return ONLY valid JSON with your next single human action:
{
  "thought": "Brief human observation of what you see and any UX confusion",
  "ux_issue": "null or description of any broken layout, missing label, or confusing step",
  "action": "click" | "fill" | "upload" | "done" | "fail",
  "target_text": "exact visible text or placeholder of element to interact with",
  "value": "text to type if action is fill"
}
`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [
      {
        role: 'user',
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: screenshotBuffer.toString('base64'),
            },
          },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      temperature: 0.2,
    },
  });

  return JSON.parse(response.text);
}

async function runPersonaTest(browser, persona) {
  console.log(`\n=== Starting ${persona.name} ===`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const history = [];
  const uxIssues = [];

  await authenticateTestContext(page, BASE_URL, persona.testEmail);
  await page.goto(`${BASE_URL}/onboarding`, { waitUntil: 'networkidle' });

  for (let step = 1; step <= 18; step++) {
    // Human reading pause
    await page.waitForTimeout(900);
    const decision = await getNextHumanAction(page, persona, history);

    console.log(`[Step ${step}] ${decision.thought}`);
    if (decision.ux_issue) {
      console.warn(`  ⚠️ UX Issue: ${decision.ux_issue}`);
      uxIssues.push({ step, url: page.url(), issue: decision.ux_issue });
    }

    history.push(`${decision.action}: ${decision.target_text} (${decision.value || ''})`);

    if (decision.action === 'done' || decision.action === 'fail') {
      console.log(`Result: ${decision.action.toUpperCase()} — ${decision.thought}`);
      break;
    }

    try {
      if (decision.action === 'click') {
        const locator = page
          .getByRole('button', { name: decision.target_text, exact: false })
          .or(page.getByRole('link', { name: decision.target_text, exact: false }))
          .or(page.getByText(decision.target_text, { exact: false }))
          .first();
        await locator.click({ timeout: 5000 });
      } else if (decision.action === 'fill') {
        const input = page
          .getByPlaceholder(decision.target_text, { exact: false })
          .or(page.getByLabel(decision.target_text, { exact: false }))
          .first();
        await input.fill(decision.value, { timeout: 5000 });
      } else if (decision.action === 'upload' && persona.fixtureFile) {
        await page.locator('input[type="file"]').setInputFiles(persona.fixtureFile);
      }
    } catch (err) {
      console.error(`  ❌ Action failed on "${decision.target_text}": ${err.message}`);
      history.push(`ERROR: could not ${decision.action} "${decision.target_text}"`);
    }
  }

  await context.close();
  return uxIssues;
}

(async () => {
  // Headed Chromium so you can watch the AI interact like a real user
  const browser = await chromium.launch({ headless: false, slowMo: 150 });
  const report = {};

  for (const persona of PERSONAS) {
    report[persona.name] = await runPersonaTest(browser, persona);
  }

  await browser.close();
  fs.writeFileSync('tests/ai-onboarding-ux-report.json', JSON.stringify(report, null, 2));
  console.log('\nSaved UX & bug findings to tests/ai-onboarding-ux-report.json');
})();

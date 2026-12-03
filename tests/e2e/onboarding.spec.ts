import { test, expect } from '@playwright/test';
import path from 'path';

test.describe('Trace Dual-Track Onboarding Flows', () => {
  test('ONB-08: blocks open redirects in /auth/callback', async ({ page }) => {
    await page.goto('/auth/callback?next=//evil.com');
    await expect(page).toHaveURL(/\/login\?error=expired_token/);
  });

  test('ONB-01 & ONB-05: Eligibility baseline pre-fills Scratch Resume Studio', async ({ page }) => {
    // Assumes authenticated test session fixture with onboarding_completed = false
    await page.goto('/onboarding');

    // Verify full-bleed studio layout (no global dashboard sidebar)
    await expect(page.locator('aside:has-text("Applications")')).toHaveCount(0);

    // Step 1: Fill Indian fresher eligibility baseline
    await page.getByRole('button', { name: '2026' }).click();
    await page.getByRole('button', { name: '+ MCA (AI)' }).click();
    await page.getByPlaceholder('8.4').fill('8.6');
    await page.getByRole('button', { name: '0 Backlogs' }).click();
    await page.getByRole('button', { name: 'Continue →' }).click();

    // Step 2: Choose Path B ("I don't have a resume yet")
    await expect(page.getByText('How are you starting today?')).toBeVisible();
    await page.getByRole('link', { name: 'Open Resume Studio →' }).click();

    // Verify full-screen Resume Studio opens with Step 1 data hydrated
    await expect(page).toHaveURL(/\/resumes\/new/);
    await expect(page.locator('article')).toContainText('MCA (AI)');
    await expect(page.locator('article')).toContainText('2026');
  });

  test('ONB-02: Path A uploads valid PDF + JD and lands directly in /prep/[id]', async ({ page }) => {
    await page.goto('/onboarding');
    await page.getByRole('button', { name: 'Skip eligibility for now' }).click();

    const samplePdf = path.resolve(__dirname, '../fixtures/sample-fresher-resume.pdf');
    await page.locator('input[type="file"]').setInputFiles(samplePdf);
    await page.getByText('+ Paste a target job description now (optional)').click();
    await page
      .getByPlaceholder('Paste job description to open Prep Room immediately...')
      .fill(
        'Hiring 2026 MCA/B.Tech fresher with Next.js, TypeScript, and PostgreSQL experience. Min 7.5 CGPA.'
      );

    await page.getByRole('button', { name: 'Upload & Continue →' }).click();

    // Verify direct redirect into Prep Room
    await expect(page).toHaveURL(/\/prep\/[0-9a-f-]+/, { timeout: 20000 });
    await expect(page.getByText('Truthful Resume Tailoring')).toBeVisible();
  });
});

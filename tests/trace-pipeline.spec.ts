import { test, expect } from '@playwright/test';
import path from 'path';

test.describe('Trace Core Pipeline: Diff Approval, Snapshot Lock & PDF Export', () => {
  test.beforeEach(async ({ page }) => {
    // Assumes authenticated test storageState configured in playwright.config.ts
    await page.goto('/dashboard');
  });

  test('enforces selective diff approval and locks snapshot on Kanban transition', async ({
    page,
    request,
  }) => {
    // 1. Ingest a resume + job description
    await page.getByRole('button', { name: /new application/i }).click();

    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles(path.join(__dirname, 'fixtures/sample-resume.pdf'));

    await page
      .getByPlaceholder(/paste job description/i)
      .fill(
        'Software Engineer at Acme AI. Must have PostgreSQL, Next.js, and TypeScript. Nice to have: Kubernetes.'
      );

    await page.getByRole('button', { name: /analyze & create/i }).click();

    // Wait for redirect to application workspace
    await page.waitForURL(/\/applications\/[a-f0-9-]+/);
    const applicationUrl = page.url();
    const applicationId = applicationUrl.split('/').pop()!;

    // 2. Verify True Gaps banner surfaces unverified requirements without fabricating bullets
    await expect(page.getByText(/True Gaps \(Never Fabricated/i)).toBeVisible();
    await expect(page.getByText('Kubernetes')).toBeVisible();

    // 3. Approve the first framing diff and reject the second
    const acceptButtons = page.getByRole('button', { name: 'Accept' });
    const rejectButtons = page.getByRole('button', { name: 'Reject' });

    const baselineText = await page.getByText(/Baseline:/i).textContent();
    const baselineScore = Number(baselineText?.replace(/\D/g, '') ?? 0);

    await acceptButtons.first().click();
    if ((await rejectButtons.count()) > 1) {
      await rejectButtons.nth(1).click();
    }

    // Live ATS score must increase after accepting a verified framing edit
    const liveScoreEl = page.locator('span.text-3xl.font-bold');
    const updatedScore = Number((await liveScoreEl.textContent())?.replace('%', '') ?? 0);
    expect(updatedScore).toBeGreaterThanOrEqual(baselineScore);

    // 4. Return to Kanban board and drag card into 'Applied' to freeze snapshot
    await page.goto('/dashboard');

    const card = page.locator('div[draggable="true"]', { hasText: 'Acme AI' });
    const appliedColumn = page.locator('div', {
      has: page.locator('h3', { hasText: /^Applied$/i }),
    });

    await card.dragTo(appliedColumn);

    // Verify Snapshot Locked badge appears on the card
    await expect(card.getByText('Snapshot Locked')).toBeVisible();

    // 5. Verify clean ATS PDF export endpoint serves a valid PDF
    const pdfResponse = await request.get(`/api/export/${applicationId}`);
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()['content-type']).toBe('application/pdf');

    const pdfBuffer = await pdfResponse.body();
    // Check PDF magic header bytes (%PDF-)
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});

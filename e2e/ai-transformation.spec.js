import { test, expect } from '@playwright/test';

// E2E for the AI transformation, all in demo mode (no Supabase, no
// NVIDIA key) against the production preview build.
//
// Two honest limits of this spec:
// - There is no /api/nvidia on the preview server (it only exists as
//   a Vercel serverless function), so the "AI not set up" case
//   intercepts the call with the exact 503 body api/nvidia.js returns
//   when NVIDIA_API_KEY is absent. That tests the UI's handling of the
//   documented backend state, not a live NVIDIA call.
// - The student-blocked teacher case is driven here in demo-mode
//   E2E: a signed-in demo student gets the teacher-only message, and
//   the demo teacher preview sees the pages. It is also covered by
//   the TeacherGate role-guard unit tests in tests/teacher.test.jsx.
//
// '#/dashboard' is role-aware: the demo student sees "My Dashboard"
// with only their own numbers. The class-wide dashboard — the log
// form, the class totals, the "loses the most" copy — moved to
// '#/class' ("Class Overview", teacher-only), so the mistake CRUD and
// dashboard-copy tests sign in as the demo teacher there.

const E2E_DETAIL = 'E2E dropped a minus sign when transposing';

/** Sign in through the demo login form — the gate never skips ahead. */
async function signInAsDemo(page, username, password) {
  await page.getByLabel('Demo username').fill(username);
  await page.getByLabel('Demo password').fill(password);
  await page.getByRole('button', { name: 'Sign in (demo)' }).click();
}

/** Sign out from the sidebar Account panel, back to the gate. */
async function signOut(page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('sign in to continue')).toBeVisible();
}

/** Sign in as the demo teacher on the class overview. */
async function signInAsTeacherOnClass(page) {
  await page.goto('/#/class');
  await signInAsDemo(page, 'teacher', '0000');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

/** Answer /api/nvidia the way the real function does with no key. */
async function mockAiNotConfigured(page) {
  await page.route('**/api/nvidia', async (route) => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: false,
        error: 'AI_NOT_CONFIGURED',
        code: 'AI_NOT_CONFIGURED',
        message: 'AI is not configured on the server. Set NVIDIA_API_KEY in the server environment.'
      })
    });
  });
}

test.describe('Elite Force — AI transformation (demo mode)', () => {
  test.beforeEach(async ({ page }) => {
    // Most tests enter as the demo student; the teacher tests below
    // sign out and back in as the demo teacher instead.
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
  });

  test('mistake CRUD: log → Error Profile → edit → delete', async ({ page }) => {
    // The log form lives on the class overview, teacher-only.
    await signOut(page);
    await signInAsTeacherOnClass(page);

    // Log with a distinctive note, so the row can be found in the lists.
    await page.getByLabel('What happened? (optional note)').fill(E2E_DETAIL);
    await page.getByRole('button', { name: 'Log mistake & classify' }).click();
    await expect(page.getByText(/Logged as M-166/)).toBeVisible();

    // It appears in the class overview log…
    await expect(page.locator('tr', { hasText: 'M-166' }).first()).toBeVisible();
    // …and in the Error Profile list for the same student (S01, the default).
    await page.goto('/#/profile');
    await expect(page.getByText(E2E_DETAIL).first()).toBeVisible();

    // Edit it: marks lost 2 → 5.
    await page.goto('/#/class');
    const row = page.locator('tr', { hasText: 'M-166' }).first();
    await row.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { name: 'Edit mistake M-166' })).toBeVisible();
    await page.getByLabel('Marks lost').fill('5');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/Updated M-166/)).toBeVisible();
    // Marks column is the 6th cell (ID, Student, Subject/Topic, Test, Type, Marks).
    await expect(page.locator('tr', { hasText: 'M-166' }).first().locator('td').nth(5)).toHaveText(
      '5'
    );

    // Delete it: first click asks, second click removes.
    await page
      .locator('tr', { hasText: 'M-166' })
      .first()
      .getByRole('button', { name: 'Delete' })
      .click();
    await page
      .locator('tr', { hasText: 'M-166' })
      .first()
      .getByRole('button', { name: 'Confirm?' })
      .click();
    await expect(page.locator('tr', { hasText: 'M-166' })).toHaveCount(0);
    await expect(page.getByText('165', { exact: true }).first()).toBeVisible();
  });

  test('AI Tutor with no backend shows the honest not-set-up state', async ({ page }) => {
    await mockAiNotConfigured(page);
    await page.goto('/#/ai-tutor');
    await page.getByLabel('Your question').fill('Why do I keep losing marks in Algebra?');
    await page.getByRole('button', { name: 'Ask tutor' }).click();
    await expect(page.getByText('AI is not set up yet')).toBeVisible();
    await expect(page.getByText('No AI answer is available')).toBeVisible();
    // No chat thread appears: nothing was fabricated.
    await expect(page.getByRole('heading', { name: 'Chat' })).toHaveCount(0);
  });

  test('teacher pages load in demo mode with the demo-teacher note', async ({ page }) => {
    // Sign out, then sign back in as the demo teacher.
    await signOut(page);
    await signInAsDemo(page, 'teacher', '0000');
    await page.goto('/#/teacher-students');
    await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    await expect(page.getByText('Demo mode — teacher view of seeded class')).toBeVisible();
    await page.getByRole('link', { name: 'Class Analytics' }).click();
    await expect(page.getByRole('heading', { name: 'Class Analytics' })).toBeVisible();
    await expect(page.getByText('Demo mode — teacher view of seeded class')).toBeVisible();
  });

  test('a signed-in demo student gets the teacher-only message', async ({ page }) => {
    await page.goto('/#/teacher-students');
    await expect(page.getByText('Teacher-only page')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'My Students' })).toHaveCount(0);
  });

  test('study planner rejects a past exam date', async ({ page }) => {
    await page.goto('/#/ai-planner');
    await page.getByLabel('Exam date').fill('2020-01-01');
    await page.getByRole('button', { name: 'Generate plan' }).click();
    await expect(page.getByText('The exam date must be in the future.')).toBeVisible();
  });

  test('class overview copy reflects a newly logged mistake', async ({ page }) => {
    // Class totals and the "loses the most" copy live on '#/class'.
    await signOut(page);
    await signInAsTeacherOnClass(page);
    await expect(page.getByText(/Aarav Sharma loses the most — 73 marks lost/)).toBeVisible();
    await page.getByRole('button', { name: 'Log mistake & classify' }).click();
    await expect(page.getByText(/Logged as M-166/)).toBeVisible();
    // Default form logs for Aarav (S01), 2 marks: 73 → 75, 165 → 166.
    await expect(page.getByText(/Aarav Sharma loses the most — 75 marks lost/)).toBeVisible();
    await expect(page.getByText(/166 recorded mistakes/).first()).toBeVisible();
  });
});

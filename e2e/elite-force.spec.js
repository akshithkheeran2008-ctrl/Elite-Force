import { test, expect } from '@playwright/test';

// The login gate never skips ahead: every test signs in through the
// demo login form, typing the username and password like a real user.
//
// '#/dashboard' is role-aware now: the demo student sees "My
// Dashboard" with only their own numbers (Aarav: 30 mistakes / 73
// marks lost), the demo teacher sees "Teacher Dashboard", the demo
// parent sees "Parent Dashboard". The class-wide view moved to
// '#/class' ("Class Overview", teacher-only) — class totals (165
// mistakes / 360 marks lost) live there now, not on '#/dashboard'.
async function signInAsDemo(page, username, password) {
  await page.getByLabel('Demo username').fill(username);
  await page.getByLabel('Demo password').fill(password);
  await page.getByRole('button', { name: 'Sign in (demo)' }).click();
}

/** Sign in as the demo teacher on the class overview. */
async function signInAsTeacherOnClass(page) {
  await page.goto('/#/class');
  await signInAsDemo(page, 'teacher', '0000');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test.describe('Elite Force', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsTeacherOnClass(page);
  });

  test('class overview loads with class totals', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('165', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Marks lost').first()).toBeVisible();
  });

  test('student dashboard shows only the signed-in student’s numbers', async ({ page }) => {
    // Sign out, then back in as the demo student (Aarav Sharma, S01).
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByText('sign in to continue')).toBeVisible();
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await expect(page.getByText('Aarav Sharma')).toBeVisible();
    await expect(page.getByText('73 marks lost in total')).toBeVisible();
    await expect(page.getByText('30', { exact: true }).first()).toBeVisible();
    // No class totals and no other student on the student's own dashboard.
    await expect(page.getByText('165', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Diya Patel')).toHaveCount(0);
  });

  test('hash navigation reaches every page', async ({ page }) => {
    const pages = [
      ['#/profile', 'Error Profile'],
      ['#/patterns', 'Patterns & Trends'],
      ['#/fix-plan', 'Fix Plan'],
      ['#/compare', 'Compare'],
      ['#/simulation', 'Simulation'],
      ['#/audit', 'Audit Trail']
    ];

    for (const [hash, heading] of pages) {
      await page.goto(`/${hash}`);
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
    }
  });

  test('sidebar navigation works by clicking', async ({ page }) => {
    await page.getByRole('link', { name: 'Simulation' }).click();
    await expect(page.getByRole('heading', { name: 'Simulation' })).toBeVisible();
    await expect(page).toHaveURL(/#\/simulation/);
  });

  test('audit trail shows an intact chain and tamper demo', async ({ page }) => {
    await page.goto('/#/audit');
    await expect(page.getByText('INTACT').first()).toBeVisible();
    await page.getByRole('button', { name: 'Demonstrate tamper detection' }).click();
    await expect(page.getByText('Chain broken').first()).toBeVisible();
    await page.getByRole('button', { name: 'Verify chain' }).click();
    await expect(page.getByText('INTACT').first()).toBeVisible();
  });

  test('logging a mistake updates the class overview and the audit trail', async ({ page }) => {
    await page.getByRole('button', { name: /Log mistake/ }).click();
    await expect(page.getByText(/Logged as M-166/)).toBeVisible();
    await page.goto('/#/audit');
    await expect(page.getByText('MISTAKE_LOGGED').first()).toBeVisible();
    await expect(page.getByText('INTACT').first()).toBeVisible();
  });

  test('simulation shows Aarav’s worked example', async ({ page }) => {
    await page.goto('/#/simulation');
    await expect(page.getByText('1157.8').first()).toBeVisible();
    await expect(page.getByText('30.8').first()).toBeVisible();
  });
});

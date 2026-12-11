import { test, expect } from '@playwright/test';

// The login gate requires a sign-in at entry: E2E enters as the demo
// student by seeding the saved demo session before the app loads.
async function signInAsStudent(page) {
  await page.addInitScript(() => {
    localStorage.setItem('elite-force-demo-session', 'student');
  });
}

test.describe('Elite Force', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsStudent(page);
  });

  test('dashboard loads with class totals', async ({ page }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('165', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Marks lost').first()).toBeVisible();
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
    await page.goto('/#/dashboard');
    for (const [hash, heading] of pages) {
      await page.goto(`/${hash}`);
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
    }
  });

  test('sidebar navigation works by clicking', async ({ page }) => {
    await page.goto('/#/dashboard');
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

  test('logging a mistake updates the dashboard and the audit trail', async ({ page }) => {
    await page.goto('/#/dashboard');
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

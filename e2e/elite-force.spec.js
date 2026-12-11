import { test, expect } from '@playwright/test';

// The login gate never skips ahead: every test signs in through the
// demo login form, typing the username and password like a real user.
async function signInAsDemo(page, username, password) {
  await page.getByLabel('Demo username').fill(username);
  await page.getByLabel('Demo password').fill(password);
  await page.getByRole('button', { name: 'Sign in (demo)' }).click();
}

test.describe('Elite Force', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  });

  test('dashboard loads with class totals', async ({ page }) => {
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

  test('logging a mistake updates the dashboard and the audit trail', async ({ page }) => {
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

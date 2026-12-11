import { test, expect } from '@playwright/test';

// E2E for the login gate (demo mode, production preview build).
//
// The gate is the first thing anyone sees: no page renders until you
// sign in. These tests drive it through the real UI — demo login,
// Gmail account creation, and session persistence across reload.
//
// '#/dashboard' is role-aware: the demo student lands on "My
// Dashboard" with only their own numbers (Aarav: 30 mistakes / 73
// marks lost). The class totals (165 mistakes) live on '#/class'
// now, so they must not appear on the student dashboard.

test.describe('Elite Force — login gate (demo mode)', () => {
  test('unsigned entry shows the sign-in screen, not the dashboard', async ({ page }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(0);
    await expect(page.getByText('165', { exact: true })).toHaveCount(0);
  });

  test('demo student login opens the student dashboard', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByLabel('Demo username').fill('123456789');
    await page.getByLabel('Demo password').fill('0000');
    await page.getByRole('button', { name: 'Sign in (demo)' }).click();
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await expect(page.getByText('Aarav Sharma')).toBeVisible();
    await expect(page.getByText('73 marks lost in total')).toBeVisible();
    await expect(page.getByText('Signed in as 123456789')).toBeVisible();
  });

  test('demo teacher login opens the teacher pages', async ({ page }) => {
    await page.goto('/#/teacher-students');
    await page.getByLabel('Demo username').fill('teacher');
    await page.getByLabel('Demo password').fill('0000');
    await page.getByRole('button', { name: 'Sign in (demo)' }).click();
    await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    await expect(page.getByText('Demo mode — teacher view of seeded class')).toBeVisible();
  });

  test('create an account with Gmail and a chosen password', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByRole('tab', { name: 'Create account' }).click();
    await page.getByLabel('Gmail').fill('e2e-student@gmail.com');
    await page.getByLabel('Password', { exact: true }).fill('e2e-password');
    await page.getByLabel('Confirm password').fill('e2e-password');
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await expect(page.getByText('Signed in as e2e-student@gmail.com')).toBeVisible();
  });

  test('a reload shows the sign-in screen again — no session is restored', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByLabel('Demo username').fill('123456789');
    await page.getByLabel('Demo password').fill('0000');
    await page.getByRole('button', { name: 'Sign in (demo)' }).click();
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();

    // Reload: the gate is back — the login page waits until you sign in again.
    await page.reload();
    await expect(page.getByText('sign in to continue')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toHaveCount(0);
  });

  test('wrong demo credentials are rejected', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByLabel('Demo username').fill('123456789');
    await page.getByLabel('Demo password').fill('9999');
    await page.getByRole('button', { name: 'Sign in (demo)' }).click();
    await expect(page.getByText('Wrong username or password.')).toBeVisible();
    await expect(page.getByText('sign in to continue')).toBeVisible();
  });
});

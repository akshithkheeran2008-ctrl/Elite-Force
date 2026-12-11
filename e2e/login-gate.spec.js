import { test, expect } from '@playwright/test';

// E2E for the login gate (demo mode, production preview build).
//
// The gate is the first thing anyone sees: no page renders until you
// sign in. These tests drive it through the real UI — demo login,
// Gmail account creation, and session persistence across reload.

test.describe('Elite Force — login gate (demo mode)', () => {
  test('unsigned entry shows the sign-in screen, not the dashboard', async ({ page }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(0);
    await expect(page.getByText('165', { exact: true })).toHaveCount(0);
  });

  test('demo student login opens the dashboard', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByRole('button', { name: 'Enter as demo student' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('165', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Signed in as 123456789')).toBeVisible();
  });

  test('demo teacher login opens the teacher pages', async ({ page }) => {
    await page.goto('/#/teacher-students');
    await page.getByRole('button', { name: 'Enter as demo teacher (preview)' }).click();
    await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    await expect(page.getByText('Demo mode — teacher view of seeded class')).toBeVisible();
  });

  test('create an account with Gmail and a chosen password, then stay signed in', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await page.getByRole('tab', { name: 'Create account' }).click();
    await page.getByLabel('Gmail').fill('e2e-student@gmail.com');
    await page.getByLabel('Password', { exact: true }).fill('e2e-password');
    await page.getByLabel('Confirm password').fill('e2e-password');
    await page.getByRole('button', { name: 'Create my account' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('Signed in as e2e-student@gmail.com')).toBeVisible();

    // The session survives a reload: no sign-in screen again.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByText('sign in to continue')).toHaveCount(0);
  });

  test('wrong demo credentials are rejected', async ({ page }) => {
    await page.goto('/#/dashboard');
    // The demo login is one-click; a wrong local password is rejected
    // through the sign-in tab instead.
    await page.getByLabel('Gmail').fill('e2e-student@gmail.com');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in with my Gmail' }).click();
    await expect(page.getByText('Wrong email or password.')).toBeVisible();
    await expect(page.getByText('sign in to continue')).toBeVisible();
  });
});

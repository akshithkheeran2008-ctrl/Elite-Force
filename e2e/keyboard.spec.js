import { test, expect } from '@playwright/test';

// Keyboard-navigation E2E (demo mode, production preview build).
//
// Covers: skip link (first focusable, jumps to <main>, hash router
// untouched), Tab order with a visible focus indicator at every stop,
// the APG tab pattern on the login role/account tabs (roving
// tabindex, arrows/Home/End, automatic activation), Enter submitting
// the login form, and Escape closing the chatbot with focus returned
// to its toggle.

/** Sign in through the demo login form — the gate never skips ahead. */
async function signInAsDemo(page, username, password) {
  await page.getByLabel('Demo username').fill(username);
  await page.getByLabel('Demo password').fill(password);
  await page.getByRole('button', { name: 'Sign in (demo)' }).click();
}

/** Describe document.activeElement: name + whether focus is visible. */
async function focusedInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { name: '(body)', visible: false };
    const style = getComputedStyle(el);
    const labelText = el.labels?.[0]?.textContent?.trim().split('\n')[0];
    const outlineVisible = style.outlineStyle !== 'none' && style.outlineWidth !== '0px';
    return {
      name: el.getAttribute('aria-label') || labelText || el.textContent.trim(),
      id: el.id,
      visible: outlineVisible || style.boxShadow !== 'none'
    };
  });
}

test.describe('Elite Force — keyboard navigation', () => {
  test('login gate: skip link is first Tab stop and jumps to main without changing the hash', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();

    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    const info = await focusedInfo(page);
    expect(info.visible, 'skip link focus indicator').toBe(true);

    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await focusedInfo(page)).id, { message: 'focus lands on main' })
      .toBe('main-content');
    // The hash router must not be hijacked by the skip link.
    expect(new URL(page.url()).hash).toBe('#/dashboard');

    // Next Tab enters the form at the selected role tab.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tab', { name: 'Student', exact: true })).toBeFocused();
  });

  test('login gate: Tab order is sane and every stop shows visible focus', async ({ page }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();

    // Roving tabindex: only the selected tab of each tablist is a Tab
    // stop (Parent/Teacher/Create account are reached with arrows).
    const expected = [
      'Skip to main content',
      'Student',
      'Sign in',
      'Gmail',
      'Password',
      'Sign in with my Gmail',
      'Demo username',
      'Demo password',
      'Sign in (demo)'
    ];
    for (const name of expected) {
      await page.keyboard.press('Tab');
      const info = await focusedInfo(page);
      expect(info.name, `Tab stop "${name}"`).toContain(name);
      expect(info.visible, `visible focus on "${name}"`).toBe(true);
    }
  });

  test('role tabs: arrows move + activate, wrap, Home/End jump (APG tab pattern)', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();

    const student = page.getByRole('tab', { name: 'Student', exact: true });
    const parent = page.getByRole('tab', { name: 'Parent', exact: true });
    const teacher = page.getByRole('tab', { name: 'Teacher', exact: true });

    // Semantics: selected tab is the only Tab stop, panel is labelled.
    await expect(student).toHaveAttribute('aria-selected', 'true');
    await expect(student).toHaveAttribute('tabindex', '0');
    await expect(parent).toHaveAttribute('tabindex', '-1');
    await expect(teacher).toHaveAttribute('tabindex', '-1');
    await expect(page.getByRole('tabpanel').first()).toHaveAttribute(
      'aria-labelledby',
      'role-tab-student'
    );

    await student.focus();
    await page.keyboard.press('ArrowRight');
    await expect(parent).toBeFocused();
    await expect(parent).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Linked child')).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(teacher).toBeFocused();
    await expect(teacher).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('no teacher sign-up here')).toBeVisible();

    // Wraps at the end, and ArrowLeft wraps back.
    await page.keyboard.press('ArrowRight');
    await expect(student).toBeFocused();
    await expect(student).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(teacher).toBeFocused();

    await page.keyboard.press('Home');
    await expect(student).toBeFocused();
    await page.keyboard.press('End');
    await expect(teacher).toBeFocused();
    await expect(teacher).toHaveAttribute('aria-selected', 'true');
  });

  test('account tabs: ArrowRight switches Sign in -> Create account', async ({ page }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();

    const signIn = page.getByRole('tab', { name: 'Sign in', exact: true });
    const create = page.getByRole('tab', { name: 'Create account', exact: true });
    await expect(signIn).toHaveAttribute('tabindex', '0');
    await expect(create).toHaveAttribute('tabindex', '-1');

    await signIn.focus();
    await page.keyboard.press('ArrowRight');
    await expect(create).toBeFocused();
    await expect(create).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Confirm password')).toBeVisible();

    await page.keyboard.press('ArrowLeft');
    await expect(signIn).toBeFocused();
    await expect(page.getByLabel('Confirm password')).toHaveCount(0);
  });

  test('Enter in the demo password field submits the login form', async ({ page }) => {
    await page.goto('/#/dashboard');
    await page.getByLabel('Demo username').fill('123456789');
    await page.getByLabel('Demo password').fill('0000');
    await page.getByLabel('Demo password').press('Enter');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
  });

  test('dashboard: skip link bypasses the sidebar into main content', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await focusedInfo(page)).id, { message: 'focus lands on main' })
      .toBe('main-content');
    expect(new URL(page.url()).hash).toBe('#/dashboard');

    // The student dashboard's <main> has no focusable elements of its
    // own, so the next Tab stop after the skip is the chatbot toggle
    // after the shell — crucially NOT back in the sidebar nav, which
    // is what the skip link exists to bypass.
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('button', { name: 'Open Elite Force Assistant chatbot' })
    ).toBeFocused();
    const info = await focusedInfo(page);
    expect(info.visible, 'visible focus after skip').toBe(true);
  });

  test('chatbot: Enter opens, focus enters the input, Escape closes and returns focus', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();

    const toggle = page.getByRole('button', { name: 'Open Elite Force Assistant chatbot' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('#eliteforce-chat-input')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Open Elite Force Assistant chatbot' })
    ).toBeFocused();
  });
});

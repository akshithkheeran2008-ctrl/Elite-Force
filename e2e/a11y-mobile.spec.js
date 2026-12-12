import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Accessibility + mobile-layout E2E (demo mode, production preview).
//
// Axe scans use the wcag2a/wcag2aa tag sets only — the level the app
// claims. No rules are disabled or excluded: a violation here is a
// real defect to fix, not a rule to silence. (Best-practice-only
// rules such as landmark-one-main are outside these tags; the pages
// still carry a single <main> + skip link, covered in keyboard.spec.)
//
// Mobile checks run at 360x740 (a common small Android viewport) in
// the desktop project via setViewportSize, like chatbot.spec.js.

/** Sign in through the demo login form — the gate never skips ahead. */
async function signInAsDemo(page, username, password) {
  await page.getByLabel('Demo username').fill(username);
  await page.getByLabel('Demo password').fill(password);
  await page.getByRole('button', { name: 'Sign in (demo)' }).click();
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
        message: 'AI is not configured on the server.'
      })
    });
  });
}

/**
 * Run axe (WCAG 2 A + AA) and assert zero violations, printing rule
 * id + offending element for every violation when there are any.
 */
async function expectNoAxeViolations(page, label) {
  // Let webfonts settle so contrast is measured on final text metrics.
  await page.evaluate(() => document.fonts.ready);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const summary = results.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n` +
      v.nodes.map((n) => `  ${n.target.join(' ')} :: ${n.html.slice(0, 160)}`).join('\n')
  );
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

/** Assert the document does not scroll sideways at this viewport. */
async function expectNoHorizontalScroll(page, label) {
  const widths = await page.evaluate(() => ({
    docScroll: document.documentElement.scrollWidth,
    docClient: document.documentElement.clientWidth,
    bodyScroll: document.body.scrollWidth,
    bodyClient: document.body.clientWidth
  }));
  expect(widths.docScroll, `${label}: document scrollWidth`).toBeLessThanOrEqual(
    widths.docClient + 1
  );
  expect(widths.bodyScroll, `${label}: body scrollWidth`).toBeLessThanOrEqual(
    widths.bodyClient + 1
  );
}

/** Assert a primary tap target is at least 40px tall. */
async function expectTapTarget(locator, label) {
  await expect(locator, label).toBeVisible();
  await expect
    .poll(async () => (await locator.boundingBox())?.height ?? 0, { message: label })
    .toBeGreaterThanOrEqual(40);
}

/** Assert a heading is fully inside the viewport width, not clipped. */
async function expectHeadingUnclipped(page, heading, label) {
  await expect(heading, label).toBeVisible();
  const box = await heading.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${label} bounding box`).not.toBeNull();
  expect(box.x, `${label} left edge`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label} right edge`).toBeLessThanOrEqual(viewport.width + 1);
  const clipped = await heading.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(clipped, `${label} text clipped`).toBe(false);
}

test.describe('Elite Force — axe WCAG 2 A/AA scans', () => {
  test('login gate has no axe violations', async ({ page }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();
    await expectNoAxeViolations(page, 'login gate');
  });

  test('student dashboard has no axe violations', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await expectNoAxeViolations(page, 'student dashboard');
  });

  test('teacher dashboard has no axe violations', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'teacher', '0000');
    await expect(page.getByRole('heading', { name: 'Teacher Dashboard' })).toBeVisible();
    await expectNoAxeViolations(page, 'teacher dashboard');
  });

  test('parent dashboard has no axe violations', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'parent', '0000');
    await expect(page.getByRole('heading', { name: 'Parent Dashboard' })).toBeVisible();
    await expectNoAxeViolations(page, 'parent dashboard');
  });

  test('AI Solver page has no axe violations', async ({ page }) => {
    await mockAiNotConfigured(page);
    await page.goto('/#/ai-solver');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'AI Question Solver' })).toBeVisible();
    await expectNoAxeViolations(page, 'AI Solver');
  });

  test('chatbot open has no axe violations', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await page.getByRole('button', { name: 'Open Elite Force Assistant chatbot' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoAxeViolations(page, 'chatbot open');
  });
});

test.describe('Elite Force — mobile 360x740 layout', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
  });

  test('login gate: no horizontal scroll, tap targets >= 40px, heading readable', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await expect(page.getByText('sign in to continue')).toBeVisible();
    await expectNoHorizontalScroll(page, 'login gate');
    await expectHeadingUnclipped(
      page,
      page.getByRole('heading', { name: 'Elite Force', exact: true }),
      'login heading'
    );

    for (const name of ['Student', 'Parent', 'Teacher']) {
      await expectTapTarget(page.getByRole('tab', { name, exact: true }), `${name} role tab`);
    }
    await expectTapTarget(page.getByRole('tab', { name: 'Sign in', exact: true }), 'Sign in tab');
    await expectTapTarget(
      page.getByRole('tab', { name: 'Create account', exact: true }),
      'Create account tab'
    );
    await expectTapTarget(page.getByLabel('Gmail'), 'Gmail input');
    await expectTapTarget(page.getByLabel('Password', { exact: true }), 'Password input');
    await expectTapTarget(
      page.getByRole('button', { name: 'Sign in with my Gmail' }),
      'Gmail sign-in button'
    );
    await expectTapTarget(page.getByLabel('Demo username'), 'Demo username input');
    await expectTapTarget(page.getByLabel('Demo password'), 'Demo password input');
    await expectTapTarget(
      page.getByRole('button', { name: 'Sign in (demo)' }),
      'Demo sign-in button'
    );
  });

  test('student dashboard: no horizontal scroll, nav + primary targets >= 40px', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await expectNoHorizontalScroll(page, 'student dashboard');
    await expectHeadingUnclipped(
      page,
      page.getByRole('heading', { name: 'My Dashboard' }),
      'dashboard heading'
    );

    const navLinks = page.locator('nav[aria-label="Pages"] a');
    const count = await navLinks.count();
    expect(count, 'sidebar nav links').toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const link = navLinks.nth(i);
      const label = (await link.textContent())?.trim();
      await expectTapTarget(link, `nav link "${label}"`);
    }
    await expectTapTarget(page.getByRole('button', { name: 'Sign out' }), 'Sign out button');
    await expectTapTarget(
      page.getByRole('button', { name: 'Open Elite Force Assistant chatbot' }),
      'chatbot toggle'
    );
  });

  test('chatbot open: panel fully in viewport, no horizontal scroll, input targets >= 40px', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await page.getByRole('button', { name: 'Open Elite Force Assistant chatbot' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const box = await dialog.boundingBox();
    expect(box, 'chatbot panel bounding box').not.toBeNull();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.y).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(361);
    expect(box.y + box.height).toBeLessThanOrEqual(741);
    await expectNoHorizontalScroll(page, 'chatbot open');

    // Primary in-panel targets. The header maximize/close icon buttons
    // are 32px (h-8 w-8 in Chatbot.jsx, owned by another worker) —
    // reported as a defect rather than asserted here; see task report.
    await expectTapTarget(page.locator('#eliteforce-chat-input'), 'chat input');
    await expectTapTarget(page.getByRole('button', { name: 'Send message' }), 'Send button');
    const suggestions = dialog.locator('button').filter({ hasText: 'My weak subjects' });
    await expectTapTarget(suggestions.first(), 'suggestion chip');
  });
});

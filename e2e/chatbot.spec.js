import { test, expect } from '@playwright/test';

// E2E for the context-aware chatbot (demo mode, production preview build).
//
// The chatbot answers about the details the user types: it knows who is
// signed in ("my weak subjects" means the signed-in student), it
// remembers the conversation ("what about his Algebra mistakes?" still
// means the student named before), and it enforces the same privacy as
// the pages (a student asking about the class gets a redirect, not
// another student's data).
//
// Every test signs in through the real gate form, like a real user.

/** Sign in through the demo login form — the gate never skips ahead. */
async function signInAsDemo(page, username, password) {
  await page.getByLabel('Demo username').fill(username);
  await page.getByLabel('Demo password').fill(password);
  await page.getByRole('button', { name: 'Sign in (demo)' }).click();
}

/** Open the chatbot panel. */
async function openChat(page) {
  await page.getByRole('button', { name: 'Open Elite Force Assistant chatbot' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

/** Type a question and send it. */
async function ask(page, question) {
  await page.locator('#eliteforce-chat-input').fill(question);
  await page.getByRole('button', { name: 'Send message' }).click();
}

test.describe('Elite Force — chatbot answers about the entered details', () => {
  test('student: "my weak subjects", a test score, a follow-up, and a privacy redirect', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByText('My Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    // Role-aware suggestions: the student gets self questions.
    await expect(dialog.getByRole('button', { name: 'My weak subjects' })).toBeVisible();
    await dialog.getByRole('button', { name: 'My weak subjects' }).click();
    await expect(dialog.getByText("Aarav Sharma's weak subjects")).toBeVisible();
    await expect(dialog.getByText('Mathematics — 12 mistakes, 35 marks lost')).toBeVisible();

    await ask(page, 'my Pre-Board score');
    await expect(dialog.getByText('Aarav Sharma in Pre-Board: 226/240')).toBeVisible();

    // Follow-up: "his" still means Aarav, the student from before.
    await ask(page, 'what about his Algebra mistakes?');
    await expect(
      dialog.getByText('Aarav Sharma — Algebra (Mathematics): 11 mistakes, 33 marks lost')
    ).toBeVisible();

    // A class-wide question from a student is redirected, not answered
    // with another student's data.
    await ask(page, 'who loses the most marks?');
    await expect(dialog.getByText('I can only show your own data here')).toBeVisible();
  });

  test('student: what to practise and teacher feedback come from their own data', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByText('My Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    await ask(page, 'what should I practise?');
    await expect(
      dialog.getByText('Aarav Sharma should start with Algebra (Mathematics)')
    ).toBeVisible();

    await ask(page, 'what did the teacher say about me?');
    await expect(dialog.getByText('Teacher feedback for Aarav Sharma')).toBeVisible();
    await expect(dialog.getByText('Algebra basics need a rebuild')).toBeVisible();
  });

  test('parent: the chatbot answers about the linked child only', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'parent', '0000');
    await expect(page.getByText('Parent Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    await ask(page, 'what did the teacher say about my child?');
    await expect(dialog.getByText('Teacher feedback for Aarav Sharma')).toBeVisible();

    await ask(page, 'Diya Patel');
    await expect(dialog.getByText("I can only show your linked child's data here")).toBeVisible();
    await expect(dialog.getByText('58 marks lost')).toHaveCount(0);
  });

  test('teacher: class answers work and follow-ups keep the student', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'teacher', '0000');
    await expect(page.getByText('Teacher Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    await ask(page, 'who loses the most marks?');
    await expect(dialog.getByText('Aarav Sharma loses the most marks: 73 marks')).toBeVisible();

    await ask(page, 'Diya Patel');
    await expect(dialog.getByText('Diya Patel (S02)')).toBeVisible();

    // Follow-up: "her" still means Diya, named just before.
    await ask(page, 'and her Mathematics mistakes?');
    await expect(dialog.getByText('Diya Patel in Mathematics:')).toBeVisible();
  });
});

test.describe('Elite Force — chatbot hybrid routing (general questions via AI)', () => {
  test('student: general question gets a labelled AI reply, data stays on the engine', async ({
    page
  }) => {
    // Intercept the AI backend: no live AI, and the request body is
    // captured to prove zero student data is sent.
    let aiCalls = 0;
    let lastAiBody = null;
    await page.route('**/api/token', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ token: 'e2e-token', expiresAt: Date.now() + 600000 })
      })
    );
    await page.route('**/api/nvidia', async (route) => {
      aiCalls += 1;
      lastAiBody = JSON.parse(route.request().postData() || '{}');
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          text: 'Photosynthesis is how plants make food from sunlight, water, and air.'
        })
      });
    });

    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByText('My Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    // General question -> AI reply, labelled AI-generated.
    await ask(page, 'explain photosynthesis');
    await expect(dialog.getByText('Photosynthesis is how plants make food')).toBeVisible();
    await expect(dialog.getByText('AI-generated')).toHaveCount(1);
    expect(aiCalls).toBe(1);
    expect(lastAiBody.task).toBe('tutor');
    expect(lastAiBody.input).toContain('explain photosynthesis');
    expect(lastAiBody.input).not.toContain('Aarav');
    expect(lastAiBody.input).not.toContain('marks lost');

    // Data question -> engine answer, unlabelled, no further AI call.
    await ask(page, 'my weak subjects');
    await expect(dialog.getByText("Aarav Sharma's weak subjects")).toBeVisible();
    await expect(dialog.getByText('AI-generated')).toHaveCount(1);
    expect(aiCalls).toBe(1);

    // Unmatched student-data question -> honest engine fallback,
    // never sent to the AI.
    await ask(page, 'why is my attendance low?');
    await expect(dialog.getByText('No match in the student records')).toBeVisible();
    expect(aiCalls).toBe(1);
  });
});

test.describe('Elite Force — chatbot panel size and position', () => {
  /** Assert the panel bounding box lies fully inside the viewport. */
  async function expectFullyInViewport(page, dialog) {
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box, 'panel bounding box').not.toBeNull();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.y).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    return box;
  }

  test('desktop: default panel is tall, fully on-screen, anchored bottom-right', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'teacher', '0000');
    await expect(page.getByText('Teacher Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    const box = await expectFullyInViewport(page, dialog);
    // Default height min(80dvh, 720px): at least 70% of the viewport,
    // not the old half-screen 55vh.
    expect(box.height).toBeGreaterThanOrEqual(0.7 * 720);
    expect(box.width).toBeLessThanOrEqual(401);
    // Anchored bottom-right, clear of the toggle (right-6, bottom-24).
    expect(Math.abs(box.x + box.width - (1280 - 24))).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height - (720 - 96))).toBeLessThanOrEqual(1);

    // The extra height goes to the conversation, not the chrome.
    const messages = await dialog.getByLabel('Chat messages').boundingBox();
    expect(messages.height).toBeGreaterThan(box.height * 0.45);
  });

  test('mobile 360px: default panel is fully on-screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'teacher', '0000');
    await expect(page.getByText('Teacher Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    const box = await expectFullyInViewport(page, dialog);
    expect(box.width).toBeLessThanOrEqual(360);
    expect(box.height).toBeGreaterThanOrEqual(0.7 * 740);
  });

  test('dragged to a corner, window resized, closed and reopened: always fully in view', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'teacher', '0000');
    await expect(page.getByText('Teacher Dashboard')).toBeVisible();
    await openChat(page);
    const dialog = page.getByRole('dialog');

    // Drag the header hard into the bottom-right corner, past the edge:
    // the clamp keeps the whole panel (input included) on-screen.
    const header = await dialog.locator('header').boundingBox();
    await page.mouse.move(header.x + header.width / 2, header.y + header.height / 2);
    await page.mouse.down();
    await page.mouse.move(1279, 719, { steps: 12 });
    await page.mouse.up();
    await expectFullyInViewport(page, dialog);

    // Shrink the window under the dragged panel: it is pulled back in.
    await page.setViewportSize({ width: 800, height: 600 });
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box.x >= -1 && box.y >= -1 && box.x + box.width <= 801 && box.y + box.height <= 601;
      })
      .toBe(true);

    // Close, shrink further while closed, reopen: the stored position
    // is clamped on open, never half off-screen.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 500, height: 500 });
    await openChat(page);
    await expectFullyInViewport(page, dialog);
  });
});

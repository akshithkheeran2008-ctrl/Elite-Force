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
  await page
    .getByRole('button', { name: 'Open Elite Force Assistant chatbot' })
    .click();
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

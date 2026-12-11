import { test, expect } from '@playwright/test';

// E2E for the three roles (demo mode, production preview build).
//
// '#/dashboard' is role-aware: the demo student sees "My Dashboard"
// with only Aarav Sharma's (S01) numbers, the demo teacher sees
// "Teacher Dashboard" with the 8 assigned students, the demo parent
// sees "Parent Dashboard" with only their linked child (Aarav, S01).
// The class-wide view is '#/class' ("Class Overview", teacher-only).
// Demo mode never restores a session: every fresh load (and every
// sign-out) shows the gate again.
//
// The login gate never skips ahead: every test signs in through the
// real form, typing the credentials like a real user.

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

const STUDENT_PAGES = [
  ['Dashboard', 'My Dashboard'],
  ['Error Profile', 'Error Profile'],
  ['Patterns & Trends', 'Patterns & Trends'],
  ['Fix Plan', 'Fix Plan'],
  ['Compare', 'Compare'],
  ['Simulation', 'Simulation'],
  ['Audit Trail', 'Audit Trail'],
  ['AI Solver', 'AI Question Solver'],
  ['AI Tutor', 'Personal AI Tutor'],
  ['Study Planner', 'AI Study Planner']
];

const TEACHER_PAGES = [
  ['Dashboard', 'Teacher Dashboard'],
  ['Class Overview', 'Dashboard'],
  ['My Students', 'My Students'],
  ['Tests & Assignments', 'Tests & Assignments'],
  ['Class Analytics', 'Class Analytics'],
  ['Student Report', 'Student Report'],
  ['Error Profile', 'Error Profile'],
  ['Patterns & Trends', 'Patterns & Trends'],
  ['Fix Plan', 'Fix Plan'],
  ['Compare', 'Compare'],
  ['Simulation', 'Simulation'],
  ['Audit Trail', 'Audit Trail'],
  ['AI Solver', 'AI Question Solver'],
  ['AI Tutor', 'Personal AI Tutor'],
  ['Study Planner', 'AI Study Planner']
];

const PARENT_PAGES = [
  ['Dashboard', 'Parent Dashboard'],
  ['Error Profile', 'Error Profile'],
  ['Patterns & Trends', 'Patterns & Trends'],
  ['Fix Plan', 'Fix Plan'],
  ['AI Solver', 'AI Question Solver'],
  ['AI Tutor', 'Personal AI Tutor'],
  ['Study Planner', 'AI Study Planner']
];

// Every other student in the seeded class — none of these names may
// appear on a student or parent dashboard.
const OTHER_STUDENTS = [
  'Diya Patel',
  'Kabir Singh',
  'Ananya Iyer',
  'Rohan Mehta',
  'Meera Nair',
  'Arjun Reddy',
  'Sara Khan'
];

test.describe('Elite Force — roles (demo mode)', () => {
  test('demo student login reaches My Dashboard with only Aarav', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await expect(page.getByText('Aarav Sharma')).toBeVisible();
    await expect(page.getByText('73 marks lost in total')).toBeVisible();
    await expect(page.getByText('Signed in as 123456789')).toBeVisible();
    for (const name of OTHER_STUDENTS) {
      await expect(page.getByText(name)).toHaveCount(0);
    }
  });

  test('demo teacher login reaches Teacher Dashboard with all assigned students', async ({
    page
  }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'teacher', '0000');
    await expect(page.getByRole('heading', { name: 'Teacher Dashboard' })).toBeVisible();
    await expect(page.getByText('8 assigned students')).toBeVisible();
    // '165 mistakes' also appears in the sidebar demo-data note.
    await expect(page.getByText('165 mistakes').first()).toBeVisible();
    await expect(page.getByText('Signed in as teacher')).toBeVisible();
    for (const name of ['Aarav Sharma', 'Diya Patel', 'Kabir Singh', 'Sara Khan']) {
      await expect(page.getByText(name).first()).toBeVisible();
    }
  });

  test('demo parent login reaches Parent Dashboard with only Aarav', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'parent', '0000');
    await expect(page.getByRole('heading', { name: 'Parent Dashboard' })).toBeVisible();
    await expect(page.getByText("Aarav Sharma's progress")).toBeVisible();
    await expect(page.getByText('73 marks lost in total')).toBeVisible();
    await expect(page.getByText('Signed in as parent')).toBeVisible();
    for (const name of OTHER_STUDENTS) {
      await expect(page.getByText(name)).toHaveCount(0);
    }
  });

  test('logout returns to the gate for each role', async ({ page }) => {
    for (const [username, heading] of [
      ['123456789', 'My Dashboard'],
      ['teacher', 'Teacher Dashboard'],
      ['parent', 'Parent Dashboard']
    ]) {
      await page.goto('/#/dashboard');
      await signInAsDemo(page, username, '0000');
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await signOut(page);
      await expect(page.getByRole('heading', { name: heading })).toHaveCount(0);
    }
  });

  test('class overview is blocked for a signed-in student', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await page.goto('/#/class');
    await expect(page.getByText('Teacher-only page')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(0);
    // The class totals must not leak through the block.
    await expect(page.getByText('165', { exact: true })).toHaveCount(0);
  });

  test('parent dashboard never shows another child', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'parent', '0000');
    await expect(page.getByRole('heading', { name: 'Parent Dashboard' })).toBeVisible();
    for (const name of OTHER_STUDENTS) {
      await expect(page.getByText(name)).toHaveCount(0);
    }
    // The parent sidebar has no class-wide pages to leak through.
    await expect(page.getByRole('link', { name: 'Compare' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Simulation' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Class Overview' })).toHaveCount(0);
  });

  test('teacher feedback for Aarav reaches the student and parent dashboards', async ({ page }) => {
    const body =
      'E2E: Aarav, re-check every sign before submitting — the last step is where the marks go.';
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'teacher', '0000');
    await expect(page.getByRole('heading', { name: 'Teacher Dashboard' })).toBeVisible();

    // The composer defaults to the first assigned student (Aarav, S01).
    await page.getByLabel('Feedback').fill(body);
    await page.getByRole('button', { name: 'Send feedback' }).click();
    await expect(page.getByText('Feedback sent to Aarav Sharma.')).toBeVisible();
    await expect(page.getByText(body).first()).toBeVisible();

    // Sign out, back in as the demo student (Aarav): the note is there.
    await signOut(page);
    await page.goto('/#/dashboard');
    await signInAsDemo(page, '123456789', '0000');
    await expect(page.getByRole('heading', { name: 'My Dashboard' })).toBeVisible();
    await expect(page.getByText(body)).toBeVisible();

    // Sign out, back in as the demo parent (linked to Aarav): also there.
    await signOut(page);
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'parent', '0000');
    await expect(page.getByRole('heading', { name: 'Parent Dashboard' })).toBeVisible();
    await expect(page.getByText(body)).toBeVisible();
  });

  test('each role can reach every page in its sidebar', async ({ page }) => {
    for (const [username, heading, pages] of [
      ['123456789', 'My Dashboard', STUDENT_PAGES],
      ['teacher', 'Teacher Dashboard', TEACHER_PAGES],
      ['parent', 'Parent Dashboard', PARENT_PAGES]
    ]) {
      await page.goto('/#/dashboard');
      await signInAsDemo(page, username, '0000');
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      for (const [link, pageHeading] of pages) {
        await page.getByRole('link', { name: link }).first().click();
        await expect(page.getByRole('heading', { name: pageHeading }).first()).toBeVisible();
      }
      await signOut(page);
    }
  });

  test('permissive Gmail: any Gmail + any password signs in as a student', async ({ page }) => {
    await page.goto('/#/dashboard');
    // The Student tab is the default.
    await page.getByLabel('Gmail').fill('anyone@gmail.com');
    await page.getByLabel('Password', { exact: true }).fill('any-password');
    await page.getByRole('button', { name: 'Sign in with my Gmail' }).click();
    await expect(page.getByText('Signed in as anyone@gmail.com')).toBeVisible();
    // No registered student record is linked to a permissive sign-in,
    // so the dashboard says so honestly instead of showing a stranger.
    await expect(page.getByText('No student is linked to this account yet.')).toBeVisible();
  });

  test('permissive Gmail: malformed addresses are rejected with the @ error', async ({ page }) => {
    await page.goto('/#/dashboard');
    for (const bad of ['notanemail', '@gmail.com', 'name@']) {
      await page.getByLabel('Gmail').fill(bad);
      await page.getByLabel('Password', { exact: true }).fill('any-password');
      await page.getByRole('button', { name: 'Sign in with my Gmail' }).click();
      await expect(page.getByText('Enter a valid email address with @')).toBeVisible();
      await expect(page.getByText('sign in to continue')).toBeVisible();
    }
  });

  test('demo parent login does not restore a session on reload', async ({ page }) => {
    await page.goto('/#/dashboard');
    await signInAsDemo(page, 'parent', '0000');
    await expect(page.getByRole('heading', { name: 'Parent Dashboard' })).toBeVisible();
    await page.reload();
    await expect(page.getByText('sign in to continue')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Parent Dashboard' })).toHaveCount(0);
  });
});

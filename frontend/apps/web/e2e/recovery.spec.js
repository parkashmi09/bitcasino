import { expect, test } from '@playwright/test';

/**
 * Password recovery, as far as a browser can take it.
 *
 * The happy path needs the token from the emailed link, which only reaches the inbox (a mail
 * catcher fixture is not built). Backend coverage of the full flow lives in
 * `backend/services/user/src/modules/auth/__tests__`. Asserted here: routing, enumeration safety,
 * the token step, and the signed-in guard.
 */

test.describe('password recovery', () => {
  test('the login page links to a real screen, not back to itself', async ({ page }) => {
    /**
     * The regression this exists for, in one assertion.
     *
     * `/forgot-password` was `<Navigate to="/login" replace />`, so this link
     * returned the player to the panel they had just failed at. It looked
     * like a working link and the site had no account recovery at all.
     */
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();

    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  });


  test('asks for an address, then says a link is on its way', async ({ page }) => {
    await page.goto('/forgot-password');

    await page.getByLabel('Email').fill('demo_player01@demo.local');
    await page.getByRole('button', { name: 'Send link' }).click();

    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  });

  test('SAYS THE SAME THING FOR AN ADDRESS THAT HAS NO ACCOUNT', async ({ page }) => {
    /* The enumeration guard, from the outside: `POST /auth/forgot-password` answers the same
       either way, so the screen must too. Compared against the same rendered text, so a rewording
       cannot pass while reintroducing the leak. */
    const settleOn = async (email) => {
      await page.goto('/forgot-password');
      await page.getByLabel('Email').fill(email);
      await page.getByRole('button', { name: 'Send link' }).click();
      await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
      const body = await page.getByText(/reset link is on/).innerText();
      return body.replace(email, '<address>');
    };

    const known = await settleOn('demo_player01@demo.local');
    const unknown = await settleOn('definitely-nobody-here@example.invalid');

    expect(unknown).toBe(known);
  });

  test('the emailed link opens the new-password step and refuses a bad token', async ({ page }) => {
    await page.goto('/reset-password?token=not-a-real-token');

    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await page.getByLabel('New password').fill('a-brand-new-passphrase');
    await page.getByRole('button', { name: 'Change password' }).click();

    await expect(page.getByRole('heading', { name: 'Password changed' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send a new link' })).toBeVisible();
  });

  test('sends a signed-in player to the site rather than the reset form', async ({ page }) => {
    /* Behind `RedirectIfAuthenticated`, like the other two auth screens.
       Somebody already signed in who wants a new password wants
       `/profile/security`, which asks for the current one and needs no email
       round trip. */
    await page.goto('/login');
    await page.getByLabel('Username or Email').fill('demo_player01');
    await page.getByLabel('Password', { exact: true }).fill('Demo@12345');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.locator('button[aria-label^="Balance,"]')).toContainText(/\d/);

    await page.goto('/forgot-password');

    await expect(page.getByRole('heading', { name: 'Reset your password' })).toHaveCount(0);
  });
});

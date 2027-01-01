import { expect, test } from "@playwright/test";

for (const width of [320, 1440]) {
  test(`login errors retain entries, receive focus and allow retry (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let requests = 0;
    let release: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/auth/login", async (route) => {
      requests++;
      await pending;
      await route.fulfill({
        status: 401,
        json: { error: { message: "Invalid email or password." } },
      });
    });
    await page.goto("/photographer/login");
    await expect(page).toHaveTitle("Sign in · MJ Shoot_it");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-password-only");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect.poll(() => requests).toBe(1);
    const signingIn = page.getByRole("button", {
      name: "Signing in...",
      exact: true,
    });
    await expect(signingIn).toBeDisabled();
    await expect(signingIn).toHaveAttribute("aria-busy", "true");
    await page
      .locator("form")
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    expect(requests).toBe(1);
    release?.();
    const error = page.getByRole("alert");
    await expect(error).toHaveText("Invalid email or password.");
    await expect(error).toBeFocused();
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
      "owner@example.test",
    );
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue(
      "synthetic-password-only",
    );
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeEnabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("leaving a pending sign-in does not redirect the abandoned page", async ({
  page,
}) => {
  let release: (() => void) | undefined;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  await page.route("**/api/auth/login", async (route) => {
    started = true;
    await pending;
    await route
      .fulfill({
        json: {
          data: {
            authenticated: true,
            user: { userId: "owner", studioId: "studio" },
          },
        },
      })
      .catch(() => undefined);
  });
  await page.goto("/photographer/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("synthetic-password-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await page.getByRole("link", { name: "Back to home", exact: true }).click();
  release?.();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

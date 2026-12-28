import { expect, test } from "@playwright/test";

const token = "x".repeat(43);
for (const width of [320, 1440]) {
  test(`verified signup is clear, private and recoverable (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let completed = 0;
    await page.route("**/api/auth/account/inspect", (route) =>
      route.fulfill({
        json: {
          data: {
            email: "owner@example.test",
            state: "ready",
            purpose: "signup",
          },
        },
      }),
    );
    await page.route("**/api/auth/account/complete", (route) => {
      completed++;
      return route.fulfill({ status: 201, json: { data: { created: true } } });
    });
    await page.goto(`/photographer/setup#token=${token}`);
    await expect(page.getByLabel("Your name", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/photographer\/setup$/);
    await page.getByLabel("Your name", { exact: true }).fill("Synthetic owner");
    await page
      .getByLabel("Studio name", { exact: true })
      .fill("Synthetic studio");
    await page
      .getByLabel("New password", { exact: true })
      .fill("synthetic-password-one");
    await page
      .getByLabel("Confirm password", { exact: true })
      .fill("synthetic-password-two");
    await page.getByRole("button", { name: "Create private studio" }).click();
    await expect(page.getByText("Passwords do not match.")).toBeVisible();
    await expect(
      page.getByLabel("Confirm password", { exact: true }),
    ).toBeFocused();
    expect(completed).toBe(0);
    await page
      .getByLabel("Confirm password", { exact: true })
      .fill("synthetic-password-one");
    await page.getByRole("button", { name: "Create private studio" }).click();
    await expect(
      page.getByRole("heading", { name: "Your studio is ready" }),
    ).toBeFocused();
    expect(completed).toBe(1);
    expect(
      await page.evaluate(() =>
        JSON.stringify({ ...localStorage, ...sessionStorage }),
      ),
    ).not.toContain(token);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.getByRole("link", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("link", { name: "Forgot password?" }),
    ).toBeVisible();
  });
}
test("unconfigured email reports failure without claiming delivery and retains the email", async ({
  page,
}) => {
  await page.route("**/api/auth/password/request", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: {
          code: "SERVICE_UNAVAILABLE",
          message:
            "Account email delivery is unavailable. Please try later or contact the site operator.",
        },
      },
    }),
  );
  await page.goto("/photographer/recover");
  await page.getByLabel("Email address").fill("owner@example.test");
  await page.getByRole("button", { name: "Send recovery link" }).click();
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("alert")).toContainText(
    "delivery is unavailable",
  );
  await expect(page.getByLabel("Email address")).toHaveValue(
    "owner@example.test",
  );
  await expect(
    page.getByRole("heading", { name: "Check your email" }),
  ).toHaveCount(0);
});
test("reset success remains success when confirmation email fails; expired links offer recovery", async ({
  page,
}) => {
  await page.route("**/api/auth/account/inspect", (route) =>
    route.fulfill({
      json: {
        data: {
          email: "owner@example.test",
          state: "ready",
          purpose: "password_reset",
        },
      },
    }),
  );
  await page.route("**/api/auth/password/reset", (route) =>
    route.fulfill({
      json: { data: { changed: true, notificationSent: false } },
    }),
  );
  await page.goto(`/photographer/reset-password#token=${token}`);
  await page
    .getByLabel("New password", { exact: true })
    .fill("synthetic-password-one");
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("synthetic-password-one");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(
    page.getByRole("heading", { name: "Password updated" }),
  ).toBeFocused();
  await expect(
    page.getByText(
      "Your password changed successfully, but the confirmation email could not be sent.",
    ),
  ).toBeVisible();
  await page.goto("/photographer/reset-password");
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(
    page.getByRole("link", { name: "Request a new link" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save new password" }),
  ).toHaveCount(0);
});

for (const width of [320, 1440]) {
  test(`signup is discoverable from the homepage and confirms the next step (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let requests = 0;
    await page.route("**/api/auth/account/request", async (route) => {
      requests++;
      await route.fulfill({ status: 202, json: { data: { accepted: true } } });
    });
    await page.goto("/");
    await expect(
      page.getByRole("link", { name: "Studio sign in", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Create account", exact: true })
      .click();
    await expect(page).toHaveURL(/\/photographer\/create-account$/);
    await page
      .getByRole("link", { name: "Back to sign in", exact: true })
      .click();
    const createAccount = page.getByRole("link", {
      name: "Create account",
      exact: true,
    });
    await expect(createAccount).toBeVisible();
    await createAccount.click();
    await expect(page).toHaveURL(/\/photographer\/create-account$/);
    await expect(
      page.getByText("Step 1 of 2 · Apply", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "I was already approved", exact: true })
      .click();
    await expect(
      page.getByText("Step 1 of 2 · Verify your email", { exact: true }),
    ).toBeVisible();
    await page.getByLabel("Email address").fill("synthetic-owner@example.test");
    await page
      .getByRole("button", { name: "Send verification link", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Check your email", exact: true }),
    ).toBeFocused();
    await expect(
      page.getByText(/No studio is created until you finish/),
    ).toBeVisible();
    await expect(page.getByText(/If this address has no account/)).toHaveCount(
      0,
    );
    expect(requests).toBe(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("common signup addresses open the same private-studio onboarding", async ({
  page,
}) => {
  for (const path of ["/signup", "/photographer/signup"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/photographer\/create-account$/);
    await expect(
      page.getByRole("heading", {
        name: "Apply to create your private studio",
        exact: true,
      }),
    ).toBeVisible();
  }
});

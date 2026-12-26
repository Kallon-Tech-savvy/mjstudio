import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const application = (over: Record<string, unknown> = {}) => ({
  id: "11111111-1111-4111-8111-111111111111",
  email: "ama@example.test",
  displayName: "Ama",
  studioName: "Ama Studio",
  about: "Weddings",
  status: "pending",
  source: "application",
  decidedBy: null,
  decidedAt: null,
  createdAt: "2026-12-20T10:00:00Z",
  ...over,
});

for (const width of [320, 1440]) {
  test(`a new studio applies and is told it will hear back (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let body: Record<string, string> | null = null;
    await page.route("**/api/auth/signup/apply", (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ status: 202, json: { data: { accepted: true } } });
    });
    await page.goto("/photographer/create-account");
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
    await page.getByLabel("Email address").fill("Ama@Example.test");
    await page.getByLabel("Your name", { exact: true }).fill("Ama");
    await page.getByLabel("Studio name", { exact: true }).fill("Ama Studio");
    await page.getByLabel(/What do you photograph/).fill("Weddings");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Check your email", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/We will email/)).toBeVisible();
    await expect(page.getByText(/No studio is created/)).toBeVisible();
    expect(body).toMatchObject({
      studioName: "Ama Studio",
      displayName: "Ama",
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

async function admin(page: Page, isPlatformAdmin: boolean) {
  const decisions: string[] = [];
  let status = "pending";
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        data: {
          authenticated: true,
          isPlatformAdmin,
          user: {
            userId: "u",
            email: "me@example.test",
            displayName: "Me",
            studioId: "s",
            role: "owner",
          },
          studios: [],
          selectionRequired: false,
        },
      },
    }),
  );
  await page.route("**/api/studio/summary", (route) =>
    route.fulfill({ json: { data: { studioId: "s", name: "Studio" } } }),
  );
  await page.route("**/api/admin/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/signup-applications"))
      return route.fulfill({
        json: {
          data: {
            applications: status === "pending" ? [application()] : [],
          },
        },
      });
    if (url.pathname.endsWith("/studios"))
      return route.fulfill({
        json: {
          data: {
            studios: [
              {
                id: "22222222-2222-4222-8222-222222222222",
                name: "Old Studio",
                status: "active",
                createdAt: "2026-01-01T00:00:00Z",
                members: 2,
              },
            ],
          },
        },
      });
    decisions.push(`${route.request().method()} ${url.pathname}`);
    status = "approved";
    return route.fulfill({
      json: { data: { emailSent: true, application: application() } },
    });
  });
  return decisions;
}

test("an operator approves an application and suspends a studio", async ({
  page,
}) => {
  const decisions = await admin(page, true);
  await page.goto("/photographer/admin/applications");
  await expect(
    page.getByRole("heading", { name: "Studio applications" }),
  ).toBeVisible();
  await expect(page.getByText("Ama Studio")).toBeVisible();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(results.violations).toEqual([]);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Approved. Link sent.")).toBeVisible();
  await page.getByRole("button", { name: "Suspend", exact: true }).click();
  await expect(page.getByText("Studio suspended.")).toBeVisible();
  expect(decisions).toEqual([
    expect.stringMatching(/POST .*\/signup-applications\/.*\/approve$/),
    expect.stringMatching(/POST .*\/studios\/.*\/suspend$/),
  ]);
});

test("anyone who is not an operator sees no applications", async ({ page }) => {
  let listed = 0;
  await admin(page, false);
  await page.route("**/api/admin/signup-applications*", (route) => {
    listed++;
    return route.fulfill({ status: 403, json: { error: { message: "no" } } });
  });
  await page.goto("/photographer/admin/applications");
  await expect(
    page.getByRole("heading", { name: "Platform operators only" }),
  ).toBeVisible();
  await expect(page.getByText("Ama Studio")).toHaveCount(0);
  expect(listed).toBe(0);
});

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

async function studio(page: Page, role = "owner") {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const send = (data: unknown, meta?: unknown) =>
      route.fulfill({ json: { data, meta } });
    if (path === "/api/auth/me")
      return send({
        authenticated: true,
        user: {
          userId: "u1",
          studioId: "s1",
          role,
          email: "alhaji@example.test",
          displayName: "Alhaji Kallon",
        },
        studios: [{ studioId: "s1", name: "MJ Studio", role }],
        selectionRequired: false,
      });
    if (path === "/api/clients") return send([], { total: 0 });
    if (path === "/api/galleries")
      return send(
        [
          {
            id: "g1",
            clientId: "c1",
            name: "Wedding",
            clientName: "Ama",
            publicationStatus: "published",
            workflowStatus: "delivered",
            deliveredAt: "2026-12-01T10:00:00Z",
            selectionStatus: "submitted",
            selectedCount: 12,
            createdAt: "2026-11-01T10:00:00Z",
          },
          {
            id: "g2",
            clientId: "c1",
            name: "Baby shoot",
            clientName: "Ama",
            publicationStatus: "unpublished",
            workflowStatus: "draft",
            deliveredAt: null,
          },
        ],
        { total: 2 },
      );
    return route.fulfill({ status: 404, json: { error: { message: "no" } } });
  });
}

test("gallery cards show delivered work distinctly and drafts say what to do next", async ({
  page,
}) => {
  await studio(page);
  await page.goto("/photographer/galleries");
  const wedding = page.getByRole("link", { name: /Wedding/ });
  await expect(wedding).toContainText("Delivered");
  await expect(wedding).toContainText("View delivery");
  await expect(wedding).not.toContainText("Selection received");
  await expect(page.getByRole("link", { name: /Baby shoot/ })).toContainText(
    "Continue setup",
  );
});

test("the account menu leads to a profile that explains the role", async ({
  page,
}) => {
  await studio(page, "photographer");
  await page.goto("/photographer/galleries");
  await page.getByRole("button", { name: /Alhaji Kallon/ }).click();
  await page.getByRole("menuitem", { name: "Your profile" }).click();
  await expect(page).toHaveURL(/\/photographer\/profile$/);
  await expect(
    page.getByRole("heading", { name: "Alhaji Kallon", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("alhaji@example.test").first()).toBeVisible();
  await expect(page.getByText("Workspace:")).toContainText("MJ Studio");
  const list = page.locator(".permission-list");
  await expect(list).toContainText(
    "Upload & review shared galleries (When shared)",
  );
  await expect(list).toContainText(
    "Invite & manage studio team (not for your role)",
  );
});

for (const width of [320, 1440]) {
  test(`the profile page has no WCAG A/AA violations and does not overflow (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await studio(page);
    await page.goto("/photographer/profile");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target.join(" ")),
      })),
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("you can change your display name and nothing else", async ({ page }) => {
  await studio(page);
  const patches: unknown[] = [];
  await page.route("**/api/auth/me", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const body = route.request().postDataJSON();
    patches.push(body);
    return route.fulfill({ json: { data: { displayName: body.displayName } } });
  });
  await page.goto("/photographer/profile");
  const save = page.getByRole("button", { name: "Save name" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Display name").fill("  Alhaji C M Kallon ");
  await save.click();
  await expect(page.getByText("Name updated.")).toBeVisible();
  expect(patches).toEqual([{ displayName: "Alhaji C M Kallon" }]);
  await expect(
    page.getByRole("heading", { name: "Alhaji C M Kallon", level: 1 }),
  ).toBeVisible();
  await expect(save).toBeDisabled();
});

test("a rejected name shows the error and keeps what was typed", async ({
  page,
}) => {
  await studio(page);
  await page.route("**/api/auth/me", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    return route.fulfill({
      status: 422,
      json: {
        error: { code: "INVALID_DISPLAY_NAME", message: "Name is too long." },
      },
    });
  });
  await page.goto("/photographer/profile");
  await page.getByLabel("Display name").fill("New name");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("Name is too long.");
  await expect(page.getByLabel("Display name")).toHaveValue("New name");
});

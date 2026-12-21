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
    if (path === "/api/studio")
      return send({ studioId: "s1", name: "MJ Studio" });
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
  const workspaceNavigation = page.getByRole("navigation", {
    name: "Studio workspace navigation",
  });
  await expect(
    workspaceNavigation.getByRole("link", { name: "Settings" }),
  ).toHaveCount(0);
  await expect(
    workspaceNavigation.getByRole("link", { name: "Projects" }),
  ).toHaveCount(0);
  await expect(
    workspaceNavigation.getByRole("link", { name: "Inquiries" }),
  ).toHaveCount(0);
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

test("changing your email asks for your password and says the link goes to the new address", async ({
  page,
}) => {
  await studio(page);
  const posts: unknown[] = [];
  await page.route("**/api/auth/email/change", async (route) => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({ status: 202, json: { data: { accepted: true } } });
  });
  await page.goto("/photographer/profile");
  const send = page.getByRole("button", { name: "Send confirmation link" });
  await expect(send).toBeDisabled();
  await page.getByLabel("New email address").fill("new@example.test");
  await page.getByLabel("Current password").fill("synthetic-password");
  await send.click();
  await expect(
    page.getByText(/we sent a confirmation link there/),
  ).toBeVisible();
  expect(posts).toEqual([
    { newEmail: "new@example.test", password: "synthetic-password" },
  ]);
  await expect(page.getByLabel("Current password")).toHaveValue("");
});

test("a wrong password is reported and nothing is claimed as sent", async ({
  page,
}) => {
  await studio(page);
  await page.route("**/api/auth/email/change", (route) =>
    route.fulfill({
      status: 401,
      json: {
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Your password is incorrect.",
        },
      },
    }),
  );
  await page.goto("/photographer/profile");
  await page.getByLabel("New email address").fill("new@example.test");
  await page.getByLabel("Current password").fill("nope");
  await page.getByRole("button", { name: "Send confirmation link" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Your password is incorrect.",
  );
  await expect(page.getByText(/we sent a confirmation link/)).toHaveCount(0);
});

const token = "T".repeat(43);

test("the confirmation link changes nothing until the button is pressed, then confirms", async ({
  page,
}) => {
  const posts: unknown[] = [];
  await page.route("**/api/auth/email/confirm", async (route) => {
    posts.push(route.request().postDataJSON());
    return route.fulfill({
      json: { data: { changed: true, email: "new@example.test" } },
    });
  });
  await page.goto(`/photographer/confirm-email#token=${token}`);
  expect(posts).toEqual([]);
  await page.getByRole("button", { name: "Confirm new email" }).click();
  await expect(
    page.getByText(/You now sign in with new@example.test/),
  ).toBeVisible();
  expect(posts).toEqual([{ token }]);
  expect(new URL(page.url()).hash).toBe("");
});

test("opening the link while signed out explains what to do and keeps the link", async ({
  page,
}) => {
  await page.route("**/api/auth/email/confirm", (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: "UNAUTHORIZED", message: "Sign in required." } },
    }),
  );
  await page.goto(`/photographer/confirm-email#token=${token}`);
  await page.getByRole("button", { name: "Confirm new email" }).click();
  await expect(page.getByRole("alert")).toContainText("Sign in first");
  expect(new URL(page.url()).hash).toContain("token=");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});

for (const width of [320, 1440]) {
  test(`the confirm page has no WCAG A/AA violations (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/photographer/confirm-email#token=${token}`);
    await expect(
      page.getByRole("button", { name: "Confirm new email" }),
    ).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
}

for (const width of [320, 1280]) {
  test(`the account menu groups identity, destinations and log out without overflow or violations (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await studio(page);
    await page.goto("/photographer/galleries");
    const chevron = page.locator(".studio-user-trigger-chevron");
    await expect(chevron).toHaveCSS("color", "rgb(34, 34, 34)");
    await expect(chevron).toHaveCSS("transition-property", "color, transform");
    await page.getByRole("button", { name: /Alhaji Kallon/ }).click();
    const menu = page.getByRole("menu", { name: "Account and role menu" });
    const card = menu.locator(".studio-user-card");
    await expect(card).toContainText("Alhaji Kallon");
    await expect(card).toContainText("alhaji@example.test");
    await expect(card).toContainText("Owner");
    await expect(card).toContainText("MJ Studio");
    // The long role description lives on the profile page, not in the menu.
    await expect(menu).not.toContainText("Full control over");
    const items = menu.getByRole("menuitem");
    await expect(items).toHaveCount(6);
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(
      menu.getByRole("menuitem", { name: "Settings & role permissions" }),
    ).toBeFocused();
    await expect(
      menu.getByRole("menuitem", { name: "Settings & role permissions" }),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "Projects" }),
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: "Inquiries" }),
    ).toBeVisible();
    for (const item of await items.all()) {
      const box = await item.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const menuBox = await menu.boundingBox();
    expect(menuBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((menuBox?.x ?? 0) + (menuBox?.width ?? 0)).toBeLessThanOrEqual(
      width,
    );
    await expect(chevron).toHaveCSS("color", "rgb(215, 4, 102)");
    await expect(chevron).toHaveCSS("transform", "matrix(-1, 0, 0, -1, 0, 0)");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Alhaji Kallon/ }),
    ).toBeFocused();
    await page.getByRole("button", { name: /Alhaji Kallon/ }).click();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

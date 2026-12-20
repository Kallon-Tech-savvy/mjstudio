import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

async function settings(
  page: Page,
  role: "owner" | "admin",
  failFirst = false,
) {
  const calls: unknown[] = [];
  let failed = failFirst;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return ok({
        authenticated: true,
        selectionRequired: false,
        user: {
          userId: "u1",
          email: "me@example.test",
          displayName: "Me",
          studioId: "s1",
          role,
        },
      });
    if (path === "/api/studio")
      return ok({
        studioId: "s1",
        name: "Aya Studio",
        defaultSelectionEnabled: true,
        defaultDownloadsEnabled: false,
        defaultLinkExpiryDays: null,
        defaultContactCountryCode: "+232",
      });
    if (path === "/api/studio/access/revoke-all") {
      calls.push(request.postDataJSON());
      if (failed) {
        failed = false;
        return route.fulfill({
          status: 500,
          json: { error: { message: "Something went wrong." } },
        });
      }
      return ok({ revokedLinks: 3 });
    }
    return route.fulfill({ status: 404, json: { error: { message: "no" } } });
  });
  await page.goto("/photographer/settings");
  return calls;
}

test("the owner can turn off every client link after confirming", async ({
  page,
}) => {
  const calls = await settings(page, "owner", true);
  await page.getByRole("button", { name: "Turn off all client links" }).click();
  // Nothing is sent until the owner confirms.
  expect(calls).toEqual([]);
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(calls).toEqual([]);
  await page.getByRole("button", { name: "Turn off all client links" }).click();
  await page.getByRole("button", { name: "Yes, turn off all links" }).click();
  await expect(page.getByRole("alert")).toContainText("Something went wrong.");
  await page.getByRole("button", { name: "Yes, turn off all links" }).click();
  await expect(page.getByText("Turned off 3 client links.")).toBeVisible();
  expect(calls).toEqual([{ confirm: "revoke-all" }, { confirm: "revoke-all" }]);
});

test("admins do not get the turn-off-everything control", async ({ page }) => {
  await settings(page, "admin");
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Turn off all client links" }),
  ).toHaveCount(0);
});

for (const width of [320, 1280]) {
  test(`the turn-off control fits and is accessible (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await settings(page, "owner");
    await page
      .getByRole("button", { name: "Turn off all client links" })
      .click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

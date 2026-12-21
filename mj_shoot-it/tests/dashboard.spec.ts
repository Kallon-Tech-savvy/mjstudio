import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

async function studio(page: Page) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const send = (data: unknown, meta?: unknown) =>
      route.fulfill({ json: { data, meta } });
    if (path === "/api/auth/me")
      return send({
        authenticated: true,
        user: {
          userId: "u1",
          studioId: "s1",
          role: "owner",
          email: "alhaji@example.test",
          displayName: "Alhaji Kallon",
        },
        studios: [{ studioId: "s1", name: "MJ Studio", role: "owner" }],
        selectionRequired: false,
      });
    if (path === "/api/studio")
      return send({ studioId: "s1", name: "MJ Studio" });
    if (path === "/api/clients")
      return send([{ id: "c1", name: "Ama Bangura" }], { total: 37 });
    if (path === "/api/galleries")
      return send(
        [
          {
            id: "g1",
            clientId: "c1",
            name: "Wedding",
            publicationStatus: "published",
            createdAt: "2026-11-01T10:00:00Z",
            deliveredAt: null,
          },
          {
            id: "g2",
            clientId: "c1",
            name: "Baby shoot",
            publicationStatus: "unpublished",
            createdAt: "2026-12-01T10:00:00Z",
            deliveredAt: null,
          },
          {
            id: "g3",
            clientId: "c1",
            name: "Wedding",
            clientName: "Ama Bangura",
            publicationStatus: "published",
            selectionStatus: "submitted",
            selectedCount: 12,
            createdAt: "2026-12-02T10:00:00Z",
            deliveredAt: null,
          },
        ],
        { total: 15 },
      );
    return send([]);
  });
}

for (const width of [320, 1280]) {
  test(`the dashboard greets the owner, counts the whole studio and links to it (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await studio(page);
    await page.goto("/photographer/dashboard");
    await expect(
      page.getByRole("heading", { name: "Welcome back, Alhaji", level: 1 }),
    ).toBeVisible();
    // Counts are the server totals, not the 10 rows a page holds.
    const clients = page.getByRole("link", { name: /Clients\s*37/ });
    await expect(clients).toHaveAttribute("href", "/photographer/clients");
    await expect(
      page.getByRole("link", { name: /Galleries\s*15/ }),
    ).toBeVisible();
    // Status uses plain words, never a raw API value.
    await expect(page.getByText("Published", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({ hasText: "Baby shoot" }),
    ).toContainText("Draft");
    await expect(
      page.getByRole("heading", { name: "Next task", level: 2 }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: "Review selection for Ama Bangura",
      }),
    ).toHaveAttribute("href", "/photographer/galleries/g3");
    await expect(page.getByText("unpublished")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

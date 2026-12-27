import { expect, type Page, test } from "@playwright/test";

async function workspace(page: Page, allowed: boolean) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, json: { data } });
    if (path === "/api/auth/me")
      return ok({
        authenticated: true,
        selectionRequired: false,
        studios: [],
        user: { userId: "u1", studioId: "s1" },
      });
    if (path === "/api/galleries/history-gallery/access/downloads") {
      if (!allowed)
        return route.fulfill({
          status: 403,
          json: { error: { code: "FORBIDDEN", message: "no" } },
        });
      return ok({
        totalDownloads: 14,
        distinctPhotos: 12,
        downloadsLast24Hours: 3,
        lastDownloadedAt: "2026-12-08T11:00:00Z",
        photoCount: 48,
      });
    }
    if (path === "/api/galleries/history-gallery/access/history") {
      if (!allowed)
        return route.fulfill({
          status: 403,
          json: { error: { code: "FORBIDDEN", message: "no" } },
        });
      return ok([
        {
          id: "e3",
          eventType: "client_invitation_sent",
          occurredAt: "2026-12-08T10:03:00Z",
          actorName: "Olivia Owner",
          subjectName: null,
          subjectEmail: "client@example.test",
          role: null,
          details: {},
        },
        {
          id: "e2",
          eventType: "client_access_replaced",
          occurredAt: "2026-12-08T10:02:00Z",
          actorName: "Olivia Owner",
          subjectName: null,
          subjectEmail: null,
          role: null,
          details: {
            permission: "view_download",
            oldPermission: "view",
            newPermission: "view_download",
          },
        },
        {
          id: "e1",
          eventType: "client_access_expired",
          occurredAt: "2026-12-08T10:01:00Z",
          actorName: null,
          subjectName: null,
          subjectEmail: null,
          role: null,
          details: {},
        },
        {
          id: "e0",
          eventType: "gallery_shared",
          occurredAt: "2026-12-08T10:00:00Z",
          actorName: "Olivia Owner",
          subjectName: "Eddie Editor",
          subjectEmail: null,
          role: "collaborator",
          details: {},
        },
      ]);
    }
    if (path.endsWith("/access"))
      return ok([
        { id: "a1", expiresAt: null, revokedAt: null, permission: "view" },
      ]);
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (path === "/api/galleries/history-gallery")
      return ok({
        id: "history-gallery",
        clientId: "c",
        name: "History gallery",
        publicationStatus: "published",
        workflowStatus: "reviewing",
      });
    return ok([]);
  });
  await page.goto("/photographer/galleries/history-gallery");
}

for (const width of [320, 1440]) {
  test(`the owner reads who changed access in plain sentences (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await workspace(page, true);
    await page.getByRole("link", { name: "View access history" }).click();
    await expect(page).toHaveURL(/\/access-history$/);
    const history = page.getByRole("region", { name: "Who changed access" });
    await expect(history).toBeVisible();
    await expect(
      history.getByText(
        "Olivia Owner emailed the client invitation to client@example.test.",
      ),
    ).toBeVisible();
    await expect(
      history.getByText(
        "Olivia Owner replaced the client link and PIN, changing permission from view only to view and download. The old link stopped working.",
      ),
    ).toBeVisible();
    await expect(history.getByText("The client link expired.")).toBeVisible();
    await expect(history.getByTestId("download-summary")).toContainText(
      "The client has downloaded 12 of 48 photos. 3 downloads in the last 24 hours.",
    );
    await expect(
      history.getByText("Olivia Owner gave Eddie Editor access as an editor."),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("people who cannot manage access see no history", async ({ page }) => {
  await workspace(page, false);
  await expect(
    page.getByRole("heading", { name: "History gallery" }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Who changed access" }),
  ).toHaveCount(0);
});

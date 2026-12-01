import { expect, type Page, test } from "@playwright/test";

async function workspace(page: Page, state: string) {
  const published = !["empty", "processing", "draft"].includes(state);
  const submitted = ["selected", "prepared", "released"].includes(state);
  const ready = state === "prepared" || state === "released";
  const hasAccess = state !== "empty" && state !== "draft";
  const preview = {
    url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'/%3E",
    width: 80,
    height: 80,
  };
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const ok = (data: unknown, meta?: object) =>
      route.fulfill({ json: { data, ...(meta ? { meta } : {}) } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (path.endsWith("/access"))
      return ok(
        hasAccess
          ? [
              {
                id: "access",
                permission: "view_download",
                revokedAt: null,
                expiresAt: null,
              },
            ]
          : [],
      );
    if (path.endsWith("/photos")) {
      const count = state === "empty" || url.searchParams.get("q") ? 0 : 1;
      return ok(
        count
          ? [
              {
                id: "photo",
                filename: "portrait.jpg",
                status: state === "processing" ? "processing" : "active",
                position: 0,
              },
            ]
          : [],
        { total: count },
      );
    }
    if (path.endsWith("/selected-photos"))
      return ok(
        submitted
          ? [
              {
                photoId: "photo",
                position: 0,
                filename: "portrait.jpg",
                preview,
                reviewStatus: "approved",
              },
            ]
          : [],
      );
    if (path.endsWith("/feedback")) return ok([]);
    if (path.endsWith("/delivery"))
      return ok({
        id: "delivery",
        status: ready ? "ready" : "pending",
        canPrepare: submitted && !ready,
        approvedCount: submitted ? 1 : 0,
        totalSelectedCount: submitted ? 1 : 0,
        releasedAt: state === "released" ? "2026-12-01T00:00:00Z" : null,
        items: ready
          ? [
              {
                id: "item",
                photoId: "photo",
                position: 0,
                filename: "portrait.jpg",
                status: "ready",
              },
            ]
          : [],
      });
    return ok({
      id: "productivity",
      name: "Synthetic portrait session",
      clientId: "client",
      publicationStatus: published ? "published" : "unpublished",
      selectionStatus: submitted ? "submitted" : "draft",
      selectionEnabled: state !== "download-only",
      downloadsEnabled: true,
    });
  });
  await page.goto("/photographer/galleries/productivity");
  await expect(
    page.getByRole("heading", { name: "Synthetic portrait session" }),
  ).toBeVisible();
}

for (const width of [320, 1440]) {
  for (const [state, action, href] of [
    ["empty", "Photographs", "#photo-upload"],
    ["processing", "Check uploads", "#saved-photos"],
    ["draft", "Client access", "#client-access"],
    ["download-only", "Client feedback", "#client-feedback"],
    ["selected", "Review selection", "#client-selection"],
    ["prepared", "Release final set", "#final-delivery"],
    ["released", "Client feedback", "#client-feedback"],
  ]) {
    test(`one clear next task for ${state} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await workspace(page, state);
      const guidance = page.getByRole("navigation", { name: "Gallery setup" });
      const next = guidance.getByRole("link", {
        name: `Next: ${action}`,
        exact: true,
      });
      await expect(next).toHaveAttribute("href", href);
      await expect(guidance.locator(".primary-button")).toHaveCount(1);
      if (state === "processing") {
        await expect(
          page.getByRole("button", { name: "Publish for client review" }),
        ).toBeDisabled();
        await expect(
          guidance.getByRole("link", { name: "Photographs Next" }),
        ).toBeVisible();
      }
      if (state === "download-only") {
        await expect(page.locator("#final-delivery")).not.toHaveAttribute(
          "open",
          "",
        );
        await expect(guidance.locator("details")).not.toHaveAttribute(
          "open",
          "",
        );
        await expect(guidance).toContainText("a final set is optional");
      }
      if (state === "prepared") {
        await expect(
          page.getByRole("button", { name: "Release to client" }),
        ).toHaveClass(/primary-button/);
        await expect(
          page.getByRole("button", { name: "Prepare final photographs" }),
        ).toHaveClass(/secondary-button/);
      }
      if (state === "released")
        await expect(
          guidance.getByRole("heading", {
            name: "Final photographs delivered",
          }),
        ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (width === 1440 && state === "download-only") {
        await page.screenshot({
          path: "/tmp/mjstudio-productivity-workspace.png",
          fullPage: true,
        });
      }
      await next.click();
      await expect(page.locator(href)).toBeInViewport();
    });
  }
}

test("filtering to no results preserves the gallery setup count", async ({
  page,
}) => {
  await workspace(page, "draft");
  const guidance = page.getByRole("navigation", { name: "Gallery setup" });
  await page.getByText("Filter and sort photographs", { exact: true }).click();
  await page
    .getByLabel("Search photographs", { exact: true })
    .fill("missing-file");
  await page
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    page.getByText("No photographs match these filters.", { exact: false }),
  ).toBeVisible();
  await expect(
    guidance.getByRole("link", { name: "Next: Client access", exact: true }),
  ).toBeVisible();
  await expect(
    guidance.getByRole("link", { name: "Next: Photographs", exact: true }),
  ).toHaveCount(0);
});

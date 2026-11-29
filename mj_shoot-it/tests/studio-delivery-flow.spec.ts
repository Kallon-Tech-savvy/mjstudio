import { expect, type Page, test } from "@playwright/test";

async function studio(page: Page, failRefresh = false) {
  let approved = false,
    prepared = false,
    released = false,
    failed = false;
  const calls = { review: 0, release: 0 };
  const preview = {
    url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'/%3E",
    width: 80,
    height: 80,
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (path.endsWith("/review")) {
      approved = true;
      calls.review += 1;
      return ok({ photoId: "photo", status: "approved" });
    }
    if (path.endsWith("/delivery/prepare")) prepared = true;
    if (path.endsWith("/delivery/release")) {
      released = true;
      calls.release += 1;
    }
    if (path.includes("/delivery")) {
      if (approved && failRefresh && !failed && path.endsWith("/delivery")) {
        failed = true;
        return route.fulfill({
          status: 503,
          json: { error: { message: "Delivery status unavailable" } },
        });
      }
      return ok({
        id: "delivery",
        status: prepared ? "preparing" : "pending",
        canPrepare: approved && !released,
        approvedCount: approved ? 1 : 0,
        totalSelectedCount: 1,
        releasedAt: released ? "2026-11-01T00:00:00Z" : null,
        items: prepared
          ? [
              {
                id: "item",
                photoId: "photo",
                position: 0,
                filename: "synthetic-final.jpg",
                status: "ready",
              },
            ]
          : [],
      });
    }
    if (path.endsWith("/selected-photos"))
      return ok([
        {
          photoId: "photo",
          position: 0,
          filename: "synthetic-final.jpg",
          preview,
          reviewStatus: approved ? "approved" : "pending",
        },
      ]);
    if (path.endsWith("/photos"))
      return ok([
        {
          id: "photo",
          position: 0,
          filename: "synthetic-final.jpg",
          status: "active",
        },
      ]);
    if (path.endsWith("/access"))
      return ok([
        {
          id: "access",
          permission: "view_download",
          expiresAt: null,
          revokedAt: null,
        },
      ]);
    if (path.endsWith("/feedback")) return ok([]);
    return ok({
      id: "flow",
      name: "Synthetic portraits",
      publicationStatus: "published",
      selectionStatus: "submitted",
    });
  });
  await page.goto("/photographer/galleries/flow");
  return calls;
}

test("approval updates readiness and separates preparation from client release", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const calls = await studio(page);
  const delivery = page.getByRole("region", {
    name: "Final delivery",
    exact: true,
  });
  await expect(
    delivery.getByRole("button", { name: "Prepare final photographs" }),
  ).toBeDisabled();
  await expect(
    delivery.getByRole("button", { name: "Release to client" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Inspect photograph 1" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save review" }).click();
  await expect(
    dialog.getByText("Review saved. Delivery readiness refreshed."),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(delivery).toContainText("1 of 1 selected photographs approved");
  await delivery
    .getByRole("button", { name: "Prepare final photographs" })
    .click();
  await expect(
    delivery.getByRole("button", { name: "Release to client", exact: true }),
  ).toBeEnabled();
  await expect(delivery).toContainText("Prepared · not released");
  await expect(delivery.getByText("Ready for download")).toHaveCount(0);
  await delivery.screenshot({ path: "/tmp/mjstudio-studio-delivery.png" });
  await expect(delivery).toContainText(
    "View + download links allow downloading published, ready photographs immediately",
  );
  await delivery.getByRole("button", { name: "Release to client" }).click();
  await expect(delivery.getByText("Final photographs released")).toBeVisible();
  expect(calls).toEqual({ review: 1, release: 1 });
});

test("a saved review with failed readiness refresh offers a safe status retry", async ({
  page,
}) => {
  const calls = await studio(page, true);
  await page.getByRole("button", { name: "Inspect photograph 1" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save review" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Review saved, but delivery readiness could not be refreshed",
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const delivery = page.getByRole("region", {
    name: "Final delivery",
    exact: true,
  });
  await expect(
    delivery.getByRole("button", { name: "Prepare final photographs" }),
  ).toBeDisabled();
  await delivery.getByRole("button", { name: "Check delivery status" }).click();
  await expect(
    delivery.getByRole("button", { name: "Prepare final photographs" }),
  ).toBeEnabled();
  expect(calls.review).toBe(1);
});

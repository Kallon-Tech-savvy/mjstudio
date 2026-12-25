import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const thumb = {
  url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'/%3E",
  width: 80,
  height: 80,
};

test("client sees status on chosen photos once the selection is approved", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/selection"))
      return ok({
        id: "s",
        status: "submitted",
        approvedAt: "2026-12-25T00:00:00Z",
        items: [
          { photoId: "p0", selected: true },
          { photoId: "p1", selected: true },
        ],
      });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    if (path.endsWith("/photos"))
      return ok([
        {
          photoId: "p0",
          position: 0,
          recommended: false,
          thumbnail: thumb,
          reviewStatus: "approved",
        },
        {
          photoId: "p1",
          position: 1,
          recommended: false,
          thumbnail: thumb,
          reviewStatus: "needs_revision",
        },
      ]);
    return ok({
      id: "g",
      name: "Approved gallery",
      permission: "view",
      selectionEnabled: true,
    });
  });
  await page.goto("/client/gallery/g");
  await expect(page.getByText("Approved", { exact: true })).toBeVisible();
  await expect(page.getByText("Being revised")).toBeVisible();
  await expect(page.getByText("Awaiting approval")).toHaveCount(0);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

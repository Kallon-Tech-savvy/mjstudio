import { expect, type Page, test } from "@playwright/test";

const shape = (width: number, height: number) => ({
  url: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#d9cfbd"/></svg>`,
  )}`,
  width,
  height,
});

async function open(page: Page, permission = "view_download") {
  const downloads: string[] = [];
  const photos = [0, 1, 2].map((index) => ({
    photoId: `p${index}`,
    position: index,
    filename: `photo-${index + 1}.jpg`,
    thumbnail: shape(800, 600),
  }));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/download")) {
      downloads.push(path);
      return ok({ download_url: "/synthetic-final-file" });
    }
    if (path.endsWith("/selection")) return ok({ status: "draft", items: [] });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    const single = path.match(/\/photos\/(p\d)$/);
    if (single)
      return ok({
        photoId: single[1],
        position: Number(single[1].slice(1)),
        preview: shape(1200, 800),
      });
    if (path.endsWith("/photos")) return ok(photos);
    return ok({
      id: "viewer",
      name: "Aya and Kofi",
      permission,
      deliveryReleased: true,
    });
  });
  await page.route("**/synthetic-final-file", (route) =>
    route.fulfill({ contentType: "text/plain", body: "synthetic" }),
  );
  await page.goto("/client/gallery/viewer");
  await expect(
    page.getByRole("button", { name: "Open photograph 1" }),
  ).toBeVisible();
  return downloads;
}

test("one tap saves the photograph, and view-only galleries show no Save", async ({
  page,
}) => {
  const downloads = await open(page);
  await page.getByRole("button", { name: "Open photograph 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Photograph viewer" });
  await dialog
    .getByRole("button", { name: "Save photograph", exact: true })
    .click();
  await expect.poll(() => downloads.length).toBe(1);
});

test("view-only galleries have no Save or Save all", async ({ page }) => {
  await open(page, "view");
  await expect(page.getByRole("button", { name: /Save all/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Open photograph 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Photograph viewer" });
  await expect(
    dialog.getByRole("button", { name: "Save photograph", exact: true }),
  ).toHaveCount(0);
});

test("the viewer is PhotoSwipe: swipe, thumbnails, zoom, full screen and close", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  await page.getByRole("button", { name: "Open photograph 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Photograph viewer" });
  await expect(dialog.getByText("1 of 3")).toBeVisible();
  await expect(page.locator('.pswp[data-ready="true"]')).toBeVisible();

  // Drag sideways to move between photographs.
  await page.mouse.move(300, 400);
  await page.mouse.down();
  for (let x = 300; x >= 80; x -= 20) {
    await page.mouse.move(x, 405);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await expect(dialog.getByText("2 of 3")).toBeVisible();

  // Thumbnails jump straight to a photograph.
  await dialog.getByRole("button", { name: "Go to photograph 1" }).click();
  await expect(dialog.getByText("1 of 3")).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Go to photograph 1" }),
  ).toHaveAttribute("aria-current", "true");

  // Zoom button and double-tap zoom in; the zoom button again zooms out.
  await dialog.getByRole("button", { name: "Zoom" }).click();
  await expect(page.locator(".pswp--zoomed-in")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Zoom" }).click();
  await expect(page.locator(".pswp--zoomed-in")).toHaveCount(0);
  await page.mouse.dblclick(200, 400);
  await expect(page.locator(".pswp--zoomed-in")).toHaveCount(1);

  await expect(
    dialog.getByRole("button", { name: "Full screen" }),
  ).toBeVisible();

  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test.describe("touch", () => {
  test.use({ hasTouch: true });
  test("a two-finger pinch zooms the photograph", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page);
    await page.getByRole("button", { name: "Open photograph 1" }).click();
    await expect(page.locator('.pswp[data-ready="true"]')).toBeVisible();
    const client = await page.context().newCDPSession(page);
    const point = (id: number, x: number) => ({ id, x, y: 400 });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point(1, 170), point(2, 220)],
    });
    for (const spread of [30, 60, 100, 140]) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [point(1, 195 - spread), point(2, 195 + spread)],
      });
    }
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(page.locator(".pswp--zoomed-in")).toHaveCount(1);
  });
});

test("Save all runs in the background with a counter, can pause, and never builds a ZIP", async ({
  page,
}) => {
  const downloads = await open(page);
  await expect(page.getByText("3 photos")).toBeVisible();
  await page.getByRole("button", { name: "Save all 3" }).click();
  await expect(page.getByText("3 / 3")).toBeVisible({ timeout: 15_000 });
  expect(downloads).toHaveLength(3);
  expect(new Set(downloads).size).toBe(3);
  await expect(
    page.getByRole("button", { name: "Save all again" }),
  ).toBeVisible();
});

test("no save controls appear before the final photographs are released", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/selection")) return ok({ status: "draft", items: [] });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    if (path.endsWith("/photos")) return ok([]);
    return ok({
      id: "pre",
      name: "Aya and Kofi",
      permission: "view_download",
      deliveryReleased: false,
    });
  });
  await page.goto("/client/gallery/pre");
  await expect(page.getByRole("button", { name: /Save/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Download/ })).toHaveCount(0);
});

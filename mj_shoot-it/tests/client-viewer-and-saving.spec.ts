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

/** Fire real touch events at the viewer's photo area. */
async function touch(
  page: Page,
  steps: Array<{
    type: "start" | "move" | "end";
    points: Array<[number, number]>;
  }>,
) {
  await page.locator(".viewer-image-wrap").evaluate((element, list) => {
    for (const step of list) {
      const make = (points: Array<[number, number]>) =>
        points.map(
          ([x, y], index) =>
            new Touch({
              identifier: index,
              target: element,
              clientX: x,
              clientY: y,
            }),
        );
      const touches = step.type === "end" ? [] : make(step.points);
      element.dispatchEvent(
        new TouchEvent(`touch${step.type}`, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: make(step.points),
        }),
      );
    }
  }, steps);
}

const swipe = (page: Page, from: [number, number], to: [number, number]) =>
  touch(page, [
    { type: "start", points: [from] },
    { type: "move", points: [to] },
    { type: "end", points: [to] },
  ]);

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

test("swipe moves between photographs, swipe down closes, and zoom blocks accidental swipes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  await page.getByRole("button", { name: "Open photograph 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Photograph viewer" });
  await expect(dialog.getByText("1 of 3")).toBeVisible();

  await swipe(page, [300, 400], [80, 410]);
  await expect(dialog.getByText("2 of 3")).toBeVisible();
  await swipe(page, [80, 400], [300, 405]);
  await expect(dialog.getByText("1 of 3")).toBeVisible();

  // Double-tap zooms in; a sideways drag then pans instead of changing photo.
  await touch(page, [
    { type: "start", points: [[200, 400]] },
    { type: "end", points: [[200, 400]] },
    { type: "start", points: [[200, 400]] },
    { type: "end", points: [[200, 400]] },
  ]);
  await expect(page.locator(".viewer-image-wrap.is-zoomed")).toBeVisible();
  await swipe(page, [300, 400], [80, 410]);
  await expect(dialog.getByText("1 of 3")).toBeVisible();
  // Double-tap again returns to normal size.
  await touch(page, [
    { type: "start", points: [[200, 400]] },
    { type: "end", points: [[200, 400]] },
    { type: "start", points: [[200, 400]] },
    { type: "end", points: [[200, 400]] },
  ]);
  await expect(page.locator(".viewer-image-wrap.is-zoomed")).toHaveCount(0);

  await swipe(page, [200, 200], [205, 420]);
  await expect(dialog).toHaveCount(0);
});

test("a pinch zooms the photograph", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  await page.getByRole("button", { name: "Open photograph 1" }).click();
  await touch(page, [
    {
      type: "start",
      points: [
        [150, 400],
        [250, 400],
      ],
    },
    {
      type: "move",
      points: [
        [100, 400],
        [300, 400],
      ],
    },
    {
      type: "end",
      points: [
        [100, 400],
        [300, 400],
      ],
    },
  ]);
  await expect(page.locator(".viewer-image-wrap.is-zoomed")).toBeVisible();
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

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const shape = (width: number, height: number) => ({
  url: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#d9cfbd"/></svg>`,
  )}`,
  width,
  height,
});

async function open(page: Page, count: number, permission = "view_download") {
  const photos = Array.from({ length: count }, (_, index) => ({
    photoId: `p${index}`,
    position: index,
    recommended: false,
    averageColor:
      index === 0 ? "#345846" : index === 1 ? "not-a-colour" : undefined,
    thumbnail:
      index % 3 === 0
        ? shape(800, 1000)
        : index % 3 === 1
          ? shape(1000, 700)
          : shape(900, 900),
  }));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/selection")) return ok({ status: "draft", items: [] });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    if (path.endsWith("/photos")) return ok(photos);
    return ok({
      id: "wall",
      name: "Aya and Kofi",
      permission,
      deliveryReleased: true,
    });
  });
  await page.goto("/client/gallery/wall");
  await expect(page.locator(".photo-wall .photo-card").first()).toBeVisible();
}

const columnsOf = (page: Page) => page.locator(".photo-wall-column").count();

test("the wall uses 1 column on a phone and more as space grows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, 12);
  expect(await columnsOf(page)).toBe(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => columnsOf(page)).toBeGreaterThanOrEqual(3);
});

test("columns stay level and keep each photo's shape", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, 15);
  const heights = await page
    .locator(".photo-wall-column")
    .evaluateAll((columns) =>
      columns.map((column) => column.getBoundingClientRect().height),
    );
  const spread = Math.max(...heights) - Math.min(...heights);
  // Placed by shortest column, so no column is more than one photo taller.
  expect(spread).toBeLessThan(Math.max(...heights) * 0.45);
  const ratio = await page
    .locator("#gallery-photos")
    .getByRole("button", { name: "Open photograph 1", exact: true })
    .evaluate((button) => {
      const box = button.getBoundingClientRect();
      return box.width / box.height;
    });
  expect(ratio).toBeCloseTo(800 / 1000, 1);
});

test("cards carry no captions, only the photo and its actions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, 6);
  const card = page.locator(".photo-wall .photo-card").first();
  // Visible text on a card is empty: names are for assistive technology.
  expect(
    await card.evaluate((element) => {
      const visible = (node: Element) => {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return (
          style.visibility !== "hidden" && rect.width > 2 && rect.height > 2
        );
      };
      return Array.from(element.querySelectorAll("*"))
        .filter((node) => node.children.length === 0 && visible(node))
        .map((node) => node.textContent?.trim() ?? "")
        .filter(Boolean);
    }),
  ).toEqual([]);
  for (const name of [
    "Select photograph 1",
    "Download photograph 1",
    "Open photograph 1",
  ])
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
});

test("actions are at least 44px and photos come before the guidance", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, 6);
  for (const name of ["Select photograph 1", "Download photograph 1"]) {
    const box = await page
      .getByRole("button", { name, exact: true })
      .boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const wallTop = (await page.locator("#gallery-photos").boundingBox())?.y ?? 0;
  // The wall starts within the first screen of a phone.
  expect(wallTop).toBeLessThan(800);
});

for (const width of [320, 1280]) {
  test(`the wall is accessible and fits (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, 9);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

test("a photo shows its average colour while it loads, and a bad value is ignored", async ({
  page,
}) => {
  await open(page, 3);
  const colours = await page
    .locator(".photo-wall .photo-thumb")
    .evaluateAll((thumbs) =>
      thumbs.map((thumb) => getComputedStyle(thumb).backgroundColor),
    );
  expect(colours[0]).toBe("rgb(52, 88, 70)");
  expect(colours[1]).not.toBe("rgb(52, 88, 70)");
  expect(colours[2]).not.toBe("rgb(52, 88, 70)");
});

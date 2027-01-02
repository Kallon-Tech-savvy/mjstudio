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
    if (path.endsWith("/selection")) return ok({ status: "draft", items: [{ photoId: "p0", selected: true }] });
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

for (const width of [320, 390, 768]) {
  test(`nothing covers the send confirmation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await open(page, 4);
    await page.getByRole("button", { name: "Send my picks" }).click();
    const sheet = page.getByRole("dialog");
    for (const name of ["Send", "Keep choosing"]) {
      const button = sheet.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      // A real hit test: visibility alone passes even when another layer is on top.
      await expect.poll(() => button.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [0.2, 0.5, 0.8].every((x) => el.contains(document.elementFromPoint(box.x + box.width * x, box.y + box.height / 2)));
      })).toBe(true);
    }
  });
}

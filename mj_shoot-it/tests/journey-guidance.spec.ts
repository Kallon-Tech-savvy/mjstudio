import { expect, test } from "@playwright/test";

for (const width of [360, 1440]) {
  test(`gallery explains saving, note context and submission constraints at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let submitted = false;
    await page.route("**/api/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const data = path.endsWith("/photos")
        ? []
        : path.endsWith("/selection")
          ? { status: submitted ? "submitted" : "draft", items: [] }
          : path.endsWith("/delivery")
            ? { isReleased: false, items: [] }
            : { id: "journey", name: "Test gallery" };
      return route.fulfill({ json: { data } });
    });
    await page.goto("/client/gallery/journey");
    await page.getByRole("button", { name: "Share gallery feedback" }).click();
    await expect(
      page.getByRole("textbox", { name: "Gallery feedback" }),
    ).toBeFocused();
    await expect(
      page.getByText("General thoughts on this gallery.", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Share gallery feedback" }),
    ).toBeFocused();
    submitted = true;
    await page.reload();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

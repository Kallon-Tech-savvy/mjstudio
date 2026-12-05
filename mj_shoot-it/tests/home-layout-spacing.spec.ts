import { expect, test } from "@playwright/test";

for (const width of [360, 390, 768, 1440]) {
  test(`home composition keeps intentional spacing at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    await expect(page.locator(".home-hero")).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Your photos, ready to choose and keep.",
      }),
    ).toBeVisible();
    const layout = await page.evaluate(() => {
      const hero = document.querySelector(".home-hero");
      const steps = document.querySelector(".home-steps");
      if (!hero || !steps) throw new Error("Home sections are missing.");
      const heroStyle = getComputedStyle(hero);
      return {
        heroColumns: heroStyle.gridTemplateColumns.split(" ").length,
        heroGap: Number.parseFloat(heroStyle.columnGap),
        heroPaddingTop: Number.parseFloat(heroStyle.paddingTop),
        stepsPaddingTop: Number.parseFloat(getComputedStyle(steps).paddingTop),
        overflow: Array.from(document.querySelectorAll("body *"))
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              tag: element.tagName,
              className:
                typeof element.className === "string" ? element.className : "",
              left: Math.round(rect.left),
              right: Math.round(rect.right),
            };
          })
          .filter(
            (element) =>
              element.left < -1 || element.right > window.innerWidth + 1,
          ),
      };
    });

    expect(layout.heroColumns).toBe(width <= 860 ? 1 : 2);
    expect(layout.heroGap).toBeGreaterThanOrEqual(24);
    expect(layout.heroPaddingTop).toBeGreaterThanOrEqual(24);
    expect(layout.stepsPaddingTop).toBeGreaterThanOrEqual(32);
    expect(layout.overflow).toEqual([]);
  });
}
test("home guides clients first and supports keyboard navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await expect(
    page.getByRole("heading", {
      name: "Your photos, ready to choose and keep.",
    }),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  const skipLink = page.getByRole("link", { name: "Skip to content" });
  const main = page.getByRole("main");
  await page.keyboard.press("Tab");
  await expect(skipLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();

  await expect(
    page.getByRole("link", { name: "Open your gallery" }),
  ).toHaveAttribute("href", "/client/access");
  await expect(
    page.getByRole("link", { name: "Studio sign in" }),
  ).toBeVisible();
  await expect(page.getByRole("list").getByRole("listitem")).toHaveCount(3);
  await expect(
    page.getByRole("link", { name: "Create account" }),
  ).toBeVisible();

  const header = page.getByRole("navigation", { name: "Main navigation" });
  const headerLayout = await header.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      flexWrap: style.flexWrap,
      overflow: element.scrollWidth > element.clientWidth,
    };
  });
  expect(headerLayout.flexWrap).toBe("nowrap");
  expect(headerLayout.overflow).toBe(false);
});

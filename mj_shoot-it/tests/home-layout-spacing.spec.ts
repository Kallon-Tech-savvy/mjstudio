import { expect, test } from "@playwright/test";

for (const width of [390, 768, 1440]) {
  test(`home composition keeps intentional spacing at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const hero = page.locator(".atelier-hero");
    await expect(hero).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "The moment was yours. Keep the feeling.",
      }),
    ).toBeVisible();
    const layout = await page.evaluate(() => {
      const heroElement = document.querySelector(".atelier-hero");
      const experienceElement = document.querySelector(".atelier-experience");
      const steps = document.querySelector(".experience-steps");
      if (!heroElement || !experienceElement || !steps)
        throw new Error("Home composition elements are missing.");
      const heroStyle = getComputedStyle(heroElement);
      const experienceStyle = getComputedStyle(experienceElement);
      const heroRect = heroElement.getBoundingClientRect();
      const experienceRect = experienceElement.getBoundingClientRect();
      return {
        heroColumns: heroStyle.gridTemplateColumns.split(" ").length,
        heroGap: Number.parseFloat(heroStyle.gap),
        heroPaddingTop: Number.parseFloat(heroStyle.paddingTop),
        experiencePaddingTop: Number.parseFloat(experienceStyle.paddingTop),
        stepsMarginTop: Number.parseFloat(getComputedStyle(steps).marginTop),
        sectionGap: experienceRect.top - heroRect.bottom,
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

    expect(layout.heroColumns).toBe(width < 640 ? 1 : 2);
    expect(layout.heroGap).toBeGreaterThanOrEqual(width <= 900 ? 32 : 40);
    expect(layout.heroPaddingTop).toBeGreaterThanOrEqual(48);
    expect(layout.experiencePaddingTop).toBeGreaterThanOrEqual(56);
    expect(layout.stepsMarginTop).toBeGreaterThanOrEqual(40);
    expect(layout.sectionGap).toBe(0);
    expect(layout.overflow).toEqual([]);
  });
}

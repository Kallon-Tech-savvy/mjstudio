import { expect, test } from "@playwright/test";

for (const width of [320, 390, 768, 1440]) {
  for (const invitation of [false, true]) {
    test(`client access has a real content inset at ${width}px (${invitation ? "invitation" : "manual"})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(
        `/client/access${invitation ? "#secret=synthetic-access-key-for-spacing-only" : ""}`,
      );
      const panel = page.locator(".client-access-shell .auth-panel");
      const heading = page.getByRole("heading", {
        name: "Your gallery is just a step away.",
      });
      await expect(heading).toBeVisible();
      const spacing = await panel.evaluate((element) => {
        const header = element.querySelector(".panel-header");
        const form = element.querySelector("form");
        if (!header || !form)
          throw new Error("Client access layout is incomplete.");
        return {
          headerGap: Number.parseFloat(getComputedStyle(header).gap),
          formGap: Number.parseFloat(getComputedStyle(form).gap),
        };
      });
      expect(spacing.headerGap).toBeGreaterThanOrEqual(20);
      expect(spacing.formGap).toBeGreaterThanOrEqual(20);
      const inset = await panel.evaluate((element) => {
        const panelBounds = element.getBoundingClientRect();
        const headingBounds = element
          .querySelector("h1")
          ?.getBoundingClientRect();
        return {
          left: (headingBounds?.left ?? 0) - panelBounds.left,
          right: panelBounds.right - (headingBounds?.right ?? 0),
        };
      });
      expect(inset.left).toBeGreaterThanOrEqual(32);
      expect(inset.right).toBeGreaterThanOrEqual(32);
      const pin = page.getByRole("textbox", { name: "Six-digit gallery PIN" });
      expect(
        await pin.evaluate((element) =>
          Number.parseFloat(getComputedStyle(element).paddingLeft),
        ),
      ).toBeGreaterThanOrEqual(24);
      await pin.fill("123456");
      await expect(pin).toHaveValue("123456");
      await page
        .getByText("Need help with your invitation?", { exact: true })
        .click();
      await expect(
        page.getByText("You can also paste its access key.", { exact: false }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth + 1,
        ),
      ).toBe(true);
      const bounds = await panel.boundingBox();
      expect(bounds?.x).toBeGreaterThanOrEqual(0);
      expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(
        width,
      );
      if (!invitation) {
        await pin.fill("");
        await page
          .getByText("Need help with your invitation?", { exact: true })
          .click();
        await page.screenshot({
          path: `/tmp/mjstudio-client-access-inset-${width}.png`,
          fullPage: true,
        });
      }
    });
  }
}

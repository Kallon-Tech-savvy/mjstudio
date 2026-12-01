import { expect, test } from "@playwright/test";

for (const width of [320, 390, 768, 1440]) {
  for (const textSize of [16, 32]) {
    test(`client content stays inside its boundaries at ${width}px and ${textSize}px root text`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const name = `A day to remember · ${"UnbrokenGalleryName".repeat(8)}`;
      const filename = `${"unbroken-photo-filename".repeat(12)}.jpg`;
      const image = {
        url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='600'%3E%3Crect width='800' height='600' fill='%23e9e3d6'/%3E%3Ccircle cx='600' cy='160' r='60' fill='%23cc9b6c'/%3E%3Cpath d='M0 600L300 180L650 600' fill='%237b8a70'/%3E%3Cpath d='M300 600L650 260L800 600' fill='%234b6454'/%3E%3C/svg%3E",
        width: 800,
        height: 600,
      };
      let released = false;
      await page.route("**/api/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        const ok = (data: unknown) => route.fulfill({ json: { data } });
        if (path.endsWith("/feedback"))
          return route.fulfill({
            status: 503,
            json: {
              error: {
                message: `Please retry. ${"LongErrorReference".repeat(10)}`,
              },
            },
          });
        if (path.endsWith("/selection"))
          return ok({
            status: "draft",
            items: [{ photoId: "photo", selected: true }],
          });
        if (path.endsWith("/delivery"))
          return ok({
            isReleased: released,
            items: released
              ? [{ id: "item", photoId: "photo", position: 0, filename }]
              : [],
          });
        if (path.endsWith("/photos"))
          return ok([
            { photoId: "photo", position: 0, filename, thumbnail: image },
          ]);
        if (path.endsWith("/photos/photo"))
          return ok({ photoId: "photo", position: 0, preview: image });
        return ok({ id: "bounds", name, permission: "view_download" });
      });
      const noOverflow = async () =>
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth + 1,
          ),
        ).toBe(true);
      await page.goto("/client/gallery/bounds");
      await page.addStyleTag({ content: `html { font-size: ${textSize}px; }` });
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: "Refresh delivery status",
          exact: true,
        }),
      ).not.toBeVisible();
      await noOverflow();
      const review = page.getByRole("link", {
        name: "Review selection",
        exact: true,
      });
      await expect(review).toBeVisible();
      const rect = await review.boundingBox();
      expect(rect).toBeTruthy();
      expect(rect?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((rect?.x ?? 0) + (rect?.width ?? 0)).toBeLessThanOrEqual(
        width + 1,
      );
      await page
        .getByRole("button", {
          name: "Request retouch for photograph 1",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog", { name: "Photograph viewer" });
      await expect(dialog).toBeVisible();
      await dialog
        .getByRole("textbox", { name: "Note about this photograph" })
        .fill("Please retain the natural colours.");
      await dialog
        .getByRole("button", { name: "Send request", exact: true })
        .click();
      await expect(dialog.getByRole("alert")).toContainText("Please retry");
      await expect(
        dialog.getByRole("textbox", { name: "Note about this photograph" }),
      ).toHaveValue("Please retain the natural colours.");
      if (width === 320 && textSize === 16)
        await page.screenshot({
          path: "/tmp/mjstudio-purposeful-viewer-320.png",
        });
      await noOverflow();
      expect(
        await dialog
          .locator(".viewer-panel")
          .evaluate((panel) => panel.scrollWidth <= panel.clientWidth + 1),
      ).toBe(true);
      const helperContrast = await dialog
        .locator(".viewer-panel")
        .evaluate((panel) => {
          const help = panel.querySelector(".field-help");
          if (!help) return 0;
          const luminance = (colour: string) => {
            const values = (colour.match(/[\d.]+/g) ?? [])
              .slice(0, 3)
              .map(Number)
              .map((value) => {
                const s = value / 255;
                return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
              });
            return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
          };
          const fg = luminance(getComputedStyle(help).color),
            bg = luminance(getComputedStyle(panel).backgroundColor);
          return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        });
      expect(helperContrast).toBeGreaterThanOrEqual(4.5);
      const fieldBounds = await dialog
        .getByRole("textbox", { name: "Note about this photograph" })
        .boundingBox();
      expect(fieldBounds?.x).toBeGreaterThanOrEqual(0);
      expect(
        (fieldBounds?.x ?? 0) + (fieldBounds?.width ?? 0),
      ).toBeLessThanOrEqual(width + 1);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      released = true;
      await page
        .getByText("Permissions and delivery details", { exact: true })
        .click();
      await page
        .getByRole("button", { name: "Refresh delivery status", exact: true })
        .click();
      await page
        .getByRole("link", { name: "Download final photos", exact: true })
        .click();
      await page.addStyleTag({ content: `html { font-size: ${textSize}px; }` });
      await expect(
        page.getByRole("heading", { name: "Your Final Photographs" }),
      ).toBeVisible();
      await expect(page.getByText(filename, { exact: true })).toBeVisible();
      await noOverflow();
      await expect(
        page.getByRole("button", {
          name: "Download photograph 1",
          exact: true,
        }),
      ).toBeEnabled();
      if (textSize === 16 && (width === 320 || width === 1440))
        await page.screenshot({
          path: `/tmp/mjstudio-purposeful-delivery-${width}.png`,
          fullPage: true,
        });
    });
  }
}

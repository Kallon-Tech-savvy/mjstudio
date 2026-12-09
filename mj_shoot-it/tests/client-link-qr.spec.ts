import { expect, type Page, test } from "@playwright/test";
import jsQR from "jsqr";

const secret = "fixture-secret-token";

async function issue(page: Page) {
  const external: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!["localhost", "127.0.0.1"].includes(url.hostname))
      external.push(request.url());
  });
  let access = false;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "u1", studioId: "s1" } });
    if (path.endsWith("/access")) {
      if (request.method() === "POST") {
        access = true;
        return ok(
          {
            id: "a1",
            secretToken: secret,
            pin: "123456",
            permission: "view",
            expiresAt: null,
          },
          201,
        );
      }
      return ok(
        access
          ? [{ id: "a1", expiresAt: null, revokedAt: null, permission: "view" }]
          : [],
      );
    }
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (path === "/api/galleries/qr-gallery")
      return ok({
        id: "qr-gallery",
        clientId: "c",
        name: "QR gallery",
        publicationStatus: "published",
        workflowStatus: "reviewing",
      });
    return ok([]);
  });
  await page.goto("/photographer/galleries/qr-gallery");
  await page.getByRole("button", { name: "Issue access link" }).click();
  return external;
}

for (const width of [320, 1440]) {
  test(`the QR code encodes exactly the client link and is drawn locally (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const external = await issue(page);
    const link = await page
      .getByLabel("Client access link", { exact: true })
      .inputValue();
    expect(link).toContain(`#secret=${secret}`);
    // Hidden until asked for: nothing on screen to scan by accident.
    await expect(
      page.getByRole("img", {
        name: /QR code for the private client gallery link/,
      }),
    ).toHaveCount(0);
    await page.getByText("Show QR code for in-person sharing").click();
    const image = page.getByRole("img", {
      name: /QR code for the private client gallery link/,
    });
    await expect(image).toBeVisible();
    // Decode what is actually on screen and compare it with the link.
    const pixels = await image.evaluate(async (element: HTMLImageElement) => {
      await element.decode();
      const canvas = document.createElement("canvas");
      canvas.width = element.naturalWidth;
      canvas.height = element.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no canvas");
      context.drawImage(element, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      return {
        width: data.width,
        height: data.height,
        data: Array.from(data.data),
      };
    });
    const decoded = jsQR(
      Uint8ClampedArray.from(pixels.data),
      pixels.width,
      pixels.height,
    );
    expect(decoded?.data).toBe(link);
    await expect(page.getByText("they still need the PIN")).toBeVisible();
    expect(external).toEqual([]); // the secret never leaves the browser
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    // Closing the panel removes the image from the page.
    await page.getByText("Show QR code for in-person sharing").click();
    await expect(image).toHaveCount(0);
  });
}

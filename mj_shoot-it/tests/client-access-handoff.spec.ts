import { expect, test } from "@playwright/test";

for (const fromLink of [true, false]) {
  test(`client access uses the verified gallery and preserves retry input (${fromLink ? "private link" : "manual key"})`, async ({
    page,
  }) => {
    const secret = "synthetic-access-key-for-testing-only";
    const requests: unknown[] = [];
    let reject = true;
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/client/access/verify") {
        requests.push(route.request().postDataJSON());
        if (reject)
          return route.fulfill({
            status: 403,
            json: {
              error: {
                code: "INVALID_GALLERY_ACCESS",
                message: "Access denied",
              },
            },
          });
        return route.fulfill({
          json: {
            data: { authenticated: true, galleryId: "verified-gallery" },
          },
        });
      }
      if (path.endsWith("/photos"))
        return route.fulfill({ json: { data: [], meta: { total: 0 } } });
      if (path.endsWith("/selection"))
        return route.fulfill({
          json: { data: { status: "draft", items: [] } },
        });
      if (path.endsWith("/delivery"))
        return route.fulfill({
          json: { data: { isReleased: false, items: [] } },
        });
      return route.fulfill({
        json: {
          data: {
            id: "verified-gallery",
            name: "Verified portraits",
            permission: "view",
          },
        },
      });
    });
    await page.goto(
      `/client/access?galleryId=wrong-gallery${fromLink ? `#secret=${secret}` : ""}`,
    );
    if (fromLink) {
      await expect(
        page.getByText("Your private gallery link is ready.", { exact: false }),
      ).toBeVisible();
      expect(new URL(page.url()).hash).toBe("");
    } else {
      await page.getByLabel("Private gallery link").pressSequentially(secret);
      await expect(page.getByLabel("Private gallery link")).toHaveValue(secret);
    }
    await page.getByLabel("Six-digit gallery PIN").fill("123456");
    await page.getByRole("button", { name: "Open gallery" }).click();
    await expect(page.getByRole("alert")).toContainText("latest private link");
    await expect(page.getByLabel("Six-digit gallery PIN")).toHaveValue(
      "123456",
    );
    reject = false;
    await page.getByRole("button", { name: "Open gallery" }).click();
    await expect(page).toHaveURL(/\/client\/gallery\/verified-gallery$/);
    expect(requests).toEqual([
      { secret, pin: "123456" },
      { secret, pin: "123456" },
    ]);
  });
}

test("an incomplete verification response stays on the access form", async ({
  page,
}) => {
  await page.route("**/api/client/access/verify", (route) =>
    route.fulfill({ json: { data: { authenticated: true } } }),
  );
  await page.goto(
    "/client/access?galleryId=unverified#secret=synthetic-access-key-for-testing-only",
  );
  await page.getByLabel("Six-digit gallery PIN").fill("123456");
  await page.getByRole("button", { name: "Open gallery" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Gallery access was not confirmed",
  );
  await expect(page).toHaveURL(/\/client\/access\?galleryId=unverified$/);
});

for (const accepted of [true, false]) {
  test(`leaving access ignores a late ${accepted ? "success" : "failure"} and prevents duplicate submissions`, async ({
    page,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    await page.route("**/api/client/access/verify", async (route) => {
      calls += 1;
      await gate;
      await route.fulfill({
        status: accepted ? 200 : 403,
        json: accepted
          ? { data: { authenticated: true, galleryId: "late-gallery" } }
          : {
              error: {
                code: "INVALID_GALLERY_ACCESS",
                message: "Late failure",
              },
            },
      });
    });
    await page.route("**/api/client/galleries/**", (route) =>
      route.fulfill({ json: { data: {} } }),
    );
    await page.goto(
      "/client/access#secret=synthetic-access-key-for-testing-only",
    );
    await page.getByLabel("Six-digit gallery PIN").fill("123456");
    await page.getByRole("button", { name: "Open gallery" }).click();
    await expect.poll(() => calls).toBe(1);
    await expect(
      page.getByRole("button", { name: "Verifying..." }),
    ).toBeDisabled();
    // Programmatic duplicate submit also hits the synchronous guard.
    await page.locator("form").dispatchEvent("submit");
    await page.getByRole("link", { name: "Return home" }).click();
    await expect(page).toHaveURL(/\/$/);
    const response = page.waitForResponse("**/api/client/access/verify");
    release();
    await (await response).finished();
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText("Late failure", { exact: true })).toHaveCount(
      0,
    );
    expect(calls).toBe(1);
  });
}

for (const width of [390, 1440]) {
  test(`invitation refresh explains recovery and allows replacing a mismatched link (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(
      "/client/access#secret=synthetic-original-key-for-testing-only-43",
    );
    await expect(
      page.getByText("Your private gallery link is ready.", { exact: false }),
    ).toBeVisible();
    await page.reload();
    await page
      .getByText("Need help with your invitation?", { exact: true })
      .click();
    await expect(
      page.getByText("Reopen the latest private invitation", { exact: false }),
    ).toBeVisible();
    await expect(page.getByLabel("Private gallery link")).toBeEditable();
    await page.goto(
      "/client/access#secret=synthetic-old-key-for-testing-only-43",
    );
    await page.reload();
    await page.getByLabel("Six-digit gallery PIN").fill("123456");
    await page
      .getByRole("button", { name: "Use a different gallery link" })
      .click();
    await expect(page.getByLabel("Private gallery link")).toBeFocused();
    await expect(page.getByLabel("Private gallery link")).toHaveValue("");
    await expect(page.getByLabel("Six-digit gallery PIN")).toHaveValue("");
    await page
      .getByLabel("Private gallery link")
      .fill("synthetic-replacement-key-for-testing-only-43");
    await page.getByLabel("Six-digit gallery PIN").fill("654321");
    let received: unknown;
    await page.route("**/api/client/access/verify", async (route) => {
      received = route.request().postDataJSON();
      return route.fulfill({
        status: 404,
        json: {
          error: {
            code: "INVALID_GALLERY_ACCESS",
            message: "Access unavailable",
          },
        },
      });
    });
    await page.getByRole("button", { name: "Open gallery" }).click();
    await expect(page.getByRole("alert")).toContainText("latest private link");
    expect(received).toEqual({
      secret: "synthetic-replacement-key-for-testing-only-43",
      pin: "654321",
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("a pasted invitation submits only its private key; a gallery ID is rejected before a request", async ({
  page,
}) => {
  let calls = 0;
  const secret = "synthetic-private-invitation-key-for-testing";
  await page.route("**/api/client/access/verify", async (route) => {
    calls++;
    expect(route.request().postDataJSON()).toEqual({ secret, pin: "123456" });
    await route.fulfill({
      status: 404,
      json: {
        error: {
          code: "INVALID_GALLERY_ACCESS",
          message: "Gallery access could not be verified.",
        },
      },
    });
  });
  await page.goto(
    "/client/access?galleryId=00000000-0000-4000-8000-000000000001",
  );
  await page
    .getByLabel("Private gallery link")
    .fill("00000000-0000-4000-8000-000000000001");
  await page.getByLabel("Six-digit gallery PIN").fill("123456");
  await page.getByRole("button", { name: "Open gallery", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "A gallery ID is not an access key",
  );
  await expect(page.getByRole("alert")).toBeFocused();
  expect(calls).toBe(0);
  await page
    .getByLabel("Private gallery link")
    .fill(`https://gallery.example.test/client/access#secret=${secret}`);
  await page.getByRole("button", { name: "Open gallery", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "This invitation and PIN could not be verified",
  );
  expect(calls).toBe(1);
  await expect(page.getByLabel("Six-digit gallery PIN")).toHaveValue("123456");
});

import { expect, type Page, test } from "@playwright/test";

async function deliveryFixture(
  page: Page,
  count: number,
  failSecond = false,
  released = true,
  favourites: string[] = [],
  permission = "view_download",
  downloadsEnabled = true,
) {
  const requests: string[] = [];
  const requestTimes: number[] = [];
  let limited = failSecond;
  const items = Array.from({ length: count }, (_, position) => ({
    id: `item-${position}`,
    photoId: `photo-${position}`,
    position,
    filename: `synthetic-${position}.txt`,
  }));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/download")) {
      const id = path.split("/").at(-2) ?? "";
      requests.push(id);
      requestTimes.push(await page.evaluate(() => Date.now()));
      if (
        requestTimes.filter(
          (time) => time > requestTimes[requestTimes.length - 1] - 60_000,
        ).length > 600
      )
        return route.fulfill({
          status: 429,
          json: {
            error: { code: "RATE_LIMITED", message: "Too many requests." },
          },
        });
      if (limited && id === "photo-1") {
        limited = false;
        return route.fulfill({
          status: 429,
          json: {
            error: { code: "RATE_LIMITED", message: "Too many requests." },
          },
        });
      }
      return route.fulfill({
        json: { data: { download_url: `/synthetic-download/${id}` } },
      });
    }
    if (path.endsWith("/selection"))
      return route.fulfill({
        json: {
          data: {
            status: "submitted",
            items: favourites.map((photoId) => ({ photoId, selected: true })),
          },
        },
      });
    if (path.endsWith("/delivery"))
      return route.fulfill({ json: { data: { isReleased: released, items } } });
    if (path.endsWith("/photos"))
      return route.fulfill({
        json: {
          data: items.map((item) => ({
            photoId: item.photoId,
            position: item.position,
            thumbnail: {
              url: "/synthetic-thumb.svg",
              width: 80,
              height: 80,
              mimeType: "image/svg+xml",
              expiresAt: "2099-01-01T00:00:00Z",
            },
          })),
          meta: { total: count },
        },
      });
    return route.fulfill({
      json: {
        data: {
          name: "Synthetic delivery",
          permission,
          downloadsEnabled,
          deliveryReleased: true,
        },
      },
    });
  });
  await page.route("**/synthetic-thumb.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"/>',
    }),
  );
  await page.route("**/synthetic-download/*", (route) =>
    route.fulfill({ contentType: "text/plain", body: "Synthetic test file" }),
  );
  await page.goto("/client/gallery/synthetic");
  return { requests, requestTimes };
}

test("released galleries show only final-delivery actions", async ({
  page,
}) => {
  await deliveryFixture(page, 3, false, true, ["photo-0"]);
  await expect(
    page.getByRole("button", { name: /^(Select|Selected) photograph 1$/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Download photograph 1" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Download all", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /Review/ })).toHaveCount(0);
});

test("view-only clients do not see download or selection controls", async ({
  page,
}) => {
  await deliveryFixture(page, 2, false, true, ["photo-0"], "view", false);
  await expect(
    page.getByRole("button", { name: /^(Select|Selected) photograph/ }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Download/ })).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Final photograph downloads" }),
  ).toContainText("Downloads paused");
  await expect(
    page.getByRole("link", { name: "View photographs" }),
  ).toBeVisible();
});

for (const width of [390, 1440]) {
  test(`rate limiting pauses the queue and resumes only the remaining files (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.install();
    const { requests } = await deliveryFixture(page, 3, true);
    await page
      .getByRole("button", { name: "Download all", exact: true })
      .click();
    await expect.poll(() => requests.length).toBe(2);
    await expect(page.getByRole("alert")).toContainText("temporarily limited");
    expect(requests).toEqual(["photo-0", "photo-1"]);
    await expect(page.locator(".save-all-bar output")).toContainText(
      /1 (of|\/) 3/,
    );
    await expect(
      page.getByRole("button", { name: /^Wait \d+ seconds$/ }),
    ).toBeDisabled();
    await page.clock.fastForward(61_000);
    await page.getByRole("button", { name: "Resume saving" }).click();
    await expect.poll(() => requests.length).toBe(4);
    await expect(page.locator(".save-all-bar output")).toContainText(
      /3 (of|\/) 3/,
    );
    expect(requests).toEqual(["photo-0", "photo-1", "photo-1", "photo-2"]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("downloads 64 files without artificial delay and requires an explicit restart", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const { requests } = await deliveryFixture(page, 64);
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await expect(page.locator(".save-all-bar output")).toContainText(
    /64 (of|\/) 64/,
    {
      timeout: 30_000,
    },
  );
  expect(new Set(requests).size).toBe(64);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Save all again" }),
  ).toBeEnabled();
});

test("a network failure keeps the failed photograph and unsent files for retry", async ({
  page,
}) => {
  await page.clock.install();
  const { requests } = await deliveryFixture(page, 3);
  let fails = true;
  await page.route("**/photos/photo-1/download", async (route) => {
    if (fails) {
      fails = false;
      return route.abort("failed");
    }
    return route.fallback();
  });
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Downloads paused");
  await page.getByRole("button", { name: "Resume saving" }).click();
  await expect(page.locator(".save-all-bar output")).toContainText(
    /3 (of|\/) 3/,
  );
  expect(requests).toEqual(["photo-0", "photo-1", "photo-2"]);
});

test("leaving delivery cancels the queue before another file is requested", async ({
  page,
}) => {
  await page.clock.install();
  const { requests } = await deliveryFixture(page, 3);
  let releaseSecond!: () => void;
  const secondGate = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  // await page.route("**/photos/photo-1/download", async (route) => {
  //   await secondGate;
  //   return route.fallback();
  // });
await page.route("**/photos/photo-1/download", async (route) => {
  await secondGate;

  if (route.request().failure()) return;
  return route.fallback();
});
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await expect(page.locator(".save-all-bar output")).toContainText(
    /1 (of|\/) 3/,
  );
  await page.goto("/client/access");
  releaseSecond();
  await page.clock.fastForward(120_000);
  expect(requests).toEqual(["photo-0"]);
});

test("pausing a queue preserves progress and resumes without starting earlier files", async ({
  page,
}) => {
  await page.clock.install();
  const { requests } = await deliveryFixture(page, 3);
  let gateActive = true;
  let releaseSecond!: () => void;
  const secondGate = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  // await page.route("**/photos/photo-1/download", async (route) => {
  //   if (gateActive) await secondGate;
  //   return route.fallback();
  // });
  await page.route("**/photos/photo-1/download", async (route) => {
  if (gateActive) await secondGate;

  if (route.request().failure()) return;
  return route.fallback();
});
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await expect(page.locator(".save-all-bar output")).toContainText(
    /1 (of|\/) 3/,
  );
  await page.getByRole("button", { name: "Pause saving" }).click();
  gateActive = false;
  releaseSecond();
  await page.clock.fastForward(10_000);
  expect(requests).toEqual(["photo-0"]);
  await page.getByRole("button", { name: "Resume saving" }).click();
  await expect(page.locator(".save-all-bar output")).toContainText(
    /3 (of|\/) 3/,
  );
  expect(requests).toEqual(["photo-0", "photo-1", "photo-2"]);
});

test("a changed permission stops the queue with an access-specific next step", async ({
  page,
}) => {
  await page.clock.install();
  const { requests } = await deliveryFixture(page, 3);
  await page.route("**/photos/photo-1/download", (route) =>
    route.fulfill({
      status: 403,
      json: { error: { code: "FORBIDDEN", message: "Forbidden" } },
    }),
  );
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await expect(page.locator(".save-all-bar output")).toContainText(
    /1 (of|\/) 3/,
  );
  await page.clock.runFor(1100);
  await expect(page.getByRole("alert")).toContainText(
    "contact your photographer for download access",
  );
  await expect(page.locator(".save-all-bar output")).toContainText(
    /1 (of|\/) 3/,
  );
  expect(requests).toEqual(["photo-0"]);
});

for (const width of [390, 1440]) {
  test(`first uploads can be downloaded individually or as selected files without release (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { requests } = await deliveryFixture(page, 3, false, false);
    await page.goto("/client/gallery/synthetic/delivery");
    await expect(
      page.getByRole("heading", { name: "Your Photographs", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("checkbox", {
        name: "Select photograph 1 for download",
        exact: true,
      })
      .check();
    await page
      .getByRole("checkbox", {
        name: "Select photograph 3 for download",
        exact: true,
      })
      .check();
    const filenames: string[] = [];
    page.on("download", (download) =>
      filenames.push(download.suggestedFilename()),
    );
    await page
      .getByRole("button", { name: "Save 2 selected", exact: true })
      .click();
    await expect.poll(() => requests.length).toBe(2);
    expect(requests).toEqual(["photo-0", "photo-2"]);
    await expect.poll(() => filenames.length).toBe(2);
    expect(filenames).toEqual(["synthetic-0.txt", "synthetic-2.txt"]);
    await expect(
      page.getByRole("button", { name: "Download photograph 2", exact: true }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Download photograph 2", exact: true })
      .click();
    await expect.poll(() => requests.length).toBe(3);
    expect(requests[2]).toBe("photo-1");
  });
}

test("download choices start from saved favourites and do not rewrite proofing selections", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/selection") && request.method() !== "GET")
      writes.push(request.method());
  });
  const { requests } = await deliveryFixture(page, 3, false, false, [
    "photo-2",
  ]);
  await page.goto("/client/gallery/synthetic/delivery");
  await expect(
    page.getByRole("checkbox", {
      name: "Select photograph 3 for download",
      exact: true,
    }),
  ).toBeChecked();
  await page
    .getByRole("checkbox", {
      name: "Select photograph 3 for download",
      exact: true,
    })
    .uncheck();
  await page
    .getByRole("checkbox", {
      name: "Select photograph 2 for download",
      exact: true,
    })
    .check();
  const received = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Save 1 selected", exact: true })
    .click();
  await received;
  await expect.poll(() => requests.length).toBe(1);
  expect(requests).toEqual(["photo-1"]);
  expect(writes).toEqual([]);
});

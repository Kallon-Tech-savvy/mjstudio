import { expect, type Page, test } from "@playwright/test";

async function deliveryFixture(
  page: Page,
  count: number,
  failSecond = false,
  released = true,
  favourites: string[] = [],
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
        ).length > 60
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
        data: { name: "Synthetic delivery", permission: "view_download" },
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
  await page.goto("/client/gallery/synthetic/delivery");
  return { requests, requestTimes };
}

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
    await expect.poll(() => requests.length).toBe(1);
    await page.clock.runFor(1100);
    await expect(page.getByRole("alert")).toContainText("temporarily limited");
    expect(requests).toEqual(["photo-0", "photo-1"]);
    await expect(page.getByLabel("Download progress")).toContainText("1 of 3");
    await expect(
      page.getByRole("button", { name: "Resume remaining downloads" }),
    ).toBeDisabled();
    await page.clock.fastForward(61_000);
    await page
      .getByRole("button", { name: "Resume remaining downloads" })
      .click();
    await expect.poll(() => requests.length).toBe(3);
    await page.clock.runFor(1100);
    await expect(page.getByLabel("Download progress")).toContainText("3 of 3");
    expect(requests).toEqual(["photo-0", "photo-1", "photo-1", "photo-2"]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("paces 64 files below the download limit and requires an explicit restart", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(time);
  const { requests, requestTimes } = await deliveryFixture(page, 64);
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await page.clock.runFor(1);
  await expect(page.getByLabel("Download progress")).toContainText("1 of 64");
  for (let count = 2; count <= 64; count += 1) {
    await page.clock.runFor(1100);
    await expect(page.getByLabel("Download progress")).toContainText(
      `${count} of 64`,
    );
  }
  expect(new Set(requests).size).toBe(64);
  expect(requestTimes[63] - requestTimes[0]).toBeGreaterThanOrEqual(63 * 1100);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Download all again" }),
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
  await expect(page.getByLabel("Download progress")).toContainText("1 of 3");
  await page.clock.runFor(1100);
  await expect(page.getByRole("alert")).toContainText("Downloads paused");
  await page
    .getByRole("button", { name: "Resume remaining downloads" })
    .click();
  await page.clock.runFor(1100);
  await expect(page.getByLabel("Download progress")).toContainText("2 of 3");
  await page.clock.runFor(1100);
  await expect(page.getByLabel("Download progress")).toContainText("3 of 3");
  expect(requests).toEqual(["photo-0", "photo-1", "photo-2"]);
});

test("leaving delivery cancels the queue before another file is requested", async ({
  page,
}) => {
  await page.clock.install();
  const { requests } = await deliveryFixture(page, 3);
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await expect(page.getByLabel("Download progress")).toContainText("1 of 3");
  await page.getByRole("link", { name: "Back to gallery" }).click();
  await page.clock.fastForward(120_000);
  expect(requests).toEqual(["photo-0"]);
});

test("pausing a queue preserves progress and resumes without starting earlier files", async ({
  page,
}) => {
  await page.clock.install();
  const { requests } = await deliveryFixture(page, 3);
  await page.getByRole("button", { name: "Download all", exact: true }).click();
  await expect(page.getByLabel("Download progress")).toContainText("1 of 3");
  await page.getByRole("button", { name: "Pause downloads" }).click();
  await page.clock.fastForward(10_000);
  expect(requests).toEqual(["photo-0"]);
  await page
    .getByRole("button", { name: "Resume remaining downloads" })
    .click();
  await expect(page.getByLabel("Download progress")).toContainText("2 of 3");
  await page.clock.runFor(1100);
  await expect(page.getByLabel("Download progress")).toContainText("3 of 3");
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
  await expect(page.getByLabel("Download progress")).toContainText("1 of 3");
  await page.clock.runFor(1100);
  await expect(page.getByRole("alert")).toContainText(
    "contact your photographer for download access",
  );
  await expect(page.getByLabel("Download progress")).toContainText("1 of 3");
  expect(requests).toEqual(["photo-0"]);
});

for (const width of [390, 1440]) {
  test(`first uploads can be downloaded individually or as selected files without release (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { requests } = await deliveryFixture(page, 3, false, false);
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
      .getByRole("button", { name: "Download selected (2)", exact: true })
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
    .getByRole("button", { name: "Download selected (1)", exact: true })
    .click();
  await received;
  await expect.poll(() => requests.length).toBe(1);
  expect(requests).toEqual(["photo-1"]);
  expect(writes).toEqual([]);
});

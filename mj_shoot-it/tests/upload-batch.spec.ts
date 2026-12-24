import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const jpeg = (name: string, body = "x") => ({
  name,
  mimeType: "image/jpeg",
  buffer: Buffer.from(body + name),
});

async function workspace(
  page: Page,
  options: { slow?: boolean; knownNames?: string[] } = {},
) {
  const log = {
    stored: new Set<string>(),
    creates: [] as string[],
    puts: 0,
    active: 0,
    maxActive: 0,
    bodies: [] as unknown[],
  };
  await page.addInitScript(() => {
    (
      window as unknown as { __MJ_UPLOAD_TUNING__: object }
    ).__MJ_UPLOAD_TUNING__ = {
      retryDelaysMs: [5, 5, 5],
      processingPollMs: 20,
      processingTimeoutMs: 500,
    };
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const ok = (data: unknown, meta?: object) =>
      route.fulfill({ json: { data, ...(meta ? { meta } : {}) } });
    if (url.pathname === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (url.pathname.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (url.pathname === "/api/galleries/batch-gallery")
      return ok({ id: "batch-gallery", name: "Batch" });
    if (url.pathname.endsWith("/photos") && method === "POST") {
      const body = route.request().postDataJSON();
      log.bodies.push(body);
      log.creates.push(body.filename);
      if (options.knownNames?.includes(body.filename))
        return ok({ duplicate: true, photo: { id: "existing-photo" } });
      return ok({
        photo: { id: `p-${log.creates.length}` },
        upload: {
          method: "PUT",
          url: `http://127.0.0.1:3100/storage-batch?p=p-${log.creates.length}`,
        },
      });
    }
    if (url.pathname.endsWith("/upload-complete"))
      return ok({ status: "processing" });
    if (/^\/api\/photos\/[^/]+$/.test(url.pathname))
      return ok({ status: "active" });
    if (url.pathname.endsWith("/photos")) return ok([], { total: 0 });
    return ok([]);
  });
  await page.route("**/storage-batch*", async (route) => {
    log.puts += 1;
    log.active += 1;
    log.maxActive = Math.max(log.maxActive, log.active);
    await new Promise((resolve) =>
      setTimeout(resolve, options.slow ? 150 : 40),
    );
    log.active -= 1;
    await route.fulfill({ status: 204 });
  });
  await page.goto("/photographer/galleries/batch-gallery");
  return log;
}

test("a big batch goes eight at a time and ends as one line", async ({
  page,
}) => {
  const log = await workspace(page);
  await page
    .getByLabel("Select photos to upload")
    .setInputFiles(Array.from({ length: 12 }, (_, i) => jpeg(`shot-${i}.jpg`)));
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "12 of 12 uploaded",
  );
  expect(log.puts).toBe(12);
  expect(log.maxActive).toBeGreaterThanOrEqual(4);
  expect(log.maxActive).toBeLessThanOrEqual(8);
  expect(
    log.bodies.every((b) => (b as { fileSize: number }).fileSize > 0),
  ).toBe(true);
  await expect(page.locator(".photo-upload-list")).toHaveCount(0);
});

test("RAW, HEIC and other files are refused before upload with a plain reason", async ({
  page,
}) => {
  const log = await workspace(page);
  await page.getByLabel("Select photos to upload").setInputFiles([
    jpeg("good.jpg"),
    { name: "frame.CR3", mimeType: "", buffer: Buffer.from("raw") },
    {
      name: "phone.heic",
      mimeType: "image/heic",
      buffer: Buffer.from("heic"),
    },
    {
      name: "notes.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("pdf"),
    },
  ]);
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "1 of 4 uploaded, 3 need attention",
  );
  await expect(
    page.getByText("RAW files can’t be shown to clients. Export a JPEG first."),
  ).toBeVisible();
  await expect(
    page.getByText("HEIC isn’t supported yet. Export a JPEG first."),
  ).toBeVisible();
  await expect(
    page.getByText("Only JPEG, PNG or WebP photos can be added."),
  ).toBeVisible();
  expect(log.creates).toEqual(["good.jpg"]);
});

test("reopening resumes: finished photos are skipped and the rest are sent", async ({
  page,
}) => {
  const log = await workspace(page);
  const names = ["a.jpg", "b.jpg", "c.jpg"];
  // Simulate a closed tab: a.jpg was finished, b.jpg and c.jpg were still waiting.
  await page.evaluate(async (list) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mjstudio-upload-batches", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("batches");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction("batches", "readwrite");
      tx.objectStore("batches").put(
        list.map((name, index) => ({
          key: `${name}|5|1000`,
          name,
          state: index === 0 ? "done" : "waiting",
          ...(index === 0 ? { photoId: "old-a" } : {}),
        })),
        "batch-gallery",
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  }, names);
  await page.reload();
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "1 of 3 uploaded, 2 waiting",
  );
  await expect(
    page.getByText("Choose the same photos again. Finished ones are skipped."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();

  // Choose all three again, with the same names, sizes and dates as before.
  await page.evaluate((list) => {
    const input = document.querySelector<HTMLInputElement>(
      "input[type=file]",
    ) as HTMLInputElement;
    const transfer = new DataTransfer();
    for (const [index, name] of list.entries()) {
      // Same size, different bytes: identical files would be skipped as duplicates.
      transfer.items.add(
        new File([`1234${index}`], name, {
          type: "image/jpeg",
          lastModified: 1000,
        }),
      );
    }
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, names);
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "3 of 3 uploaded",
  );
  await expect(
    page.getByText("1 already in this gallery, skipped."),
  ).toBeVisible();
  expect(log.creates).toEqual(["b.jpg", "c.jpg"]);
  expect(log.puts).toBe(2);
});

test("removing the waiting photos forgets them", async ({ page }) => {
  await workspace(page);
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("mjstudio-upload-batches", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("batches");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = database.transaction("batches", "readwrite");
      tx.objectStore("batches").put(
        [
          { key: "a|1|1", name: "a.jpg", state: "done", photoId: "x" },
          { key: "b|1|1", name: "b.jpg", state: "waiting" },
        ],
        "batch-gallery",
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    database.close();
  });
  await page.reload();
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "1 of 2 uploaded, 1 waiting",
  );
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "1 of 1 uploaded",
  );
  // A finished batch is forgotten, so nothing is offered after a reload.
  await page.reload();
  await expect(page.getByLabel("Select photos to upload")).toBeVisible();
  await expect(page.locator(".upload-summary-line")).toHaveCount(0);
});

test("a dropped connection pauses the batch and Continue finishes it with no re-selecting", async ({
  page,
}) => {
  const log = await workspace(page);
  let down = true;
  await page.unroute("**/storage-batch*");
  const sent = new Map<string, number>();
  await page.route("**/storage-batch*", async (route) => {
    if (down) return route.abort("failed");
    const photo = new URL(route.request().url()).searchParams.get("p") ?? "";
    sent.set(photo, (sent.get(photo) ?? 0) + 1);
    log.puts += 1;
    await route.fulfill({ status: 204 });
  });
  await page.route(/\/api\/photos\/[^/]+$/, (route) =>
    route.fulfill({ json: { data: { status: down ? "pending" : "active" } } }),
  );
  // Like real storage, confirmation only succeeds for a photo that arrived.
  await page.route("**/api/photos/*/upload-complete", (route) => {
    const photo = new URL(route.request().url()).pathname.split("/")[3] ?? "";
    if (down) return route.abort("failed");
    return sent.has(photo)
      ? route.fulfill({ json: { data: { status: "processing" } } })
      : route.fulfill({
          status: 409,
          json: {
            error: { code: "UPLOAD_NOT_VERIFIED", message: "Not verified" },
          },
        });
  });
  await page
    .getByLabel("Select photos to upload")
    .setInputFiles(Array.from({ length: 8 }, (_, i) => jpeg(`n-${i}.jpg`)));
  await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  await expect(
    page.getByText("Connection lost. Nothing was lost; press Continue."),
  ).toBeVisible();
  const createsBefore = log.creates.length;
  down = false;
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "8 of 8 uploaded",
    { timeout: 15_000 },
  );
  // Every photo the studio now holds arrived exactly once; none was sent twice.
  expect([...sent.values()].every((count) => count === 1)).toBe(true);
  expect(new Set(log.creates).size).toBe(8);
  expect(createsBefore).toBeGreaterThan(0);
});

test("the upload summary has no accessibility violations on a phone and a desktop", async ({
  page,
}) => {
  await workspace(page);
  await page
    .getByLabel("Select photos to upload")
    .setInputFiles([
      jpeg("good.jpg"),
      { name: "frame.CR3", mimeType: "", buffer: Buffer.from("raw") },
    ]);
  await expect(page.locator(".upload-summary-line")).toBeVisible();
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});

test("photos the gallery already holds are skipped and counted", async ({
  page,
}) => {
  const log = await workspace(page, { knownNames: ["already-there.jpg"] });
  const same = Buffer.from("identical bytes");
  await page.getByLabel("Select photos to upload").setInputFiles([
    {
      name: "already-there.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from("known"),
    },
    { name: "copy-1.jpg", mimeType: "image/jpeg", buffer: same },
    { name: "copy-2.jpg", mimeType: "image/jpeg", buffer: same },
  ]);
  await expect(page.locator(".upload-summary-line")).toHaveText(
    "1 of 1 uploaded",
  );
  await expect(
    page.getByText("2 already in this gallery, skipped."),
  ).toBeVisible();
  expect(log.puts).toBe(1);
  expect(log.creates).toHaveLength(2);
  const hashes = log.bodies.map(
    (body) => (body as { contentHash?: string }).contentHash,
  );
  expect(hashes.every((hash) => /^[0-9a-f]{64}$/.test(hash ?? ""))).toBe(true);
});

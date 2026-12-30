import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { expect, type Page, test } from "@playwright/test";

let storage: Server;
let downloadOrigin: string;
test.beforeAll(async () => {
  storage = createServer((_request, response) => {
    response.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Disposition": 'attachment; filename="portrait.jpg"',
    });
    response.end("synthetic-image-for-test");
  });
  storage.listen(0, "127.0.0.1");
  await once(storage, "listening");
  const address = storage.address();
  if (!address || typeof address === "string")
    throw new Error("Storage stub did not start.");
  downloadOrigin = `http://127.0.0.1:${address.port}`;
});
test.afterAll(async () => {
  storage.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    storage.close((error) => (error ? reject(error) : resolve())),
  );
});

async function client(
  page: Page,
  selectionEnabled = true,
  downloadsEnabled = true,
  galleryDeliveryReleased = true,
) {
  const calls = {
    selections: 0,
    downloads: 0,
    notes: [] as Record<string, unknown>[],
  };
  let failNote = true;
  const representation = {
    url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'/%3E",
    width: 80,
    height: 80,
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/download")) {
      calls.downloads++;
      return ok({ download_url: `${downloadOrigin}/synthetic-original.jpg` });
    }
    if (path.endsWith("/photos/photo/feedback")) {
      calls.notes.push(route.request().postDataJSON());
      if (failNote) {
        failNote = false;
        return route.fulfill({
          status: 503,
          json: { error: { message: "Try again; request was not received." } },
        });
      }
      return ok({ id: "note", ...route.request().postDataJSON() });
    }
    if (path.endsWith("/selection") && route.request().method() === "PUT") {
      calls.selections++;
      return ok({ selected: true });
    }
    if (path.endsWith("/selection"))
      return ok({
        status: "draft",
        items: selectionEnabled ? [] : [{ photoId: "photo", selected: true }],
      });
    if (path.endsWith("/delivery"))
      return ok({ isReleased: false, items: [] });
    if (path.endsWith("/photos"))
      return ok([
        {
          photoId: "photo",
          position: 0,
          filename: "portrait.jpg",
          thumbnail: representation,
        },
      ]);
    if (path.endsWith("/photos/photo"))
      return ok({ photoId: "photo", position: 0, preview: representation });
    return ok({
      id: "actions",
      name: "Portraits",
      permission: "view_download",
      deliveryReleased: galleryDeliveryReleased,
      selectionEnabled,
      downloadsEnabled,
    });
  });
  await page.goto("/client/gallery/actions");
  return calls;
}

for (const width of [390, 1440]) {
  test(`photo actions map to download, review and a recoverable retouch request (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await client(page);
    await expect(
      page.getByText("Permissions and delivery details"),
    ).toBeVisible();
    await expect(page.locator(".action-details")).not.toHaveAttribute("open");
    await page
      .getByRole("button", { name: "Select photograph 1", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Selected photograph 1", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const file = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download photograph 1", exact: true })
      .click();
    const downloaded = await file;
    expect(downloaded.suggestedFilename()).toBe("portrait.jpg");
    const filePath = await downloaded.path();
    expect(filePath).toBeTruthy();
    expect(await readFile(filePath as string, "utf8")).toBe(
      "synthetic-image-for-test",
    );
    expect(calls.selections).toBe(1);
    expect(calls.downloads).toBe(1);
    await page.screenshot({ path: `/tmp/mjstudio-photo-actions-${width}.png` });
    await page
      .getByRole("button", {
        name: "Request retouch for photograph 1",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("combobox", { name: "Request type" }),
    ).toHaveValue("retouch");
    await expect(
      dialog.getByRole("button", { name: "Send request", exact: true }),
    ).toBeDisabled();
    await dialog
      .getByRole("textbox", { name: "Note about this photograph" })
      .fill("Please soften the background.");
    await dialog
      .getByRole("button", { name: "Send request", exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toContainText("not received");
    await expect(
      dialog.getByRole("textbox", { name: "Note about this photograph" }),
    ).toHaveValue("Please soften the background.");
    await dialog
      .getByRole("button", { name: "Send request", exact: true })
      .click();
    await expect(dialog.getByRole("status")).toContainText(
      "Retouch request sent",
    );
    await expect(dialog.locator(".viewer-feedback-trigger")).toHaveAttribute(
      "data-feedback",
      "success",
    );
    expect(calls.notes[1]).toEqual({
      message: "Please soften the background.",
      requestType: "retouch",
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("closed controls preserve saved choices and disable new selection and downloads", async ({
  page,
}) => {
  const calls = await client(page, false, false);
  await expect(
    page.getByRole("navigation", { name: "Your gallery journey" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Selected photograph 1", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Download photograph 1", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Downloads paused" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Review selection", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Send to photographer", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", {
      name: "Remove photograph 1 from your selection",
      exact: true,
    }),
  ).toBeDisabled();
  expect(calls.selections).toBe(0);
  expect(calls.downloads).toBe(0);
});

test("studio controls explain their boundaries and persist independent settings", async ({
  page,
}) => {
  let saved: Record<string, unknown> | null = null;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (path.endsWith("/delivery"))
      return ok({
        status: "pending",
        items: [],
        canPrepare: false,
        approvedCount: 0,
        totalSelectedCount: 0,
      });
    if (
      ["/selected-photos", "/photos", "/access", "/feedback"].some((suffix) =>
        path.endsWith(suffix),
      )
    )
      return ok([]);
    if (route.request().method() === "PATCH")
      saved = route.request().postDataJSON();
    return ok({
      id: "controls",
      name: "Portraits",
      publicationStatus: "published",
      selectionEnabled: true,
      downloadsEnabled: true,
      ...saved,
    });
  });
  await page.goto("/photographer/galleries/controls");
  await page.getByText("Gallery settings", { exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Allow photo selection", exact: true })
    .uncheck();
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    page.getByText("Gallery settings saved.", { exact: true }),
  ).toBeVisible();
  expect(saved).toMatchObject({
    selectionEnabled: false,
    downloadsEnabled: true,
  });
  await expect(
    page.getByRole("button", { name: "Settings saved", exact: true }),
  ).toHaveAttribute("data-feedback", "success");
  await page
    .getByRole("textbox", { name: "Gallery name", exact: true })
    .fill("Next edit");
  await expect(
    page.getByRole("button", { name: "Save settings", exact: true }),
  ).toHaveAttribute("data-feedback", "idle");
});

test("a photographer changing controls during a visit closes the affected action after rejection", async ({
  page,
}) => {
  await client(page);
  await page.route("**/api/**/download", (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: "DOWNLOADS_DISABLED",
          message: "Your photographer has paused downloads.",
        },
      },
    }),
  );
  await page
    .getByRole("button", { name: "Download photograph 1", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("paused downloads");
  await expect(
    page.getByRole("button", { name: "Download photograph 1", exact: true }),
  ).toBeDisabled();
  await page.route("**/api/**/selection", (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 403,
          json: {
            error: {
              code: "SELECTION_DISABLED",
              message: "Your photographer has closed selection.",
            },
          },
        })
      : route.fallback(),
  );
  await page
    .getByRole("button", { name: "Select photograph 1", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Select photograph 1", exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Your photographer has closed selection." }),
  ).toBeVisible();
  await expect(page.locator(".session-status-group")).toContainText(
    "Selection closed",
  );
});

test("studio can check newly received retouch requests without reloading or marking them complete", async ({
  page,
}) => {
  let received = false;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (path.endsWith("/feedback"))
      return ok(
        received
          ? [
              {
                id: "request",
                feedbackType: "photo",
                photoId: "photo",
                filename: "portrait.jpg",
                position: 0,
                requestType: "retouch",
                message: "Please soften the background.",
                createdAt: "2026-11-29T00:00:00Z",
              },
            ]
          : [],
      );
    if (path.endsWith("/delivery"))
      return ok({
        status: "pending",
        items: [],
        canPrepare: false,
        approvedCount: 0,
        totalSelectedCount: 0,
      });
    if (
      ["/selected-photos", "/photos", "/access"].some((suffix) =>
        path.endsWith(suffix),
      )
    )
      return ok([]);
    return ok({
      id: "controls",
      name: "Portraits",
      publicationStatus: "published",
    });
  });
  await page.goto("/photographer/galleries/controls");
  const feedback = page.getByRole("region", {
    name: "Client feedback",
    exact: true,
  });
  await expect(feedback).toContainText(
    "No client notes or retouch requests yet",
  );
  received = true;
  await feedback
    .getByRole("button", { name: "Check new requests", exact: true })
    .click();
  await expect(feedback).toContainText("Retouch requested");
  await expect(feedback).toContainText("Please soften the background.");
  await expect(feedback.getByRole("status")).toContainText(
    "does not mark a request completed",
  );
});

test("choice feedback waits for confirmation, resets, and never celebrates failure", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await client(page, true, true, false);
  let release!: () => void;
  let fail = false;
  await page.route(
    "**/api/client/galleries/actions/photos/photo/selection",
    async (route) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fulfill(
        fail
          ? {
              status: 503,
              json: { error: { message: "Choice was not saved." } },
            }
          : { json: { data: { selected: true } } },
      );
    },
  );
  const choice = page.locator(".photo-select-button");
  await choice.click();
  await expect(choice).toHaveAttribute("data-feedback", "pending");
  await expect(choice).toHaveAttribute("aria-busy", "true");
  await expect(choice).toBeDisabled();
  release();
  await expect(choice).toHaveAttribute("data-feedback", "success");
  await expect(choice.locator(".action-button-indicator svg")).toBeVisible();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  // Success feedback stays visible for 30 seconds by design.
  await expect(choice).toHaveAttribute("data-feedback", "idle", {
    timeout: 35_000,
  });
  fail = true;
  await choice.click();
  await expect(choice).toHaveAttribute("data-feedback", "pending");
  release();
  await expect(
    page.getByText("Choice was not saved.", { exact: true }),
  ).toBeVisible();
  await expect(choice).toHaveAttribute("data-feedback", "idle");
  await expect(choice).toHaveAttribute("aria-pressed", "true");
});

test("download confirmation means browser handoff and respects reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await client(page);
  const button = page.getByRole("button", {
    name: "Download photograph 1",
    exact: true,
  });
  const download = page.waitForEvent("download");
  await button.click();
  await download;
  await expect(button).toHaveAttribute("data-feedback", "success");
  await expect(button).toContainText("Sent to browser");
  await expect(button).toHaveCSS("animation-name", "none");

  await page.emulateMedia({ reducedMotion: "no-preference" });
  const secondDownload = page.waitForEvent("download");
  await button.click();
  await secondDownload;
  await expect(button).toHaveAttribute("data-feedback", "success");
  await expect(button).toHaveCSS("animation-name", "action-confirm");
});

for (const width of [320, 1280]) {
  test(`gallery settings read as one grouped column (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const ok = (data: unknown) => route.fulfill({ json: { data } });
      if (path === "/api/auth/me")
        return ok({ user: { userId: "owner", studioId: "studio" } });
      if (path.endsWith("/delivery"))
        return ok({
          status: "pending",
          items: [],
          canPrepare: false,
          approvedCount: 0,
          totalSelectedCount: 0,
        });
      if (
        ["/selected-photos", "/photos", "/access", "/feedback"].some((s) =>
          path.endsWith(s),
        )
      )
        return ok([]);
      return ok({
        id: "layout",
        name: "Portraits",
        publicationStatus: "published",
        selectionEnabled: true,
        downloadsEnabled: true,
      });
    });
    await page.goto("/photographer/galleries/layout");
    await page.getByText("Gallery settings", { exact: true }).click();
    const name = page.getByRole("textbox", {
      name: "Gallery name",
      exact: true,
    });
    const downloads = page.getByRole("checkbox", {
      name: "Allow downloads",
      exact: true,
    });
    const save = page.getByRole("button", {
      name: "Save settings",
      exact: true,
    });
    const [nameBox, downloadsBox, saveBox] = await Promise.all([
      name.boundingBox(),
      downloads.boundingBox(),
      save.boundingBox(),
    ]);
    // Reading order is top to bottom: name, then choices, then Save.
    expect(downloadsBox?.y ?? 0).toBeGreaterThan(
      (nameBox?.y ?? 0) + (nameBox?.height ?? 0),
    );
    expect(saveBox?.y ?? 0).toBeGreaterThan(downloadsBox?.y ?? 0);
    // Each choice keeps its help text attached for screen readers.
    await expect(downloads).toHaveAttribute(
      "title",
      /blocks new download links/,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("an empty gallery shows no list controls, and team and settings come last", async ({
  page,
}) => {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (path.endsWith("/delivery"))
      return ok({
        status: "pending",
        items: [],
        canPrepare: false,
        approvedCount: 0,
        totalSelectedCount: 0,
      });
    if (
      ["/selected-photos", "/photos", "/access", "/feedback"].some((s) =>
        path.endsWith(s),
      )
    )
      return ok([]);
    return ok({
      id: "empty",
      name: "Portraits",
      publicationStatus: "published",
      selectionEnabled: true,
      downloadsEnabled: true,
    });
  });
  await page.goto("/photographer/galleries/empty");
  await expect(
    page.getByText("No photos have been added to this gallery yet."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Refresh photographs" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Photograph pages" }),
  ).toHaveCount(0);
  const notes = await page
    .getByRole("heading", { name: "Notes from the client" })
    .boundingBox();
  const admin = await page
    .getByRole("heading", { name: "Team and settings" })
    .boundingBox();
  const settings = await page
    .getByText("Gallery settings", { exact: true })
    .boundingBox();
  expect(admin?.y ?? 0).toBeGreaterThan(notes?.y ?? 0);
  expect(settings?.y ?? 0).toBeGreaterThan(admin?.y ?? 0);
});

import { expect, type Page, test } from "@playwright/test";

const image = {
  url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'/%3E",
  width: 80,
  height: 80,
};
const photos = Array.from({ length: 24 }, (_, index) => ({
  id: `p${index}`,
  photoId: `p${index}`,
  filename:
    index === 23
      ? "target-portrait.jpg"
      : `portrait-${String(index).padStart(2, "0")}.jpg`,
  status: index === 23 ? "processing" : "active",
  position: index,
  thumbnail: image,
}));
function filtered(url: URL) {
  let rows = photos.filter((photo) =>
    photo.filename
      .toLowerCase()
      .includes(url.searchParams.get("q")?.toLowerCase() ?? ""),
  );
  const status = url.searchParams.get("status");
  if (status && status !== "all")
    rows = rows.filter((photo) => photo.status === status);
  const sort = url.searchParams.get("sort");
  if (sort === "name_desc")
    rows.sort((a, b) => b.filename.localeCompare(a.filename));
  else if (sort === "name_asc")
    rows.sort((a, b) => a.filename.localeCompare(b.filename));
  const offset =
    (Number(url.searchParams.get("page") ?? 1) - 1) *
    Number(url.searchParams.get("limit") ?? 20);
  return {
    data: rows.slice(
      offset,
      offset + Number(url.searchParams.get("limit") ?? 20),
    ),
    meta: { total: rows.length },
  };
}

for (const rememberMe of [false, true]) {
  test(`login visibility is local and remembered sign-in is opt-in (${rememberMe})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: rememberMe ? 1440 : 320, height: 900 });
    let submitted: Record<string, unknown> | undefined;
    await page.route("**/api/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/auth/login")) {
        submitted = route.request().postDataJSON();
        return route.fulfill({
          json: {
            data: {
              authenticated: true,
              user: { userId: "owner", studioId: "studio" },
            },
          },
        });
      }
      if (path.endsWith("/auth/me"))
        return route.fulfill({
          json: {
            data: {
              authenticated: Boolean(submitted),
              user: submitted ? { userId: "owner", studioId: "studio" } : null,
              studios: submitted
                ? [{ studioId: "studio", name: "Studio", role: "owner" }]
                : [],
              selectionRequired: false,
            },
          },
        });
      return route.fulfill({ json: { data: [] } });
    });
    await page.goto("/photographer/login");
    const password = page.getByLabel("Password", { exact: true });
    await password.fill("synthetic-password-only");
    await expect(password).toHaveAttribute("type", "password");
    await page
      .getByRole("button", { name: "Show password", exact: true })
      .click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(password).toHaveValue("synthetic-password-only");
    expect(submitted).toBeUndefined();
    const hide = page.getByRole("button", {
      name: "Hide password",
      exact: true,
    });
    await hide.press("Space");
    await expect(password).toHaveAttribute("type", "password");
    const remember = page.getByRole("checkbox", {
      name: "Remember me (7 days)",
    });
    await expect(remember).not.toBeChecked();
    if (rememberMe) await remember.check();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `/tmp/mjstudio-login-controls-${rememberMe ? 1440 : 320}.png`,
    });
    await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/photographer\/dashboard/);
    expect(submitted).toMatchObject({
      rememberMe,
      email: "owner@example.test",
    });
    expect(
      await page.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain("synthetic-password-only");
  });
}

test("gallery search covers later pages, sorts and clears without opening creation", async ({
  page,
}) => {
  const calls: URL[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/me")
      return route.fulfill({
        json: { data: { user: { userId: "owner", studioId: "studio" } } },
      });
    if (url.pathname === "/api/galleries") {
      calls.push(url);
      let rows = Array.from({ length: 24 }, (_, index) => ({
        id: `g${index}`,
        name: index === 23 ? "Zebra portraits" : `Gallery ${index}`,
        clientName: index === 23 ? "Unique recipient" : "Client",
        publicationStatus: index === 23 ? "published" : "unpublished",
      }));
      rows = rows.filter((row) =>
        `${row.name} ${row.clientName}`
          .toLowerCase()
          .includes(url.searchParams.get("q")?.toLowerCase() ?? ""),
      );
      if (url.searchParams.get("visibility") === "published")
        rows = rows.filter((row) => row.publicationStatus === "published");
      if (url.searchParams.get("sort") === "name_desc")
        rows.sort((a, b) => b.name.localeCompare(a.name));
      const start = (Number(url.searchParams.get("page") ?? 1) - 1) * 20;
      return route.fulfill({
        json: {
          data: rows.slice(start, start + 20),
          meta: { total: rows.length },
        },
      });
    }
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto("/photographer/galleries");
  await page.getByRole("button", { name: "Next page", exact: true }).click();
  await expect(page.getByText(/Page 2 of 2/)).toBeVisible();
  // Filters stay closed until asked for.
  await expect(
    page.getByRole("searchbox", { name: "Search galleries" }),
  ).toBeHidden();
  await page.getByText("Filter and sort galleries", { exact: true }).click();
  await page
    .getByRole("searchbox", { name: "Search galleries" })
    .fill("Unique recipient");
  await page.getByLabel("Gallery visibility").selectOption("published");
  await page
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(page.locator(".gallery-library-card")).toHaveCount(1);
  await expect(page.locator(".gallery-library-card")).toContainText(
    "Zebra portraits",
  );
  expect(calls.at(-1)?.searchParams.get("page")).toBe("1");
  await page
    .getByRole("searchbox", { name: "Search galleries" })
    .fill("missing-name");
  await page
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    page.getByText(
      "No galleries match these filters. Clear filters to see all galleries.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue →", exact: true }),
  ).not.toBeVisible();
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await page.getByLabel("Sort galleries").selectOption("name_desc");
  await page
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    page
      .locator(".gallery-workflow-group")
      .filter({ hasText: "Waiting on client" })
      .locator(".gallery-library-card")
      .first(),
  ).toContainText("Zebra portraits");
});

async function photoPage(page: Page, client: boolean) {
  const calls: URL[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (url.pathname === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (url.pathname.endsWith("/photos/photos")) {
      calls.push(url);
      return route.fulfill({ json: filtered(url) });
    }
    if (url.pathname.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "Not released" } },
      });
    if (url.pathname.endsWith("/selection"))
      return ok({
        status: "draft",
        items: [{ photoId: "p0", selected: true }],
      });
    if (
      ["/selected-photos", "/feedback", "/access", "/editing-requests"].some((suffix) =>
        url.pathname.endsWith(suffix),
      )
    )
      return ok([]);
    if (
      url.pathname === "/api/galleries/photos" ||
      url.pathname === "/api/client/galleries/photos"
    )
      return ok({
      id: "photos",
      name: "Portraits",
      permission: "view_download",
      publicationStatus: "published",
    });
    return ok({});
  });
  await page.goto(
    client ? "/client/gallery/photos" : "/photographer/galleries/photos",
  );
  await page.getByText("Filter and sort photographs", { exact: true }).click();
  return calls;
}
for (const client of [false, true]) {
  test(`photo filtering finds later filenames and preserves context (${client ? "client" : "studio"})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    const calls = await photoPage(page, client);
    await page
      .getByRole("searchbox", { name: "Search photographs" })
      .fill("target");
    if (!client)
      await page.getByLabel("Photo status").selectOption("processing");
    await page.getByLabel("Sort photographs").selectOption("name_desc");
    await page
      .getByRole("button", { name: "Apply filters", exact: true })
      .click();
    await expect
      .poll(() => calls.some((url) => url.searchParams.get("q") === "target"))
      .toBe(true);
    const filteredRequest = calls.findLast(
      (url) => url.searchParams.get("q") === "target",
    );
    if (!filteredRequest) throw new Error("Expected a filtered photo request.");
    expect(filteredRequest.searchParams.get("page")).toBe("1");
    expect(filteredRequest.searchParams.get("sort")).toBe("name_desc");
    if (!client)
      expect(filteredRequest.searchParams.get("status")).toBe("processing");
    if (client) {
      await expect(page.locator(".photo-card")).toHaveCount(1);
      await expect(
        page.getByText("1 selected", { exact: true }).first(),
      ).toBeVisible();
      expect(filteredRequest.searchParams.has("status")).toBe(false);
    } else
      await expect(
        page.getByText("target-portrait.jpg", { exact: true }).first(),
      ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
    await page.screenshot({
      path: `/tmp/mjstudio-collection-${client ? "client" : "studio"}.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Clear filters", exact: true })
      .click();
    await expect.poll(() => calls.at(-1)?.searchParams.get("q")).toBeNull();
    if (client) {
      await expect(
        page.getByRole("button", {
          name: "Selected photograph 1",
          exact: true,
        }),
      ).toHaveAttribute("aria-pressed", "true");
      await page
        .getByRole("searchbox", { name: "Search photographs" })
        .fill("portrait");
      await page
        .getByRole("button", { name: "Apply filters", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Load more photographs", exact: true })
        .click();
      await expect(page.locator(".photo-card")).toHaveCount(24);
      expect(calls.at(-1)?.searchParams.get("page")).toBe("2");
      expect(calls.at(-1)?.searchParams.get("q")).toBe("portrait");
    }
  });
}

test("failed photo filters preserve the old view and choices, then recover", async ({
  page,
}) => {
  await photoPage(page, true);
  let fail = true;
  await page.route(
    "**/api/client/galleries/photos/photos?**",
    async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("q") === "target" && fail) {
        fail = false;
        return route.fulfill({
          status: 503,
          json: { error: { message: "Unavailable" } },
        });
      }
      return route.fulfill({ json: filtered(url) });
    },
  );
  await page
    .getByRole("searchbox", { name: "Search photographs" })
    .fill("target");
  await page
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Could not apply photo filters" }),
  ).toContainText("previous photos and choices are unchanged");
  await expect(
    page.getByText("Filter and sort photographs · Filters applied", {
      exact: true,
    }),
  ).not.toBeVisible();
  await expect(page.locator(".photo-card")).toHaveCount(20);
  await expect(
    page.getByRole("button", { name: "Selected photograph 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(page.locator(".photo-card")).toHaveCount(1);
  await expect(
    page.getByText("1 selected", { exact: true }).first(),
  ).toBeVisible();
});

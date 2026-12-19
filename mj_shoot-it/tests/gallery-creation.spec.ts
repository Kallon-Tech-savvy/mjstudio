import { expect, type Page, test } from "@playwright/test";

const gallery = {
  id: "gallery-augusta",
  clientId: "client-augusta",
  name: "Augusta · Portraits",
  workflowStatus: "draft",
  publicationStatus: "unpublished",
};
const clients = [
  { id: "client-augusta", name: "Augusta", email: "augusta@example.test" },
];

async function studio(
  page: Page,
  options: {
    galleries?: object[];
    failCreate?: boolean;
    loseResponse?: boolean;
    failLoad?: boolean;
    clientPages?: object[][];
    failClientPage?: number;
    clientTotal?: number;
  } = {},
) {
  const posts: unknown[] = [];
  let failCreate = options.failCreate;
  let loseResponse = options.loseResponse;
  let failLoad = options.failLoad;
  let failClientPage = options.failClientPage;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const respond = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { data } });
    if (path === "/api/auth/me")
      return respond({
        user: { userId: "photographer-test", studioId: "studio-test" },
      });
    if (path === "/api/clients") {
      const requestedPage = Number(
        new URL(route.request().url()).searchParams.get("page") ?? 1,
      );
      if (requestedPage === failClientPage) {
        failClientPage = undefined;
        return route.fulfill({
          status: 503,
          json: { error: { message: "Client roster unavailable" } },
        });
      }
      if (options.clientPages)
        return route.fulfill({
          json: {
            data: options.clientPages[requestedPage - 1] ?? [],
            meta: {
              total: options.clientTotal ?? options.clientPages.flat().length,
            },
          },
        });
      return respond(clients);
    }
    if (path === "/api/galleries" && route.request().method() === "POST") {
      posts.push(route.request().postDataJSON());
      if (loseResponse) {
        loseResponse = false;
        return route.abort("failed");
      }
      if (failCreate) {
        failCreate = false;
        return route.fulfill({
          status: 503,
          json: { error: { message: "Studio temporarily unavailable" } },
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
      return respond(gallery, 201);
    }
    if (path === "/api/galleries") {
      if (failLoad) {
        failLoad = false;
        return route.fulfill({
          status: 503,
          json: { error: { message: "Please retry loading" } },
        });
      }
      const query =
        new URL(route.request().url()).searchParams.get("q")?.toLowerCase() ??
        "";
      const rows = (options.galleries ?? []) as Array<{
        name?: string;
        clientName?: string;
      }>;
      return respond(
        rows.filter((row) =>
          `${row.name ?? ""} ${row.clientName ?? ""}`
            .toLowerCase()
            .includes(query),
        ),
      );
    }
    if (path === `/api/galleries/${gallery.id}`) return respond(gallery);
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    return respond([]);
  });
  await page.goto("/photographer/galleries");
  return posts;
}

async function nameShoot(page: Page) {
  await expect(page.getByRole("button", { name: "Continue →" })).toBeDisabled();
  await page
    .getByLabel("Gallery name", { exact: true })
    .fill("  Augusta · Portraits  ");
  await page.getByRole("button", { name: "Continue →" }).click();
  await expect(
    page.getByRole("heading", { name: "Who are we creating for?" }),
  ).toBeFocused();
}

async function chooseAugusta(page: Page) {
  const clientPicker = page.getByRole("combobox", {
    name: "Who is this shoot for?",
  });
  await clientPicker.fill("Augusta");
  await clientPicker.press("ArrowDown");
  await clientPicker.press("Enter");
  await page.getByRole("button", { name: "Continue →" }).click();
}

test("existing client: validate, review, edit, create once and open upload workspace", async ({
  page,
}) => {
  const posts = await studio(page);
  await nameShoot(page);
  await expect(page.getByRole("button", { name: "Continue →" })).toBeDisabled();
  await chooseAugusta(page);
  await expect(
    page.getByText("No client access is issued at this step."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit name" }).click();
  await expect(page.getByLabel("Gallery name", { exact: true })).toHaveValue(
    "  Augusta · Portraits  ",
  );
  await page.getByRole("button", { name: "Continue →" }).click();
  await expect(
    page.getByRole("button", { name: "Change", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue →" }).click();
  await page.getByRole("button", { name: "Create gallery →" }).click();
  await expect(
    page.getByRole("button", { name: "Creating gallery…" }),
  ).toBeDisabled();
  await expect(page).toHaveURL(/gallery-augusta\?created=1#photo-upload$/);
  await expect(
    page.getByRole("heading", { name: "Your gallery is created." }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Add photographs" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Add photographs" }),
  ).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Add photographs" }),
  ).toBeInViewport();
  expect(posts).toEqual([
    {
      requestId: expect.any(String),
      clientId: "client-augusta",
      name: gallery.name,
      expiresAt: null,
    },
  ]);
});

test("new client: validate email, keep entries on failure, retry successfully", async ({
  page,
}) => {
  const posts = await studio(page, { failCreate: true });
  await nameShoot(page);
  await page
    .getByRole("combobox", { name: "Who is this shoot for?" })
    .fill("Mohamed");
  await page.getByRole("option", { name: /Create “Mohamed”/ }).click();
  await page.getByLabel("Email (optional)", { exact: true }).fill("invalid");
  await expect(
    page.getByRole("button", { name: "Use this client" }),
  ).toBeDisabled();
  await page.getByLabel("Email (optional)", { exact: true }).fill("");
  await page.getByRole("button", { name: "Use this client" }).click();
  await page.getByRole("button", { name: "Continue →" }).click();
  await page.getByRole("button", { name: "Create gallery →" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Your entries are still here",
  );
  await expect(page.locator(".creation-review")).toContainText("Mohamed");
  await expect(page.getByRole("button", { name: "Edit name" })).toBeDisabled();
  await page.getByRole("button", { name: "Create gallery →" }).click();
  await expect(page).toHaveURL(/gallery-augusta\?created=1#photo-upload$/);
  expect(posts).toHaveLength(2);
  expect(posts[0]).toEqual(posts[1]);
  expect(posts[1]).toEqual({
    requestId: expect.any(String),
    newClient: { name: "Mohamed" },
    name: gallery.name,
    expiresAt: null,
  });
});

test("new client: record an explicit preferred channel and opt-in", async ({
  page,
}) => {
  const posts = await studio(page);
  await nameShoot(page);
  await page
    .getByRole("combobox", { name: "Who is this shoot for?" })
    .fill("Aminata");
  await page.getByRole("option", { name: /Create “Aminata”/ }).click();
  await page
    .getByLabel("Email (optional)", { exact: true })
    .fill("aminata@example.test");
  await page.getByLabel("Preferred contact channel").selectOption("email");
  await page.getByLabel("Contact consent").selectOption("opted_in");
  await page.getByRole("button", { name: "Use this client" }).click();
  await page.getByRole("button", { name: "Continue →" }).click();
  await page.getByRole("button", { name: "Create gallery →" }).click();
  await expect(page).toHaveURL(/gallery-augusta\?created=1#photo-upload$/);
  expect(posts[0]).toMatchObject({
    newClient: {
      name: "Aminata",
      email: "aminata@example.test",
      preferredContactChannel: "email",
      contactConsentStatus: "opted_in",
    },
  });
});

test("new client: how they found the studio is sent only when chosen", async ({
  page,
}) => {
  const posts = await studio(page);
  await nameShoot(page);
  await page
    .getByRole("combobox", { name: "Who is this shoot for?" })
    .fill("Kofi");
  await page.getByRole("option", { name: /Create “Kofi”/ }).click();
  await page
    .getByLabel("How did they find you? (optional)")
    .selectOption("instagram");
  await page.getByRole("button", { name: "Use this client" }).click();
  await page.getByRole("button", { name: "Continue →" }).click();
  await page.getByRole("button", { name: "Create gallery →" }).click();
  await expect(page).toHaveURL(/gallery-augusta\?created=1#photo-upload$/);
  expect(posts[0]).toMatchObject({
    newClient: { name: "Kofi", inquirySource: "instagram" },
  });
});

test("recent galleries: filter, empty results, and focus the new gallery form", async ({
  page,
}) => {
  await studio(page, { galleries: [{ ...gallery, clientName: "Augusta" }] });
  await expect(
    page.getByRole("link", { name: /Augusta · Portraits/ }),
  ).toBeVisible();
  await page.getByText("Filter and sort galleries", { exact: true }).click();
  await page.getByRole("searchbox").fill("Paul");
  await page
    .getByRole("button", { name: "Apply filters", exact: true })
    .click();
  await expect(
    page.getByText(
      "No galleries match these filters. Clear filters to see all galleries.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "New gallery" }).click();
  await expect(page.getByLabel("Gallery name", { exact: true })).toBeFocused();
});

test("loading error can be retried", async ({ page }) => {
  await studio(page, { failLoad: true });
  await expect(page.getByRole("alert")).toContainText("Please retry loading");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Gallery name", { exact: true })).toBeVisible();
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`layout at ${width}px has no horizontal overflow through all setup steps`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await studio(page);
    const checkWidth = async () =>
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    await checkWidth();
    await nameShoot(page);
    await checkWidth();
    await chooseAugusta(page);
    await expect(page.locator(".creation-stage")).toHaveCSS("opacity", "1");
    await checkWidth();
    if (width !== 768)
      await page.screenshot({
        path: `test-results/gallery-review-${width}.png`,
        fullPage: true,
      });
  });
}

test("lost creation response retries the same attempt without allowing edits", async ({
  page,
}) => {
  const posts = await studio(page, { loseResponse: true });
  await nameShoot(page);
  await chooseAugusta(page);
  await page.getByRole("button", { name: "Create gallery →" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Retry this same attempt",
  );
  await expect(
    page.getByRole("button", { name: "Edit client" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Back", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Create gallery →" }).click();
  await expect(page).toHaveURL(/gallery-augusta\?created=1#photo-upload$/);
  expect(posts).toHaveLength(2);
  expect(posts[0]).toEqual(posts[1]);
  expect((posts[0] as { requestId: string }).requestId).toMatch(
    /^[0-9a-f-]{36}$/,
  );
});

for (const width of [390, 1440]) {
  test(`finds client 101 and creates a gallery without duplicating them (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      id: `client-${index}`,
      name: `Client ${index}`,
    }));
    const posts = await studio(page, {
      clientPages: [firstPage, [{ id: "client-101", name: "Augusta" }]],
    });
    await nameShoot(page);
    await page
      .getByRole("combobox", { name: "Who is this shoot for?" })
      .fill("Augusta");
    await expect(
      page.getByRole("option", { name: "Augusta", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("option", { name: /Create/ })).toHaveCount(0);
    await chooseAugusta(page);
    await page.getByRole("button", { name: "Create gallery →" }).click();
    await expect(page).toHaveURL(/gallery-augusta\?created=1#photo-upload$/);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ clientId: "client-101" });
    expect(posts[0]).not.toHaveProperty("newClient");
  });
}

test("a later client page failure blocks creation and retry loads the complete roster", async ({
  page,
}) => {
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    id: `client-${index}`,
    name: `Client ${index}`,
  }));
  await studio(page, {
    clientPages: [firstPage, [{ id: "client-101", name: "Augusta" }]],
    failClientPage: 2,
  });
  await expect(page.getByRole("alert")).toContainText(
    "Client roster unavailable",
  );
  await expect(page.getByLabel("Gallery name", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await nameShoot(page);
  await page
    .getByRole("combobox", { name: "Who is this shoot for?" })
    .fill("Augusta");
  await expect(
    page.getByRole("option", { name: "Augusta", exact: true }),
  ).toBeVisible();
});

test("a repeated client page fails safely rather than showing a partial roster", async ({
  page,
}) => {
  const clients = Array.from({ length: 100 }, (_, index) => ({
    id: `client-${index}`,
    name: `Client ${index}`,
  }));
  const requestedPages: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/clients")
      requestedPages.push(url.searchParams.get("page") ?? "1");
  });
  await studio(page, { clientPages: [clients, clients], clientTotal: 101 });
  await expect(page.getByRole("alert")).toContainText(
    "client list changed while loading",
  );
  await expect(page.getByLabel("Gallery name", { exact: true })).toHaveCount(0);
  expect(requestedPages).toEqual(["1", "2"]);
});

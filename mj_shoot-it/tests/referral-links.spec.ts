import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const code = "AbCdEfGhIjKl";

async function publicForm(
  page: Page,
  options: { active?: boolean; failSubmit?: boolean } = {},
) {
  const posts: unknown[] = [];
  await page.route("**/api/public/inquiry/**", async (route) => {
    const request = route.request();
    if (options.active === false)
      return route.fulfill({
        status: 404,
        json: {
          error: {
            code: "REFERRAL_LINK_NOT_FOUND",
            message: "This link is no longer active.",
          },
        },
      });
    if (request.method() === "GET")
      return route.fulfill({ json: { data: { studioName: "Aya Studio" } } });
    posts.push(request.postDataJSON());
    if (options.failSubmit)
      return route.fulfill({
        status: 429,
        json: {
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please try again later.",
          },
        },
      });
    return route.fulfill({ status: 201, json: { data: { received: true } } });
  });
  return posts;
}

for (const width of [320, 1440]) {
  test(`a visitor can send an inquiry through a referral link (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const posts = await publicForm(page);
    await page.goto(`/inquire/${code}`);
    await expect(
      page.getByRole("heading", { name: "Contact Aya Studio" }),
    ).toBeVisible();
    // Contact is required; nothing is sent without it.
    await page.getByLabel("Your name").fill("Ama Koroma");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "email address or phone number",
    );
    expect(posts).toEqual([]);
    await page
      .getByLabel("Phone or WhatsApp (with country code)")
      .fill("+23276123456");
    await page
      .getByLabel("What are you looking for? (optional)")
      .fill("Wedding in March");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Thank you.")).toBeVisible();
    expect(posts).toEqual([
      {
        name: "Ama Koroma",
        phone: "+23276123456",
        message: "Wedding in March",
        website: "",
      },
    ]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("the public form is not indexed, shows nothing but the studio name, and hides the honeypot", async ({
  page,
}) => {
  await publicForm(page);
  await page.goto(`/inquire/${code}`);
  await expect(page.getByLabel("Your name")).toBeVisible();
  expect(
    await page.locator('meta[name="robots"]').getAttribute("content"),
  ).toBe("noindex");
  // Honeypot: hidden from assistive technology, unreachable by keyboard, 1px clipped.
  const trap = page.locator("#inquiry-website");
  await expect(trap).toHaveAttribute("tabindex", "-1");
  await expect(
    page.locator('[aria-hidden="true"] #inquiry-website'),
  ).toHaveCount(1);
  const box = await page
    .locator('[aria-hidden="true"]:has(#inquiry-website)')
    .boundingBox();
  expect(box === null || (box.width <= 1 && box.height <= 1)).toBe(true);
  await expect(
    page.getByText(/does not give anyone access to a gallery/),
  ).toBeVisible();
});

test("an inactive link says so and offers no form", async ({ page }) => {
  await publicForm(page, { active: false });
  await page.goto(`/inquire/${code}`);
  await expect(page.getByRole("alert")).toContainText("no longer active");
  await expect(page.getByLabel("Your name")).toHaveCount(0);
});

test("a rate-limited submission shows the error and keeps what was typed", async ({
  page,
}) => {
  await publicForm(page, { failSubmit: true });
  await page.goto(`/inquire/${code}`);
  await page.getByLabel("Your name").fill("Ama");
  await page.getByLabel("Email address").fill("ama@example.test");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("alert")).toContainText("Too many requests");
  await expect(page.getByLabel("Your name")).toHaveValue("Ama");
});

async function studio(page: Page, role: string) {
  let links = [
    {
      id: "l1",
      code,
      name: "Instagram bio",
      source: "instagram",
      createdAt: "2026-12-01T10:00:00Z",
      revokedAt: null,
      inquiryCount: 1,
    },
  ];
  const created: unknown[] = [];
  const revoked: string[] = [];
  const removedInquiries: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { data } });
    if (path === "/api/auth/me")
      return ok({
        authenticated: true,
        user: {
          userId: "u",
          studioId: "s",
          role,
          email: "o@example.test",
          displayName: "Owner",
        },
        studios: [{ studioId: "s", name: "Studio", role }],
        selectionRequired: false,
      });
    if (path === "/api/referrals/links" && request.method() === "GET")
      return ok(links);
    if (path === "/api/referrals/links" && request.method() === "POST") {
      const body = request.postDataJSON();
      created.push(body);
      links = [
        {
          id: "l2",
          code: "ZzYyXxWwVvUu",
          name: body.name,
          source: body.source,
          createdAt: "2026-12-02T10:00:00Z",
          revokedAt: null,
          inquiryCount: 0,
        },
        ...links,
      ];
      return ok(links[0], 201);
    }
    if (
      path.startsWith("/api/referrals/links/") &&
      request.method() === "DELETE"
    ) {
      revoked.push(path);
      links = links.map((l) =>
        path.endsWith(l.id) ? { ...l, revokedAt: "2026-12-03T10:00:00Z" } : l,
      );
      return ok({ revoked: true });
    }
    if (path === "/api/referrals/analytics")
      return ok({
        totals: {
          inquiries: 3,
          clients: 5,
          repeatClients: 1,
          deliveredClients: 2,
        },
        sources: [
          {
            source: "instagram",
            inquiries: 3,
            clients: 3,
            repeatClients: 1,
            deliveredClients: 2,
          },
          {
            source: "unrecorded",
            inquiries: 0,
            clients: 2,
            repeatClients: 0,
            deliveredClients: 0,
          },
        ],
      });
    if (
      path.startsWith("/api/referrals/inquiries/") &&
      request.method() === "DELETE"
    ) {
      removedInquiries.push(path);
      return ok({ removed: true, clientRemoved: true });
    }
    if (path === "/api/referrals/inquiries")
      return ok([
        {
          id: "i1",
          createdAt: "2026-12-02T09:00:00Z",
          message: "Wedding in March",
          clientId: "c1",
          clientName: "Ama Koroma",
          clientEmail: null,
          clientPhone: "+23276123456",
          linkName: "Instagram bio",
          source: "instagram",
        },
      ]);
    return route.fulfill({
      status: 404,
      json: { error: { message: "Not found" } },
    });
  });
  return { created, revoked, removedInquiries };
}

for (const width of [320, 1440]) {
  test(`the owner creates, copies and turns off referral links and reads inquiries (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    const calls = await studio(page, "owner");
    await page.goto("/photographer/inquiries");
    await expect(
      page.getByRole("heading", { name: "Inquiries", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("it never opens a gallery")).toBeVisible();
    await expect(page.getByText("Ama Koroma")).toBeVisible();
    await expect(page.getByText("Wedding in March")).toBeVisible();
    await page.getByText("New referral link", { exact: true }).click();
    await page.getByLabel("Name (for you only)").fill("Wedding partner");
    await page.getByLabel("Source").selectOption("partner_referral");
    await page.getByRole("button", { name: "Create link" }).click();
    await expect(page.getByText("Referral link created.")).toBeVisible();
    expect(calls.created).toEqual([
      { name: "Wedding partner", source: "partner_referral" },
    ]);
    const field = page.getByLabel("Link for Wedding partner", { exact: true });
    await expect(field).toHaveValue(/\/inquire\/ZzYyXxWwVvUu$/);
    await page
      .getByRole("button", { name: "Copy link for Wedding partner" })
      .click();
    await expect(
      page.getByText("Link for “Wedding partner” copied."),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Turn off link Wedding partner" })
      .click();
    await expect(page.getByRole("button", { name: "Keep it" })).toBeFocused();
    await page.getByRole("button", { name: "Yes, turn off" }).click();
    await expect(
      page.getByText("turned off. It no longer accepts inquiries."),
    ).toBeVisible();
    await expect(
      page.getByLabel("Link for Wedding partner", { exact: true }),
    ).toHaveCount(0);
    expect(calls.revoked).toEqual(["/api/referrals/links/l2"]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("people who are not owners or admins get no controls", async ({
  page,
}) => {
  await studio(page, "photographer");
  await page.goto("/photographer/inquiries");
  await expect(
    page.getByText("Only studio owners and admins can manage referral links"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Create link" })).toHaveCount(
    0,
  );
  await expect(page.getByText("Ama Koroma")).toHaveCount(0);
});

const axeTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations.map(
    (violation) => ({
      id: violation.id,
      nodes: violation.nodes.map((node) => node.target.join(" ")),
    }),
  );

for (const width of [320, 768, 1440]) {
  test(`axe finds no WCAG A/AA violations on the public inquiry form and the inquiries page (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await publicForm(page);
    await page.goto(`/inquire/${code}`);
    await expect(page.getByLabel("Your name")).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.unrouteAll();
    await studio(page, "owner");
    await page.goto("/photographer/inquiries");
    await expect(page.getByText("Ama Koroma")).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
}

test("the owner sees which sources bring clients, repeat business and delivered work", async ({
  page,
}) => {
  await studio(page, "owner");
  await page.goto("/photographer/inquiries");
  const table = page.getByRole("table", { name: /by source/ });
  await expect(
    table.getByRole("row", { name: /Instagram 3 3 1 2/ }),
  ).toBeVisible();
  await expect(
    table.getByRole("row", { name: /Not recorded 0 2 0 0/ }),
  ).toBeVisible();
  await expect(table).not.toContainText("Ama");
});

test("the inbox still works when insights cannot be loaded", async ({
  page,
}) => {
  await studio(page, "owner");
  await page.route("**/api/referrals/analytics", (route) =>
    route.fulfill({ status: 500, json: { error: { message: "boom" } } }),
  );
  await page.goto("/photographer/inquiries");
  await expect(page.getByText("Ama Koroma")).toBeVisible();
  await expect(page.getByText("Where your work comes from")).toHaveCount(0);
});

test("the owner can limit the insights to a recent period", async ({
  page,
}) => {
  await studio(page, "owner");
  const ranges: Array<string | null> = [];
  await page.route("**/api/referrals/analytics*", async (route) => {
    ranges.push(new URL(route.request().url()).searchParams.get("range"));
    return route.fulfill({
      json: {
        data: {
          totals: {
            inquiries: 0,
            clients: 1,
            repeatClients: 0,
            deliveredClients: 0,
          },
          sources: [
            {
              source: "walk_in",
              inquiries: 0,
              clients: 1,
              repeatClients: 0,
              deliveredClients: 0,
            },
          ],
        },
      },
    });
  });
  await page.goto("/photographer/inquiries");
  await expect(
    page.getByRole("row", { name: /Walk-in 0 1 0 0/ }),
  ).toBeVisible();
  await page.getByLabel("Period").selectOption("90");
  await expect.poll(() => ranges.at(-1)).toBe("90");
  expect(ranges[0]).toBeNull();
});

test("each inquiry offers the next steps: reply, then create a gallery for that client", async ({
  page,
}) => {
  await studio(page, "owner");
  await page.goto("/photographer/inquiries");
  const reply = page.getByRole("link", {
    name: "Reply on WhatsApp to Ama Koroma",
  });
  await expect(reply).toHaveAttribute("href", "https://wa.me/23276123456");
  await expect(reply).toHaveAttribute("rel", /noopener/);
  await expect(
    page.getByRole("link", { name: "Create gallery for Ama Koroma" }),
  ).toHaveAttribute("href", "/photographer/galleries?client=c1");
  // The core action (the inbox) comes before link management and insights.
  const order = await page.locator("main h2").allTextContents();
  expect(order.slice(0, 3)).toEqual([
    "Recent inquiries",
    "Your referral links",
    "Where your work comes from",
  ]);
});

test("turning a link off asks first and can be cancelled", async ({ page }) => {
  const calls = await studio(page, "owner");
  await page.goto("/photographer/inquiries");
  await page
    .getByRole("button", { name: /^Turn off link/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(
    page.getByRole("button", { name: /^Turn off link/ }).first(),
  ).toBeVisible();
  expect(calls.revoked).toEqual([]);
});

test("with no inquiries and no links the page says what to do first", async ({
  page,
}) => {
  await studio(page, "owner");
  await page.route("**/api/referrals/inquiries", (r) =>
    r.fulfill({ json: { data: [] } }),
  );
  await page.route("**/api/referrals/links", (r) =>
    r.fulfill({ json: { data: [] } }),
  );
  await page.goto("/photographer/inquiries");
  await expect(page.getByText("Create a referral link below")).toBeVisible();
  await expect(page.getByLabel("Name (for you only)")).toBeVisible();
});

test("removing a junk inquiry asks first, explains the client record, and can be cancelled", async ({
  page,
}) => {
  const calls = await studio(page, "owner");
  await page.goto("/photographer/inquiries");
  await page
    .getByRole("button", { name: "Remove inquiry from Ama Koroma" })
    .click();
  await expect(page.getByRole("button", { name: "Keep it" })).toBeFocused();
  await expect(
    page.getByText(/that client record is removed too/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep it" }).click();
  expect(calls.removedInquiries).toEqual([]);
  await page
    .getByRole("button", { name: "Remove inquiry from Ama Koroma" })
    .click();
  await page.getByRole("button", { name: "Yes, remove" }).click();
  await expect(
    page.getByText(/removed, along with the client record it created/),
  ).toBeVisible();
  expect(calls.removedInquiries).toEqual(["/api/referrals/inquiries/i1"]);
});

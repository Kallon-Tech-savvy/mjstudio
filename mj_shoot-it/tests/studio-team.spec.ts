import { expect, type Page, test } from "@playwright/test";

const token = "t".repeat(43);

async function teamFixture(page: Page, role: "owner" | "assistant") {
  const calls = { created: [] as unknown[], revoked: [] as string[] };
  let invitations = [
    {
      id: "inv-1",
      email: "pending@example.test",
      role: "assistant",
      status: "pending",
      createdAt: "2026-12-01T10:00:00Z",
      expiresAt: "2026-12-08T10:00:00Z",
      invitedByName: "Owner",
    },
  ];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const ok = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { data } });
    if (path === "/api/auth/me")
      return ok({
        authenticated: true,
        selectionRequired: false,
        user: {
          userId: "u1",
          email: "me@example.test",
          displayName: "Me",
          studioId: "s1",
          role,
        },
      });
    if (path === "/api/studio/members")
      return ok([
        {
          id: "m1",
          userId: "u1",
          email: "me@example.test",
          displayName: "Me",
          role,
        },
      ]);
    if (path === "/api/studio/invitations" && method === "GET")
      return ok(invitations);
    if (path === "/api/studio/invitations" && method === "POST") {
      const body = request.postDataJSON();
      calls.created.push(body);
      invitations = [
        { ...invitations[0], id: "inv-2", email: body.email, role: body.role },
        ...invitations,
      ];
      return ok({ id: "inv-2", email: body.email, role: body.role }, 201);
    }
    if (path.startsWith("/api/studio/invitations/") && method === "DELETE") {
      calls.revoked.push(path.split("/").pop() ?? "");
      invitations = invitations.map((item) =>
        item.id === "inv-1" ? { ...item, status: "revoked" } : item,
      );
      return ok({ revoked: true });
    }
    return route.fulfill({ status: 404, json: { error: {} } });
  });
  return calls;
}

for (const width of [320, 1440]) {
  test(`owner invites and withdraws without leaving the team page (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await teamFixture(page, "owner");
    await page.goto("/photographer/team");
    await expect(
      page.getByRole("heading", { name: "Studio team", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByText(/see a client gallery when the studio/),
    ).toBeVisible();
    await page.getByLabel("Email address").fill("new@example.test");
    await page.getByLabel("Role").selectOption("photographer");
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(
      page.getByText("Invitation sent to new@example.test"),
    ).toBeVisible();
    expect(calls.created).toEqual([
      { email: "new@example.test", role: "photographer" },
    ]);
    await page
      .getByRole("button", {
        name: "Withdraw invitation for pending@example.test",
      })
      .click();
    await expect(
      page.getByText("Invitation for pending@example.test withdrawn."),
    ).toBeVisible();
    expect(calls.revoked).toEqual(["inv-1"]);
    await expect(
      page.getByRole("button", { name: /Withdraw invitation for pending/ }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("members without management rights cannot invite", async ({ page }) => {
  await teamFixture(page, "assistant");
  await page.goto("/photographer/team");
  await expect(
    page.getByText("Only studio owners and admins can invite people."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send invitation" }),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Invitations" })).toHaveCount(
    0,
  );
});

test("a new person joins from a private link and the secret leaves the address bar", async ({
  page,
}) => {
  let accepted: unknown = null;
  await page.route("**/api/auth/invitation/inspect", (route) =>
    route.fulfill({
      json: {
        data: {
          email: "new@example.test",
          role: "assistant",
          studioName: "Synthetic studio",
          expiresAt: "2026-12-08T10:00:00Z",
          state: "new_account",
        },
      },
    }),
  );
  await page.route("**/api/auth/invitation/accept", (route) => {
    accepted = route.request().postDataJSON();
    return route.fulfill({
      status: 201,
      json: {
        data: {
          accepted: true,
          studioName: "Synthetic studio",
          role: "assistant",
        },
      },
    });
  });
  await page.goto(`/photographer/join#token=${token}`);
  await expect(
    page.getByRole("heading", { name: "Join Synthetic studio" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/photographer\/join$/);
  await expect(
    page.getByText("does not give you access to any client gallery").first(),
  ).toBeVisible();
  await page.getByLabel("Your name").fill("New assistant");
  await page
    .getByLabel("Choose a password", { exact: true })
    .fill("synthetic-password-one");
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("synthetic-password-two");
  await page.getByRole("button", { name: "Join studio" }).click();
  await expect(page.getByText("Passwords do not match.")).toBeVisible();
  expect(accepted).toBeNull();
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("synthetic-password-one");
  await page.getByRole("button", { name: "Join studio" }).click();
  await expect(
    page.getByRole("heading", { name: "You have joined Synthetic studio" }),
  ).toBeVisible();
  expect(accepted).toEqual({
    token,
    displayName: "New assistant",
    password: "synthetic-password-one",
  });
});

test("an expired or missing invitation explains what to do", async ({
  page,
}) => {
  await page.route("**/api/auth/invitation/inspect", (route) =>
    route.fulfill({
      status: 404,
      json: {
        error: {
          code: "INVITATION_INVALID",
          message:
            "This invitation has expired, been withdrawn or already been used. Ask the studio to send a new one.",
        },
      },
    }),
  );
  await page.goto(`/photographer/join#token=${token}`);
  await expect(page.getByRole("alert")).toContainText(
    "Ask the studio to send a new one",
  );
  await page.goto("/photographer/join");
  await expect(page.getByRole("alert")).toContainText(
    "Use the full link from your invitation email",
  );
});

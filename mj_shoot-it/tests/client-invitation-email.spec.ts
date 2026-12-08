import { expect, type Page, test } from "@playwright/test";

async function workspace(page: Page, outcome: "sent" | "no-email") {
  const calls: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "u1", studioId: "s1" } });
    if (path === "/api/galleries/mail-gallery/access/resend") {
      calls.push(request.method());
      if (outcome === "no-email")
        return route.fulfill({
          status: 422,
          json: {
            error: {
              code: "CLIENT_EMAIL_REQUIRED",
              message:
                "Add an email address to this client before sending an invitation.",
            },
          },
        });
      return ok({
        sent: true,
        accessId: "a2",
        pin: "482913",
        permission: "view",
        expiresAt: null,
        sentTo: "c***@example.test",
      });
    }
    if (path.endsWith("/access"))
      return ok([
        { id: "a1", expiresAt: null, revokedAt: null, permission: "view" },
      ]);
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (path === "/api/galleries/mail-gallery")
      return ok({
        id: "mail-gallery",
        clientId: "client",
        name: "Mail gallery",
        publicationStatus: "published",
        workflowStatus: "reviewing",
      });
    return ok([]);
  });
  await page.goto("/photographer/galleries/mail-gallery");
  return calls;
}

for (const width of [320, 1440]) {
  test(`emails the invitation and shows the PIN once (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await workspace(page, "sent");
    await page
      .getByRole("button", { name: "Email invitation to client" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Link sent to c***@example.test" }),
    ).toBeVisible();
    await expect(page.getByLabel("Client PIN")).toHaveValue("482913");
    await expect(
      page.getByText("The link is in the email. The PIN is not."),
    ).toBeVisible();
    // No link field: the secret never reaches the photographer's screen.
    await expect(
      page.getByLabel("Client access link", { exact: true }),
    ).toHaveCount(0);
    expect(calls).toEqual(["POST"]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("explains when the client has no email address", async ({ page }) => {
  await workspace(page, "no-email");
  await page
    .getByRole("button", { name: "Email invitation to client" })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "Add an email address to this client before sending an invitation.",
  );
  await expect(page.getByLabel("Client PIN")).toHaveCount(0);
});

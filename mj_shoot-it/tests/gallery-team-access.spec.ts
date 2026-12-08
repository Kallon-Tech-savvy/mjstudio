import { expect, type Page, test } from "@playwright/test";

const owner = {
  userId: "u-owner",
  displayName: "Gallery owner",
  email: "owner@example.test",
  role: "owner",
  sharedAt: "2026-12-01T10:00:00Z",
};
const studioPeople = [
  {
    id: "m1",
    userId: "u-owner",
    email: "owner@example.test",
    displayName: "Gallery owner",
    role: "owner",
  },
  {
    id: "m2",
    userId: "u-help",
    email: "help@example.test",
    displayName: "Helpful assistant",
    role: "assistant",
  },
];

async function workspace(page: Page, canManage: boolean) {
  let members = [owner] as Record<string, unknown>[];
  const calls = {
    granted: [] as unknown[],
    changed: [] as unknown[],
    removed: [] as string[],
  };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const ok = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "u-owner", studioId: "studio" } });
    if (path === "/api/studio/members") return ok(studioPeople);
    if (path === "/api/galleries/team-gallery/members") {
      if (!canManage)
        return route.fulfill({
          status: 403,
          json: {
            error: {
              code: "FORBIDDEN",
              message:
                "Permission gallery.members.manage is not granted for this gallery role.",
            },
          },
        });
      if (method === "POST") {
        const body = request.postDataJSON();
        calls.granted.push(body);
        members = [
          ...members,
          {
            userId: body.userId,
            displayName: "Helpful assistant",
            email: "help@example.test",
            role: body.role,
            sharedAt: "2026-12-02T10:00:00Z",
          },
        ];
        return ok(body, 201);
      }
      return ok(members);
    }
    if (path.startsWith("/api/galleries/team-gallery/members/")) {
      const userId = path.split("/").pop() ?? "";
      if (method === "PATCH") {
        const body = request.postDataJSON();
        calls.changed.push(body);
        members = members.map((m) =>
          m.userId === userId ? { ...m, role: body.role } : m,
        );
        return ok({ userId, role: body.role });
      }
      calls.removed.push(userId);
      members = members.filter((m) => m.userId !== userId);
      return ok({ removed: true });
    }
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (path === "/api/galleries/team-gallery")
      return ok({
        id: "team-gallery",
        clientId: "c",
        name: "Team gallery",
        publicationStatus: "unpublished",
        workflowStatus: "draft",
      });
    return ok([]);
  });
  await page.goto("/photographer/galleries/team-gallery");
  return calls;
}

for (const width of [320, 1440]) {
  test(`the gallery owner shares, changes and removes team access (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const calls = await workspace(page, true);
    await expect(
      page.getByRole("heading", { name: "Who can work on this gallery" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Studio members only see a gallery after you add them here.",
      ),
    ).toBeVisible();

    await page.getByLabel("Studio member").selectOption("u-help");
    await page.locator("#team-access-role").selectOption("uploader");
    await expect(
      page.getByText("Assistants can view the gallery and add photographs."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Add to gallery" }).click();
    await expect(
      page.getByText("Helpful assistant can now open this gallery."),
    ).toBeVisible();
    expect(calls.granted).toEqual([{ userId: "u-help", role: "uploader" }]);

    await page
      .getByLabel("Role for Helpful assistant")
      .selectOption("collaborator");
    await expect(
      page.getByText("Helpful assistant is now editor."),
    ).toBeVisible();
    expect(calls.changed).toEqual([{ role: "collaborator" }]);

    await page
      .getByRole("button", {
        name: "Remove Helpful assistant from this gallery",
      })
      .click();
    await expect(
      page.getByText("Helpful assistant can no longer open this gallery."),
    ).toBeVisible();
    expect(calls.removed).toEqual(["u-help"]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("people who cannot manage sharing see no team access section", async ({
  page,
}) => {
  await workspace(page, false);
  await expect(
    page.getByRole("heading", { name: "Team gallery" }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Who can work on this gallery" }),
  ).toHaveCount(0);
});

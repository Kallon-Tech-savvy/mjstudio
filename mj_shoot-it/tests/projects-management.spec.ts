import { expect, type Page, test } from "@playwright/test";

const project = {
  id: "project-1",
  studioId: "studio-1",
  clientId: "client-1",
  clientName: "Sample client",
  name: "Wedding collection",
  status: "active",
  galleryCount: 1,
};

async function projectFixture(
  page: Page,
  role: "owner" | "photographer" = "owner",
) {
  let linked = role === "photographer";
  let status = "active";
  const actions = { linked: 0, unlinked: 0, statusUpdates: 0 };

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const ok = (data: unknown, meta?: object) =>
      route.fulfill({ json: { data, ...(meta ? { meta } : {}) } });

    if (path === "/api/auth/me")
      return ok({
        authenticated: true,
        selectionRequired: false,
        user: {
          userId: "user-1",
          email: "member@example.test",
          displayName: "Studio member",
          studioId: "studio-1",
          role,
        },
      });

    if (path === "/api/clients")
      return ok([{ clientId: "client-1", name: "Sample client" }], {
        total: 1,
      });

    if (path === "/api/galleries")
      return ok(
        [
          {
            galleryId: "gallery-1",
            clientId: "client-1",
            name: "Ceremony photographs",
            status: "published",
          },
          {
            galleryId: "gallery-2",
            clientId: "client-2",
            name: "Another client gallery",
            status: "published",
          },
          {
            galleryId: "gallery-3",
            clientId: "client-1",
            projectId: "another-project",
            name: "Already assigned gallery",
            status: "published",
          },
        ],
        { total: 3 },
      );

    if (path === "/api/projects" && method === "GET")
      return ok([{ ...project, status }], { total: 1 });

    if (path === "/api/projects" && method === "POST")
      return route.fulfill({
        status: 201,
        json: {
          data: {
            id: "project-1",
            studioId: "studio-1",
            clientId: "client-1",
            name: request.postDataJSON().name,
            status: "active",
            galleryCount: 0,
          },
        },
      });

    if (path === "/api/projects/project-1" && method === "GET")
      return ok({
        ...project,
        status,
        galleries: linked
          ? [
              {
                id: "gallery-1",
                name: "Ceremony photographs",
                publicationStatus: "published",
              },
            ]
          : [],
        delivery: {
          state: linked ? "in_progress" : "not_started",
          releasedCount: 0,
          galleryCount: linked ? 1 : 0,
        },
        activity: [
          {
            id: "event-2",
            eventType: "project_status_changed",
            details: { from: "active", to: "completed" },
            createdAt: "2026-12-06T10:00:00.000Z",
            actorName: "Studio Owner",
          },
          {
            id: "event-1",
            eventType: "project_created",
            details: { name: "Wedding collection" },
            createdAt: "2026-12-05T09:00:00.000Z",
            actorName: "Studio Owner",
          },
        ],
      });

    if (path === "/api/projects/project-1" && method === "PATCH") {
      status = request.postDataJSON().status;
      actions.statusUpdates += 1;
      return ok({ ...project, status });
    }

    if (
      path === "/api/projects/project-1/galleries/gallery-1" &&
      method === "PUT"
    ) {
      linked = true;
      actions.linked += 1;
      return ok({ projectId: "project-1", galleryId: "gallery-1" });
    }

    if (
      path === "/api/projects/project-1/galleries/gallery-1" &&
      method === "DELETE"
    ) {
      linked = false;
      actions.unlinked += 1;
      return ok({
        projectId: "project-1",
        galleryId: "gallery-1",
        unlinked: true,
      });
    }

    return ok([]);
  });

  return actions;
}

test("studio managers can create a project, link a client gallery and explicitly unlink it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const actions = await projectFixture(page);
  await page.goto("/photographer/projects");

  await expect(
    page.getByRole("heading", { name: "Projects", exact: true }),
  ).toBeVisible();
  await page.getByText("New project", { exact: true }).click();
  await page.getByLabel("Project name").fill("Wedding collection");
  await page.getByLabel(/Client/).selectOption("client-1");
  await page.getByRole("button", { name: "Create project" }).click();

  await expect(page).toHaveURL(/\/photographer\/projects\/project-1$/);
  await expect(
    page
      .getByRole("heading", { name: "Wedding collection", exact: true })
      .first(),
  ).toBeVisible();
  await expect(page.getByText("Client: Sample client")).toBeVisible();
  await expect(page.getByText("Delivery not started")).toBeVisible();
  const activity = page.getByRole("region", { name: "Recent activity" });
  await expect(
    activity.getByText(
      "Studio Owner changed the status from active to completed.",
    ),
  ).toBeVisible();
  await expect(
    activity.getByText("Studio Owner created the project."),
  ).toBeVisible();

  const gallerySelect = page.getByLabel("Add a gallery for this client");
  await expect(gallerySelect.locator("option")).toHaveCount(2);
  await expect(
    gallerySelect.locator("option").filter({
      hasText: "Already assigned gallery",
    }),
  ).toHaveCount(0);
  await gallerySelect.selectOption("gallery-1");
  await page.getByRole("button", { name: "Add gallery" }).click();
  await expect(
    page.getByRole("link", { name: "Ceremony photographs" }),
  ).toBeVisible();
  await expect(page.getByText("Delivery in progress")).toBeVisible();
  await expect(page.getByText("0 of 1 released to the client")).toBeVisible();
  expect(actions.linked).toBe(1);

  await page.getByRole("button", { name: "Unlink" }).click();
  await expect(page.getByText("Remove this link?")).toBeVisible();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(
    page.getByText("No linked galleries are visible in this project yet."),
  ).toBeVisible();
  expect(actions.unlinked).toBe(1);

  await page.getByLabel("Project status").selectOption("completed");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("Project status updated.")).toBeVisible();
  expect(actions.statusUpdates).toBe(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("photographers can view projects but cannot manage project status or gallery links", async ({
  page,
}) => {
  await projectFixture(page, "photographer");
  await page.goto("/photographer/projects");

  await expect(
    page.getByRole("link", { name: /Wedding collection/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Wedding collection/ }).click();
  await expect(
    page.getByRole("heading", { name: "Wedding collection", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "You can view this project. Only studio owners and admins can change project details or gallery links.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ceremony photographs" }),
  ).toBeVisible();
  await expect(page.getByLabel("Project status")).toHaveCount(0);
  await expect(page.getByLabel("Add a gallery for this client")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Unlink" })).toHaveCount(0);
});

test("the project list puts active work first, and a project offers a Create gallery shortcut", async ({
  page,
}) => {
  const base = {
    studioId: "s1",
    clientId: "client-1",
    clientName: "Ama Koroma",
    galleryCount: 1,
  };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const send = (data: unknown, meta?: unknown) =>
      route.fulfill({ json: { data, meta } });
    if (path === "/api/auth/me")
      return send({
        authenticated: true,
        user: {
          userId: "u",
          studioId: "s1",
          role: "owner",
          email: "o@example.test",
          displayName: "Owner",
        },
        studios: [{ studioId: "s1", name: "Studio", role: "owner" }],
        selectionRequired: false,
      });
    if (path === "/api/projects")
      return send(
        [
          {
            ...base,
            projectId: "p-old",
            name: "Old archive",
            status: "archived",
          },
          {
            ...base,
            projectId: "p-live",
            name: "Live wedding",
            status: "active",
          },
        ],
        { total: 2 },
      );
    if (path === "/api/projects/p-live")
      return send({
        ...base,
        projectId: "p-live",
        name: "Live wedding",
        status: "active",
        galleries: [],
        activity: [],
      });
    if (path === "/api/clients")
      return send([{ id: "client-1", name: "Ama Koroma" }], { total: 1 });
    return send([], { total: 0 });
  });
  await page.goto("/photographer/projects");
  await expect(page.locator(".project-row")).toHaveCount(2);
  const names = await page.locator(".project-row strong").allTextContents();
  expect(names).toEqual(["Live wedding", "Old archive"]);
  await page.getByRole("link", { name: /Live wedding/ }).click();
  await expect(
    page.getByRole("link", { name: "Create gallery for Ama Koroma" }),
  ).toHaveAttribute("href", "/photographer/galleries?client=client-1");
});

import { expect, test } from "@playwright/test";

const photo = {
  photoId: "photo-1",
  position: 0,
  thumbnail: { url: "/photo.svg", width: 80, height: 80 },
};

test("a client sees portfolio permission off by default, can turn it on and off, and nothing is public", async ({
  page,
}) => {
  const approved = new Set<string>();
  const puts: unknown[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/portfolio-consent") && request.method() === "GET")
      return ok(
        [...approved].map((photoId) => ({
          photoId,
          decidedAt: "2026-12-09T10:00:00Z",
        })),
      );
    if (path.endsWith("/portfolio-consent") && request.method() === "PUT") {
      const body = request.postDataJSON() as { approved: boolean };
      puts.push(body);
      if (body.approved) approved.add("photo-1");
      else approved.delete("photo-1");
      return ok({ photoId: "photo-1", approved: body.approved });
    }
    if (path.endsWith("/photos/photo-1"))
      return ok({
        photoId: "photo-1",
        position: 0,
        preview: { url: "/photo.svg", width: 80, height: 80 },
        recommended: false,
      });
    if (path.endsWith("/photos")) return ok([photo]);
    if (path.endsWith("/selection")) return ok({ status: "draft", items: [] });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    return ok({ name: "Portrait session", permission: "view_download" });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/client/gallery/test");
  await page
    .getByRole("button", { name: "Open photograph 1", exact: true })
    .click();
  const box = page.getByRole("checkbox", {
    name: "The studio may show this photograph in its portfolio",
  });
  await expect(box).not.toBeChecked();
  await expect(page.getByText("nothing is published from here")).toBeVisible();
  await box.click();
  await expect(box).toBeChecked();
  expect(puts).toEqual([{ approved: true }]);
  await box.click();
  await expect(box).not.toBeChecked();
  expect(puts).toEqual([{ approved: true }, { approved: false }]);
});

test("a failed save leaves the choice off and says so", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/portfolio-consent"))
      return request.method() === "GET"
        ? ok([])
        : route.fulfill({
            status: 503,
            json: { error: { message: "Try again soon." } },
          });
    if (path.endsWith("/photos/photo-1"))
      return ok({
        photoId: "photo-1",
        position: 0,
        preview: { url: "/photo.svg", width: 80, height: 80 },
        recommended: false,
      });
    if (path.endsWith("/photos")) return ok([photo]);
    if (path.endsWith("/selection")) return ok({ status: "draft", items: [] });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    return ok({ name: "Portrait session", permission: "view_download" });
  });
  await page.goto("/client/gallery/test");
  await page
    .getByRole("button", { name: "Open photograph 1", exact: true })
    .click();
  const box = page.getByRole("checkbox", { name: /may show this photograph/ });
  await box.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Try again soon." }),
  ).toBeVisible();
  await expect(box).not.toBeChecked();
});

test("the owner sees approved photographs and can withdraw but not add", async ({
  page,
}) => {
  let rows = [
    { photoId: "p1", filename: "bride.jpg", decidedAt: "2026-12-09T10:00:00Z" },
  ];
  const deletes: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "u1", studioId: "s1" } });
    if (path.endsWith("/portfolio-consent") && request.method() === "GET")
      return ok(rows);
    if (path.includes("/portfolio-consent/") && request.method() === "DELETE") {
      deletes.push(path);
      rows = [];
      return ok({ photoId: "p1", approved: false });
    }
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (path === "/api/galleries/consent-gallery")
      return ok({
        id: "consent-gallery",
        clientId: "c",
        name: "Wedding",
        publicationStatus: "published",
        workflowStatus: "reviewing",
      });
    return ok([]);
  });
  await page.goto("/photographer/galleries/consent-gallery");
  await expect(
    page.getByRole("heading", { name: "Portfolio permissions" }),
  ).toBeVisible();
  await expect(page.getByText("Only the client can grant it.")).toBeVisible();
  await expect(page.getByText(/bride\.jpg/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Approve|Add/ })).toHaveCount(
    0,
  );
  await page
    .getByRole("button", {
      name: "Withdraw portfolio permission for bride.jpg",
    })
    .click();
  await expect(page.getByText("No photographs approved yet.")).toBeVisible();
  expect(deletes).toEqual([
    "/api/galleries/consent-gallery/portfolio-consent/p1",
  ]);
});

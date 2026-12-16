import { expect, type Page, test } from "@playwright/test";

const client = {
  clientId: "client-aminata",
  name: "Aminata Koroma",
  email: "aminata@example.test",
  phone: "+23276123456",
  preferredContactChannel: "email",
  contactConsentStatus: "opted_in",
};

async function studio(page: Page, role: string, repeat = true) {
  const posts: unknown[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const send = (data: unknown, meta?: unknown) =>
      route.fulfill({ json: { data, meta } });
    if (url.pathname === "/api/auth/me")
      return send({
        authenticated: true,
        user: {
          userId: "user-1",
          studioId: "studio-1",
          role,
          email: "studio@example.test",
          displayName: "Studio",
        },
        studios: [{ studioId: "studio-1", name: "Studio", role }],
        selectionRequired: false,
      });
    if (url.pathname === "/api/clients") return send([client], { total: 1 });
    if (url.pathname === `/api/clients/${client.clientId}/history`)
      return send({
        summary: {
          galleryCount: repeat ? 1 : 0,
          deliveredCount: repeat ? 1 : 0,
          firstGalleryAt: repeat ? "2026-10-01T10:00:00Z" : null,
          lastDeliveredAt: null,
          isRepeatClient: repeat,
          inquirySource: null,
        },
        engagements: [],
      });
    if (
      url.pathname === "/api/galleries" &&
      route.request().method() === "POST"
    ) {
      posts.push(route.request().postDataJSON());
      return send({ galleryId: "g-new", id: "g-new", name: "Baby shoot" });
    }
    if (url.pathname === "/api/galleries") return send([], { total: 1 });
    return route.fulfill({ status: 404, json: { error: { message: "no" } } });
  });
  return posts;
}

test("an owner books another shoot for a returning client without granting access", async ({
  page,
}) => {
  const posts = await studio(page, "owner");
  await page.goto("/photographer/clients");
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  await page
    .getByRole("link", { name: "Create gallery for Aminata Koroma" })
    .click();
  await expect(page).toHaveURL(
    /\/photographer\/galleries\?client=client-aminata/,
  );
  await page.getByLabel("Gallery name").fill("Baby shoot");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator(".creation-review")).toContainText(
    "Aminata KoromaExisting client",
  );
  await expect(page.getByText("No client access is issued")).toBeVisible();
  await page.getByRole("button", { name: /Create gallery/ }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    clientId: "client-aminata",
    name: "Baby shoot",
  });
  expect(JSON.stringify(posts[0])).not.toMatch(/pin|token|access/i);
});

test("a photographer without manager rights is not offered a new gallery", async ({
  page,
}) => {
  await studio(page, "photographer");
  await page.goto("/photographer/clients");
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  await expect(page.getByText("Relationship history")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Create gallery for/ }),
  ).toHaveCount(0);
});

test("an unknown client in the link opens a blank creator", async ({
  page,
}) => {
  await studio(page, "owner");
  await page.goto("/photographer/galleries?client=missing");
  await page.getByRole("button", { name: "New gallery" }).click();
  await page.getByLabel("Gallery name").fill("Test");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.locator(".summary-client, .creation-review"),
  ).not.toContainText("Aminata");
});

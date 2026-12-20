import { expect, test } from "@playwright/test";

test("the inquiries page still works when the insights response is malformed", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const send = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return send({
        authenticated: true,
        user: {
          userId: "u1",
          studioId: "s1",
          role: "owner",
          email: "studio@example.test",
          displayName: "Studio",
        },
        studios: [{ studioId: "s1", name: "Studio", role: "owner" }],
        selectionRequired: false,
      });
    if (path === "/api/referrals/links") return send([]);
    if (path === "/api/referrals/inquiries")
      return send([
        {
          id: "i1",
          createdAt: "2026-12-18T09:00:00Z",
          message: "Are you free in February?",
          clientId: "c9",
          clientName: "Mariama Sesay",
          clientEmail: null,
          clientPhone: "+23277000111",
          linkName: "Instagram bio",
          source: "instagram",
        },
      ]);
    // Deliberately missing `totals` and `sources`.
    if (path === "/api/referrals/analytics") return send({});
    return route.fulfill({ status: 404, json: { error: { message: "no" } } });
  });
  await page.goto("/photographer/inquiries");
  await expect(page.getByText("Mariama Sesay")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a paused referral link says so and the rest of the page still works", async ({
  page,
}) => {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const send = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return send({
        authenticated: true,
        user: {
          userId: "u1",
          studioId: "s1",
          role: "owner",
          email: "studio@example.test",
          displayName: "Studio",
        },
        studios: [{ studioId: "s1", name: "Studio", role: "owner" }],
        selectionRequired: false,
      });
    if (path === "/api/referrals/links")
      return send([
        {
          id: "l1",
          code: "AbCdEfGhIjKl",
          name: "Leaked link",
          source: "other",
          createdAt: "2026-12-01T10:00:00Z",
          revokedAt: null,
          inquiryCount: 80,
          paused: true,
        },
        {
          id: "l2",
          code: "ZyXwVuTsRqPo",
          name: "Instagram bio",
          source: "instagram",
          createdAt: "2026-12-01T10:00:00Z",
          revokedAt: null,
          inquiryCount: 2,
          paused: false,
        },
      ]);
    if (path === "/api/referrals/inquiries") return send([]);
    if (path === "/api/referrals/analytics")
      return send({ totals: {}, sources: [] });
    return route.fulfill({ status: 404, json: { error: { message: "no" } } });
  });
  await page.goto("/photographer/inquiries");
  await expect(page.getByRole("status")).toContainText("daily limit");
  await expect(page.getByRole("status")).toHaveCount(1);
});

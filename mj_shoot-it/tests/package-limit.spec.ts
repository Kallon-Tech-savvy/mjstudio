import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const photos = [0, 1, 2].map((i) => ({
  photoId: `p${i}`,
  position: i,
  filename: `photo-${i + 1}.jpg`,
  thumbnail: {
    url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'/%3E",
    width: 80,
    height: 80,
  },
}));

async function open(
  page: import("@playwright/test").Page,
  state: {
    status: "draft" | "submitted" | "sent_back";
    approved?: boolean;
    limit: number;
    sentBackReason?: string;
    editingRequests?: Array<{
      id: string;
      photoId: string;
      requestType: "retouch";
      message: string;
      status: "submitted" | "approved" | "rejected" | "completed";
      decisionNote?: string | null;
      createdAt: string;
      updatedAt: string;
    }>;
  },
) {
  const calls: string[] = [];
  const selected = ["p0", "p1", "p2"];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/selection/reopen")) {
      calls.push("reopen");
      state.status = "draft";
      return ok({ id: "s", status: "draft" });
    }
    if (path.endsWith("/editing-requests"))
      return ok(state.editingRequests ?? []);
    if (path.endsWith("/selection"))
      return ok({
        id: "s",
        status: state.status,
        approvedAt: state.approved ? "2026-12-24T10:00:00Z" : null,
        sentBackReason: state.sentBackReason ?? null,
        selectionLimit: state.limit,
        items: selected.map((photoId) => ({ photoId, selected: true })),
      });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    if (path.match(/\/photos\/p\d$/))
      return ok({ ...photos[0], preview: photos[0].thumbnail });
    if (path.endsWith("/photos")) return ok(photos);
    return ok({
      id: "pkg",
      name: "Package gallery",
      permission: "view",
      selectionEnabled: true,
      selectionLimit: state.limit,
    });
  });
  await page.goto("/client/gallery/pkg");
  return calls;
}

for (const width of [320, 1280]) {
  test(`over the package: Send is blocked with a plain notice (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, { status: "draft", limit: 2 });
    await expect(page.getByText("3 of 2 selected")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(
      "Your package includes 2 photos. Remove 1 to send, or talk to your photographer",
    );
    await expect(
      page.getByRole("button", { name: "Send my picks" }),
    ).toBeDisabled();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
}

test("within the package Send is allowed and shows N of limit", async ({
  page,
}) => {
  await open(page, { status: "draft", limit: 3 });
  await expect(page.getByText("3 of 3 selected")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send my picks" }),
  ).toBeEnabled();
});

test("a sent selection can be taken back until it is approved", async ({
  page,
}) => {
  const calls = await open(page, { status: "submitted", limit: 5 });
  await expect(page.getByRole("button", { name: "Send my picks" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Change my choices" }).click();
  await expect(
    page.getByRole("button", { name: "Send my picks" }),
  ).toBeEnabled();
  expect(calls).toEqual(["reopen"]);
});

test("an approved selection cannot be reopened", async ({ page }) => {
  await open(page, { status: "submitted", approved: true, limit: 5 });
  await expect(
    page.getByRole("button", { name: "Change my choices" }),
  ).toHaveCount(0);
});

test("a sent-back selection shows the reason and can be revised", async ({
  page,
}) => {
  const calls = await open(page, {
    status: "sent_back",
    limit: 5,
    sentBackReason: "Please add the group photo.",
  });
  await expect(
    page.getByText(
      "Your photographer sent your picks back: Please add the group photo.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Change my choices" }).click();
  await expect(
    page.getByRole("button", { name: "Send my picks" }),
  ).toBeEnabled();
  expect(calls).toEqual(["reopen"]);
});

test("a submitted retouch request shows its server-backed status", async ({
  page,
}) => {
  await open(page, {
    status: "draft",
    limit: 5,
    editingRequests: [
      {
        id: "request-1",
        photoId: "p0",
        requestType: "retouch",
        message: "Please soften the background.",
        status: "submitted",
        createdAt: "2026-12-24T10:00:00Z",
        updatedAt: "2026-12-24T10:00:00Z",
      },
    ],
  });
  await page.getByRole("button", { name: "Request retouch for photograph 1" }).click();
  await expect(page.getByText("Waiting for photographer")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send request" }),
  ).toHaveCount(0);
});

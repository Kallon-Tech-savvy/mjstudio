import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const shape = (width: number, height: number) => ({
  url: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#d9cfbd"/></svg>`,
  )}`,
  width,
  height,
});

async function open(
  page: Page,
  options: { fail?: boolean; selectionEnabled?: boolean } = {},
) {
  const calls: string[] = [];
  let status = "draft";
  const picked = new Set<string>();
  const photos = [0, 1, 2].map((index) => ({
    photoId: `p${index}`,
    position: index,
    filename: `photo-${index + 1}.jpg`,
    thumbnail: shape(800, 600),
  }));
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    const toggle = path.match(/\/photos\/(p\d)\/selection$/);
    if (toggle) {
      if (request.method() === "PUT") picked.add(toggle[1]);
      else picked.delete(toggle[1]);
      return ok({ photoId: toggle[1], selected: picked.has(toggle[1]) });
    }
    if (path.endsWith("/selection/submit")) {
      calls.push("submit");
      if (options.fail)
        return route.fulfill({
          status: 503,
          json: { error: { message: "Please try again in a moment." } },
        });
      status = "submitted";
      return ok({
        id: "s",
        status,
        submittedAt: "2026-12-21T10:00:00Z",
        selectedCount: picked.size,
      });
    }
    if (path.endsWith("/selection"))
      return ok({
        status,
        items: [...picked].map((photoId) => ({ photoId, selected: true })),
      });
    if (path.endsWith("/delivery")) return ok({ isReleased: false, items: [] });
    if (path.endsWith("/photos")) return ok(photos);
    return ok({
      id: "picks",
      name: "Aya and Kofi",
      permission: "view",
      selectionEnabled: options.selectionEnabled !== false,
    });
  });
  await page.goto("/client/gallery/picks");
  await expect(
    page.getByRole("button", { name: "Select photograph 1" }),
  ).toBeVisible();
  return calls;
}

test("sending picks takes two taps after the last heart", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const calls = await open(page);
  await page.getByRole("button", { name: "Select photograph 1" }).click();
  await page.getByRole("button", { name: "Select photograph 3" }).click();
  await expect(page.getByText("2 selected").first()).toBeVisible();

  await page.getByRole("button", { name: "Send my picks" }).click(); // tap 1
  const sheet = page.getByRole("dialog", { name: "Send your picks" });
  await expect(
    sheet.getByRole("heading", { name: "Send 2 picks?" }),
  ).toBeVisible();
  expect(calls).toEqual([]); // nothing is sent before the confirmation
  await sheet.getByRole("button", { name: "Send", exact: true }).click(); // tap 2
  await expect(page).toHaveURL(/\/client\/gallery\/picks\/complete$/);
  expect(calls).toEqual(["submit"]);
});

test("Keep choosing closes the sheet without sending", async ({ page }) => {
  const calls = await open(page);
  await page.getByRole("button", { name: "Select photograph 1" }).click();
  await page.getByRole("button", { name: "Send my picks" }).click();
  const sheet = page.getByRole("dialog", { name: "Send your picks" });
  await sheet.getByRole("button", { name: "Keep choosing" }).click();
  await expect(sheet).toHaveCount(0);
  expect(calls).toEqual([]);
  await expect(
    page.getByRole("link", { name: "Review selection" }),
  ).toBeVisible();
});

test("a failed send keeps the choices and says so", async ({ page }) => {
  const calls = await open(page, { fail: true });
  await page.getByRole("button", { name: "Select photograph 1" }).click();
  await page.getByRole("button", { name: "Send my picks" }).click();
  const sheet = page.getByRole("dialog", { name: "Send your picks" });
  await sheet.getByRole("button", { name: "Send", exact: true }).click();
  await expect(sheet.getByRole("alert")).toContainText("Please try again");
  await expect(page).toHaveURL(/\/client\/gallery\/picks$/);
  expect(calls).toEqual(["submit"]);
  // Retry is possible without choosing again.
  await expect(
    sheet.getByRole("button", { name: "Send", exact: true }),
  ).toBeEnabled();
});

test("when selection is closed there is no Send button", async ({ page }) => {
  await open(page, { selectionEnabled: false });
  await expect(page.getByRole("button", { name: "Send my picks" })).toHaveCount(
    0,
  );
});

for (const width of [320, 1280]) {
  test(`the send sheet fits and is accessible (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    await page.getByRole("button", { name: "Select photograph 1" }).click();
    await page.getByRole("button", { name: "Send my picks" }).click();
    await expect(
      page.getByRole("dialog", { name: "Send your picks" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

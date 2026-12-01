import { expect, type Page, test } from "@playwright/test";

type State =
  | "download"
  | "shortlist"
  | "submitted"
  | "closed"
  | "view-only"
  | "released"
  | "delivery-error";
async function session(page: Page, state: State) {
  const messages: string[] = [];
  let failNote = true;
  const image = {
    url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='600'%3E%3Crect width='800' height='600' fill='%23e8e2d3'/%3E%3Ccircle cx='570' cy='160' r='70' fill='%23d1a071'/%3E%3Cpath d='M0 600V440L270 200L600 600' fill='%23868f78'/%3E%3Cpath d='M350 600L600 300L800 500V600' fill='%234b6454'/%3E%3C/svg%3E",
    width: 800,
    height: 600,
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith("/feedback")) {
      messages.push(route.request().postDataJSON().message);
      if (failNote) {
        failNote = false;
        return route.fulfill({
          status: 503,
          json: { error: { message: "Enquiry not received. Please retry." } },
        });
      }
      return ok({ id: "synthetic-note" });
    }
    if (path.endsWith("/selection"))
      return ok({
        status: state === "submitted" ? "submitted" : "draft",
        items:
          state === "shortlist" ? [{ photoId: "photo", selected: true }] : [],
      });
    if (path.endsWith("/photos"))
      return ok([
        {
          photoId: "photo",
          position: 0,
          filename: "synthetic-landscape.jpg",
          thumbnail: image,
        },
      ]);
    if (path.endsWith("/delivery")) {
      if (state === "delivery-error")
        return route.fulfill({
          status: 503,
          json: { error: { message: "Delivery check unavailable" } },
        });
      return ok({
        isReleased: state === "released",
        items:
          state === "released"
            ? [{ id: "item", photoId: "photo", position: 0 }]
            : [],
      });
    }
    return ok({
      id: "session",
      name: "A day to remember",
      permission: state === "view-only" ? "view" : "view_download",
      selectionEnabled: state !== "closed",
      downloadsEnabled: state !== "closed",
    });
  });
  await page.goto("/client/gallery/session");
  return messages;
}

for (const width of [320, 1440]) {
  for (const state of [
    "download",
    "shortlist",
    "submitted",
    "closed",
    "view-only",
    "released",
  ] as const) {
    test(`client session maps ${state} to a clear action (${width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await session(page, state);
      const guide = page.getByRole("region", {
        name: "Final photograph downloads",
      });
      const action = guide.locator(".primary-button");
      await expect(action).toHaveCount(1);
      await expect(action).toBeVisible();
      if (state === "shortlist") {
        await expect(action).toHaveText("Review 1 choice →");
        await expect(action).toHaveAttribute(
          "href",
          "/client/gallery/session/selection",
        );
      } else if (state === "closed" || state === "view-only") {
        await expect(action).toHaveAttribute("href", "#gallery-photos");
        await expect(
          page.getByRole("button", {
            name: "Download photograph 1",
            exact: true,
          }),
        ).toBeDisabled();
      } else {
        await expect(action).toHaveAttribute(
          "href",
          "/client/gallery/session/delivery",
        );
        await expect(action).toHaveText(
          state === "released"
            ? "Download final photos ↓"
            : "Download photos ↓",
        );
      }
      if (state !== "closed") {
        await expect(
          page.locator(".session-review-journey"),
        ).not.toHaveAttribute("open");
        await expect(
          page.getByRole("navigation", { name: "Your gallery journey" }),
        ).not.toBeVisible();
      }
      await expect(guide.locator(".state-label")).toHaveCount(2);
      const contrastRatios = await guide
        .locator(".state-label")
        .evaluateAll((badges) => {
          const luminance = (colour: string) => {
            const channels = (colour.match(/[\d.]+/g) ?? [])
              .slice(0, 3)
              .map(Number)
              .map((v) => {
                const s = v / 255;
                return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
              });
            return (
              channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
            );
          };
          return badges.map((badge) => {
            const style = getComputedStyle(badge);
            const fg = luminance(style.color),
              bg = luminance(style.backgroundColor);
            return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
          });
        });
      for (const ratio of contrastRatios)
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      if (width === 1440)
        expect(
          await page
            .locator(".photo-card")
            .first()
            .evaluate((card) => card.getBoundingClientRect().width),
        ).toBeLessThan(400);
      if (state === "released")
        await page.screenshot({
          path: `/tmp/mjstudio-client-session-released-${width}.png`,
          fullPage: true,
        });

      await expect(
        page.getByRole("button", { name: "Ask about another session" }),
      ).toHaveCount(state === "released" ? 1 : 0);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      if (state === "download")
        await page.screenshot({
          path: `/tmp/mjstudio-client-session-${width}.png`,
          fullPage: true,
        });
    });
  }
  test(`repeat-session enquiry is optional, explicit and recoverable (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const messages = await session(page, "released");
    const enquiry = page.getByRole("button", {
      name: "Ask about another session",
    });
    await enquiry.click();
    const textbox = page.getByRole("textbox", {
      name: "Enquiry for your photographer",
    });
    await expect(textbox).toBeFocused();
    await expect(
      page.getByText("This sends an enquiry, not a booking", { exact: false }),
    ).toBeVisible();
    expect(messages).toHaveLength(0);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(enquiry).toBeFocused();
    await enquiry.click();
    await textbox.fill("Could we arrange another family session?");
    await page
      .getByRole("button", { name: "Send enquiry", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("not received");
    await expect(textbox).toHaveValue(
      "Could we arrange another family session?",
    );
    await page
      .getByRole("button", { name: "Send enquiry", exact: true })
      .click();
    await expect(
      page.getByText("Your enquiry was sent.", { exact: false }),
    ).toBeVisible();
    await expect(enquiry).toBeFocused();
    expect(messages).toEqual(
      Array(2).fill(
        "New session enquiry: Could we arrange another family session?",
      ),
    );
    await expect(
      page.getByRole("link", { name: "Download final photos", exact: true }),
    ).toBeVisible();
  });
}

test("unverified release does not present the repeat-session prompt", async ({
  page,
}) => {
  await session(page, "delivery-error");
  await expect(
    page.getByRole("button", { name: "Check delivery again" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ask about another session" }),
  ).toHaveCount(0);
});

test("selection confirmation does not falsely block permitted downloads", async ({
  page,
}) => {
  await session(page, "submitted");
  await page.goto("/client/gallery/session/complete");
  await expect(
    page.getByText("Sending a selection does not change download permission.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("Your photographs are not ready for download yet."),
  ).toHaveCount(0);
});

test("switching a long note draft to an enquiry preserves it and enforces the message boundary", async ({
  page,
}) => {
  const messages = await session(page, "released");
  await page
    .getByRole("button", { name: "Leave a note for your photographer" })
    .click();
  const draft = "a".repeat(5000);
  await page
    .getByRole("textbox", { name: "Note for your photographer" })
    .fill(draft);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Ask about another session" }).click();
  await expect(
    page.getByRole("textbox", { name: "Enquiry for your photographer" }),
  ).toHaveValue(draft);
  await page.getByRole("button", { name: "Send enquiry", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("shorten your enquiry");
  expect(messages).toHaveLength(0);
});

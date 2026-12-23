import { expect, type Page, test } from "@playwright/test";

const secret = "fixture-secret-token";
const pin = "123456";

async function issue(page: Page, noteStatus = 200) {
  const notes: string[] = [];
  let access = false;
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown, status = 200) =>
      route.fulfill({ status, json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "u1", studioId: "s1" } });
    if (path.endsWith("/access/shared")) {
      notes.push(request.postData() ?? "");
      if (noteStatus !== 200)
        return route.fulfill({
          status: noteStatus,
          json: { error: { code: "X", message: "no" } },
        });
      return ok({ recorded: true });
    }
    if (path.endsWith("/access/history"))
      return ok(
        notes.map((body, index) => ({
          id: `n${index}`,
          eventType: "client_link_shared",
          occurredAt: "2026-12-08T10:00:00Z",
          actorName: "Olivia Owner",
          subjectName: null,
          subjectEmail: null,
          role: null,
          details: { channel: JSON.parse(body).channel },
        })),
      );
    if (path.endsWith("/access")) {
      if (request.method() === "POST") {
        access = true;
        return ok(
          {
            id: "a1",
            secretToken: secret,
            pin,
            permission: "view",
            expiresAt: null,
          },
          201,
        );
      }
      return ok(
        access
          ? [{ id: "a1", expiresAt: null, revokedAt: null, permission: "view" }]
          : [],
      );
    }
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (path === "/api/galleries/share-gallery")
      return ok({
        id: "share-gallery",
        clientId: "c",
        name: "Share gallery",
        publicationStatus: "published",
        workflowStatus: "reviewing",
      });
    if (path === "/api/clients/c")
      return ok({
        id: "c",
        name: "Client",
        phone: "+23277000000",
        email: "c@example.test",
      });
    return ok([]);
  });
  await page.goto("/photographer/galleries/share-gallery");
  await page.getByRole("button", { name: "Issue access link" }).click();
  return notes;
}

test("copying, QR and message drafts note only the channel, never the link or PIN", async ({
  page,
}) => {
  const notes = await issue(page);
  await page.getByRole("button", { name: "Copy link" }).click();
  await page.getByText("Show QR code for in-person sharing").click();
  await expect.poll(() => notes.length).toBe(2);
  await expect(
    page.getByText("Olivia Owner showed the client link as a QR code."),
  ).toBeVisible();
  expect(notes.map((body) => JSON.parse(body))).toEqual([
    { channel: "copy_link" },
    { channel: "qr_code" },
  ]);
  for (const body of notes) {
    expect(body).not.toContain(secret);
    expect(body).not.toContain(pin);
  }
});

test("a failed note never blocks copying the link", async ({ page }) => {
  const notes = await issue(page, 500);
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied.").first()).toBeVisible();
  await expect.poll(() => notes.length).toBe(1);
});

test("message drafts note their channel and still open with the link only", async ({
  page,
}) => {
  const notes = await issue(page);
  const whatsapp = page.getByRole("link", {
    name: "WhatsApp link",
    exact: true,
  });
  const nav = page.getByRole("navigation", { name: "More share options" });
  await expect(nav).toBeVisible();
  for (const link of [
    whatsapp,
    nav.getByRole("link", { name: "Text message", exact: true }),
    nav.getByRole("link", { name: "Email", exact: true }),
  ]) {
    const href = (await link.getAttribute("href")) ?? "";
    expect(decodeURIComponent(href)).toContain(secret);
    expect(decodeURIComponent(href)).not.toContain(pin);
    // Stop the browser from leaving the page; the click handler still runs.
    await link.evaluate((element) => {
      element.addEventListener("click", (event) => event.preventDefault());
    });
    await link.click();
  }
  await expect.poll(() => notes.length).toBe(3);
  expect(notes.map((body) => JSON.parse(body).channel)).toEqual([
    "whatsapp",
    "text_message",
    "email_draft",
  ]);
});

test("the device share sheet shares the link without the PIN and notes the channel only when completed", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const shared: { text: string }[] = [];
    (window as unknown as { __shared: typeof shared }).__shared = shared;
    let calls = 0;
    navigator.share = async (data?: ShareData) => {
      calls += 1;
      if (calls === 1) throw new DOMException("cancelled", "AbortError");
      shared.push({ text: data?.text ?? "" });
    };
  });
  const notes = await issue(page);
  const share = page.getByRole("button", { name: "Share…" });
  await share.click(); // cancelled: nothing shared, nothing noted
  await page.waitForTimeout(300);
  expect(notes).toEqual([]);
  await share.click();
  await expect.poll(() => notes.length).toBe(1);
  expect(JSON.parse(notes[0])).toEqual({ channel: "native_share" });
  const text = await page.evaluate(
    () =>
      (window as unknown as { __shared: { text: string }[] }).__shared[0].text,
  );
  expect(text).toContain(secret);
  expect(text).not.toContain(pin);
});

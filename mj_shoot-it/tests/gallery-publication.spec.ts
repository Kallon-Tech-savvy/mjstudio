import { expect, type Page, test } from "@playwright/test";

async function publicationWorkspace(
  page: Page,
  options: {
    broken?: () => boolean;
    clientContact?: { email?: string; phone?: string } | null;
    onGalleryPatch?: (body: unknown) => void;
    published?: boolean;
  } = {},
) {
  let access = false;
  let attempts = 0;
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (path === "/api/clients/fixture-client")
      return ok({
        clientId: "fixture-client",
        name: "Augusta",
        ...(options.clientContact === undefined
          ? {
              email: "augusta@example.test",
              phone: "+1 (555) 010-0199",
            }
          : (options.clientContact ?? {})),
      });
    if (path === "/api/galleries/publication-gallery" && method === "PATCH") {
      const body = route.request().postDataJSON();
      options.onGalleryPatch?.(body);
      return ok({
        id: "publication-gallery",
        clientId: "fixture-client",
        ...body,
        publicationStatus: "unpublished",
      });
    }
    if (path.endsWith("/delivery"))
      return route.fulfill({
        status: 404,
        json: { error: { message: "No delivery" } },
      });
    if (path.endsWith("/publish")) {
      attempts += 1;
      if (attempts === 1)
        return route.fulfill({
          status: 409,
          json: {
            error: {
              message:
                "A photograph is still processing. Try again when ready.",
            },
          },
        });
      return ok({
        id: "publication-gallery",
        publicationStatus: "published",
        workflowStatus: "reviewing",
      });
    }
    if (path.endsWith("/access")) {
      if (method === "POST") {
        access = true;
        return ok({
          id: "fixture-access",
          secretToken: "fixture-not-a-real-credential",
          pin: "fixture-pin",
          permission: "view",
          expiresAt: null,
        });
      }
      return ok(
        access
          ? [{ id: "fixture-access", expiresAt: null, revokedAt: null }]
          : [],
      );
    }
    if (path.endsWith("/photos"))
      return ok([
        { id: "ready-photo", filename: "portrait.jpg", status: "active" },
      ]);
    if (path === "/api/galleries/publication-gallery") {
      if (options.broken?.())
        return route.fulfill({
          status: 503,
          json: { error: { message: "Unable to reach this gallery" } },
        });
      return ok({
        id: "publication-gallery",
        clientId: "fixture-client",
        name: "Augusta · Portraits",
        publicationStatus: options.published ? "published" : "unpublished",
        workflowStatus: options.published ? "reviewing" : "draft",
      });
    }
    return ok([]);
  });
  await page.goto("/photographer/galleries/publication-gallery");
}

test("prepare access, recover from publication failure, then open for client review", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await publicationWorkspace(page);
  const workflow = page.getByRole("navigation", { name: "Gallery setup" });
  await expect(
    workflow.getByRole("heading", { name: "Prepare for your client" }),
  ).toBeVisible();
  await expect(workflow).toContainText(
    "Your draft stays private until you publish.",
  );
  await expect(
    workflow.getByRole("link", { name: /Next: Client access/ }),
  ).toHaveAttribute("href", "#client-access");
  await expect(
    workflow.getByRole("link", { name: "Client access Next" }),
  ).toHaveAttribute("aria-current", "step");
  const publish = page.getByRole("button", {
    name: "Publish for client review",
  });
  await expect(publish).toBeDisabled();
  await page.getByLabel("What the client can do").selectOption("view");
  await page.getByRole("button", { name: "Issue access link" }).click();
  await expect(
    page.getByLabel("Client access link", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "WhatsApp" })).toHaveCount(0);
  await expect(
    workflow.getByRole("link", { name: /Next: Publish/ }),
  ).toHaveAttribute("href", "#gallery-publication");
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(page.getByRole("alert")).toContainText(
    "A photograph is still processing",
  );
  await expect(
    page.getByLabel("Client access link", { exact: true }),
  ).toBeVisible();
  await publish.click();
  await expect(
    page.getByRole("heading", { name: "Open for client review" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Augusta · Portraits" }),
  ).toBeVisible();
  await expect(
    workflow.getByRole("heading", { name: "Gallery is live" }),
  ).toBeVisible();
  await expect(publish).toHaveCount(0);
  await expect(
    workflow.getByRole("link", { name: "Next: Share invitation", exact: true }),
  ).toHaveAttribute("href", "#client-access");
  const whatsapp = page.getByRole("link", { name: "WhatsApp" });
  const textMessage = page.getByRole("link", { name: "Text message" });
  const email = page.getByRole("link", { name: "Email" });
  await expect(whatsapp).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/15550100199\?text=/,
  );
  await expect(textMessage).toHaveAttribute("href", /^sms:15550100199\?body=/);
  await expect(email).toHaveAttribute(
    "href",
    /^mailto:augusta%40example\.test\?/,
  );
  const whatsAppMessage = new URL(
    (await whatsapp.getAttribute("href")) ?? "",
  ).searchParams.get("text");
  expect(whatsAppMessage).toContain("fixture-not-a-real-credential");
  expect(whatsAppMessage).not.toContain("fixture-pin");
  expect(whatsAppMessage).toContain("PIN separately");
  await expect(textMessage).not.toHaveAttribute("href", /fixture-pin/);
  await expect(email).not.toHaveAttribute("href", /fixture-pin/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page
    .locator(".gallery-publication-panel")
    .screenshot({ path: "test-results/publication-mobile.png" });
});

test("manual sharing remains available when the client has no saved contacts", async ({
  page,
}) => {
  await publicationWorkspace(page, { published: true, clientContact: null });
  await page.getByLabel("What the client can do").selectOption("view");
  await page.getByRole("button", { name: "Issue access link" }).click();
  await expect(
    page.getByText(/Add this client’s WhatsApp\/phone or email/),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "WhatsApp" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Text message" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Email" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy PIN" })).toBeVisible();
});

test("gallery settings save through the metadata update endpoint", async ({
  page,
}) => {
  let savedBody: unknown;
  await publicationWorkspace(page, {
    onGalleryPatch: (body) => {
      savedBody = body;
    },
  });

  await page.getByText("Gallery settings").click();
  await page.getByLabel("Gallery name").fill("Updated portraits");
  await page.getByRole("button", { name: "Save settings" }).click();

  await expect(page.getByText("Gallery settings saved.")).toBeVisible();
  expect(savedBody).toEqual({
    name: "Updated portraits",
    expiresAt: null,
    selectionEnabled: true,
    downloadsEnabled: true,
  });
});

test("published galleries without an active link direct the photographer to restore access", async ({
  page,
}) => {
  await publicationWorkspace(page, { published: true });

  const workflow = page.getByRole("navigation", { name: "Gallery setup" });
  await expect(
    workflow.getByRole("heading", { name: "Gallery needs an active link" }),
  ).toBeVisible();
  await expect(workflow).toContainText(
    "This gallery is published but needs an active client link.",
  );
  await expect(
    workflow.getByRole("link", { name: /Next: Client access/ }),
  ).toHaveAttribute("href", "#client-access");
});

test("workspace load failure offers recovery before allowing uploads or publication", async ({
  page,
}) => {
  let broken = true;
  await publicationWorkspace(page, { broken: () => broken });
  await expect(page.getByRole("alert")).toContainText(
    "Unable to reach this gallery",
  );
  await expect(page.getByLabel("Select photos to upload")).toHaveCount(0);
  broken = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Select photos to upload")).toBeEnabled();
});

test("a failed settings save announces the error, preserves edits and supports retry", async ({
  page,
}) => {
  await publicationWorkspace(page);
  let failure = true;
  await page.route("**/api/galleries/publication-gallery", (route) => {
    if (route.request().method() === "PATCH" && failure) {
      failure = false;
      return route.fulfill({
        status: 503,
        json: { error: { message: "Settings were not saved" } },
      });
    }
    return route.fallback();
  });
  await page.getByText("Gallery settings", { exact: true }).click();
  await page
    .getByLabel("Gallery name", { exact: true })
    .fill("Synthetic amended portraits");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Settings were not saved",
  );
  await expect(page.getByLabel("Gallery name", { exact: true })).toHaveValue(
    "Synthetic amended portraits",
  );
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Gallery settings saved.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

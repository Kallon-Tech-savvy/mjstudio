import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const client = {
  clientId: "client-aminata",
  name: "Aminata Koroma",
  email: "aminata@example.test",
  phone: "+23276123456",
  preferredContactChannel: "email",
  contactConsentStatus: "opted_in",
  contactConsentRecordedAt: "2026-12-01T10:00:00.000Z",
  contactConsentSource: "Booking form",
};

async function openDirectory(page: Page, role = "owner") {
  const updates: unknown[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/me") {
      return route.fulfill({
        json: {
          data: {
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
          },
        },
      });
    }
    if (url.pathname === "/api/clients" && route.request().method() === "GET") {
      return route.fulfill({
        json: { data: [client], meta: { total: 1 } },
      });
    }
    if (
      url.pathname === `/api/clients/${client.clientId}` &&
      route.request().method() === "PATCH"
    ) {
      const body = route.request().postDataJSON();
      updates.push(body);
      return route.fulfill({
        json: { data: { ...client, ...body } },
      });
    }
    return route.fulfill({
      status: 404,
      json: { error: { message: "Not found" } },
    });
  });
  await page.goto("/photographer/clients");
  return updates;
}

test("owner can find a client and update contact preference and consent", async ({
  page,
}) => {
  const updates = await openDirectory(page);
  await expect(
    page.getByRole("heading", { name: "Client directory" }),
  ).toBeVisible();
  await page.getByRole("searchbox", { name: "Search clients" }).fill("Aminata");
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  await page.getByLabel("Preferred contact channel").selectOption("whatsapp");
  await page.getByLabel("Contact consent").selectOption("opted_out");
  await page
    .getByLabel("Consent source or note (optional)")
    .fill("Client requested no messages");
  await page.getByRole("button", { name: "Save client" }).click();
  await expect(page.getByRole("status")).toContainText("Client details saved.");
  expect(updates).toEqual([
    {
      name: "Aminata Koroma",
      email: "aminata@example.test",
      preferredContactChannel: "whatsapp",
      contactConsentStatus: "opted_out",
      contactConsentSource: "Client requested no messages",
    },
  ]);
});

test("photographer role can view client details but cannot edit them", async ({
  page,
}) => {
  await openDirectory(page, "photographer");
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  await expect(
    page.getByText(
      "You can view client records. Only studio owners and admins can edit them.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save client" })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Client name")).toBeDisabled();
});

test("opt-in cannot be saved without its matching contact detail", async ({
  page,
}) => {
  await openDirectory(page);
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  // Wait for the record to load into the form before editing it.
  await expect(page.getByLabel("Email address")).toHaveValue(
    "aminata@example.test",
  );
  await page.getByLabel("Email address").fill("");
  await page.getByLabel("Phone number").fill("");
  await expect(
    page.getByRole("button", { name: "Save client" }),
  ).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText(
    "matching email or phone",
  );
});

test("the client record shows a relationship history without extra access", async ({
  page,
}) => {
  await openDirectory(page);
  await page.route("**/api/clients/client-aminata/history", (route) =>
    route.fulfill({
      json: {
        data: {
          summary: {
            galleryCount: 2,
            deliveredCount: 1,
            firstGalleryAt: "2026-10-01T10:00:00Z",
            lastDeliveredAt: "2026-11-01T10:00:00Z",
            isRepeatClient: true,
            inquirySource: "whatsapp",
          },
          engagements: [
            {
              id: "g2",
              name: "Baby shoot",
              publicationStatus: "published",
              workflowStatus: "reviewing",
              createdAt: "2026-12-01T10:00:00Z",
              publishedAt: "2026-12-02T10:00:00Z",
              archivedAt: null,
              selectionSubmittedAt: "2026-12-03T10:00:00Z",
              deliveredAt: null,
            },
            {
              id: "g1",
              name: "Wedding",
              publicationStatus: "published",
              workflowStatus: "delivered",
              createdAt: "2026-10-01T10:00:00Z",
              publishedAt: "2026-10-02T10:00:00Z",
              archivedAt: null,
              selectionSubmittedAt: null,
              deliveredAt: "2026-11-01T10:00:00Z",
            },
          ],
        },
      },
    }),
  );
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  const history = page.getByRole("region", { name: "Relationship history" });
  await expect(history).toContainText("2 galleries, 1 delivered");
  await expect(history).toContainText("returning client");
  await expect(history).toContainText("Found you through: WhatsApp");
  await expect(history).toContainText("Baby shoot · Selection received");
  await expect(history).toContainText("Wedding · Delivered");
  await expect(history).toContainText(
    "Only galleries you already have access to",
  );
});

test("a client record still works when the history cannot be loaded", async ({
  page,
}) => {
  await openDirectory(page); // history route falls through to the 404 mock
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  await expect(page.getByLabel("Client name")).toHaveValue("Aminata Koroma");
  await expect(page.getByText("Relationship history")).toHaveCount(0);
});

test("the owner records how a client found the studio, and it is sent only when changed", async ({
  page,
}) => {
  const updates = await openDirectory(page);
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  const select = page.getByLabel("How did this client find you? (optional)");
  await expect(select).toHaveValue("");
  await page.getByRole("button", { name: "Save client" }).click();
  await expect(page.getByText("Client details saved.")).toBeVisible();
  expect(updates.some((body) => "inquirySource" in (body as object))).toBe(
    false,
  );
  await select.selectOption("client_referral");
  await page.getByRole("button", { name: "Save client" }).click();
  await expect.poll(() => updates.length).toBe(2);
  expect(updates[1]).toMatchObject({ inquirySource: "client_referral" });
  // Let the save settle ("Saving…" back to "Save client") so the next change
  // is compared against the saved value, not the stale one.
  await expect(page.getByRole("button", { name: "Save client" })).toBeEnabled();
  await expect(select).toHaveValue("client_referral");
  await select.selectOption("");
  await page.getByRole("button", { name: "Save client" }).click();
  await expect.poll(() => updates.length).toBe(3);
  expect(updates[2]).toMatchObject({ inquirySource: null });
});

test("on a phone, choosing a client brings their record into view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openDirectory(page);
  await page.getByRole("button", { name: /Aminata Koroma/ }).click();
  const heading = page.getByRole("heading", {
    name: "Aminata Koroma",
    level: 2,
  });
  await expect(heading).toBeInViewport();
  await expect(heading).toBeFocused();
  await expect(
    page.getByRole("link", { name: "Create gallery for Aminata Koroma" }),
  ).toBeVisible();
});

for (const width of [320, 768, 1440]) {
  test(`the client record and its history have no WCAG A/AA violations (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openDirectory(page);
    await page.route("**/api/clients/client-aminata/history", (route) =>
      route.fulfill({
        json: {
          data: {
            summary: {
              galleryCount: 1,
              deliveredCount: 1,
              firstGalleryAt: "2026-10-01T10:00:00Z",
              lastDeliveredAt: "2026-11-01T10:00:00Z",
              isRepeatClient: false,
              inquirySource: "instagram",
            },
            engagements: [
              {
                id: "g1",
                name: "Wedding",
                publicationStatus: "published",
                workflowStatus: "delivered",
                createdAt: "2026-10-01T10:00:00Z",
                publishedAt: "2026-10-02T10:00:00Z",
                archivedAt: null,
                selectionSubmittedAt: null,
                deliveredAt: "2026-11-01T10:00:00Z",
              },
            ],
          },
        },
      }),
    );
    await page.getByRole("button", { name: /Aminata Koroma/ }).click();
    await expect(page.getByText("Wedding · Delivered")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target.join(" ")),
      })),
    ).toEqual([]);
  });
}

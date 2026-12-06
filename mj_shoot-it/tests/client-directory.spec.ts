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
      phone: "+23276123456",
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
  await page.getByLabel("Email address").fill("");
  await page.getByLabel("Phone number").fill("");
  await expect(
    page.getByRole("button", { name: "Save client" }),
  ).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText(
    "matching email or phone",
  );
});

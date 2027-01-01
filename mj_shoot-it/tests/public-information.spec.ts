import { expect, test } from "@playwright/test";

for (const width of [320, 390, 1440]) {
  test(`support and privacy are reachable before signup (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(
      page
        .getByRole("link", { name: "Open your gallery", exact: true })
        .first(),
    ).toBeVisible();
    await page.getByRole("link", { name: "Privacy", exact: true }).click();
    await expect(page).toHaveTitle("Privacy · MJ Shoot_it");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(
      page.getByText(/Expiring or revoking an invitation/),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "admin@studio.alhajikallon.com" }),
    ).toHaveAttribute("href", "mailto:admin@studio.alhajikallon.com");
    await page
      .getByRole("navigation", { name: "Help and privacy" })
      .getByRole("link", { name: "Contact support" })
      .click();
    await expect(page).toHaveTitle("Contact support · MJ Shoot_it");
    await expect(
      page.getByText("MJ Shoot_it help", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Never send passwords/)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("link", { name: "Recover account", exact: true })
      .click();
    await page.getByText("Need help?", { exact: true }).click();
    await expect(
      page.getByText(/A studio name alone cannot prove ownership/),
    ).toBeVisible();
    await page.goto("/photographer/create-account");
    await expect(
      page.getByRole("link", { name: "privacy notice" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
test("missing reset link offers recovery and client access has a descriptive title", async ({
  page,
}) => {
  await page.goto("/photographer/reset-password");
  await expect(
    page.getByRole("heading", { name: "Request a new reset link" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(
    page.getByRole("link", { name: "Request a new link" }),
  ).toHaveClass(/primary-button/);
  await page.getByRole("link", { name: "Request a new link" }).click();
  await expect(page).toHaveURL(/\/photographer\/recover$/);
  await page.goto("/client/access");
  await expect(page).toHaveTitle("Open your gallery · MJ Shoot_it");
  await expect(page.getByLabel("Private gallery link")).toBeVisible();
  const support = page
    .getByRole("navigation", { name: "Help and privacy" })
    .getByRole("link", { name: "Contact support" });
  await support.focus();
  await expect(support).toBeFocused();
});

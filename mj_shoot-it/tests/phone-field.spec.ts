import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const code = "AbCdEfGhIjKl";

async function open(page: import("@playwright/test").Page) {
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/public/inquiry/**", async (route) => {
    const request = route.request();
    if (request.method() === "GET")
      return route.fulfill({ json: { data: { studioName: "Aya Studio" } } });
    posts.push(request.postDataJSON());
    return route.fulfill({ status: 201, json: { data: { received: true } } });
  });
  await page.goto(`/inquire/${code}`);
  return posts;
}

test("a visitor picks a country and types a local number", async ({ page }) => {
  const posts = await open(page);
  await page.getByLabel("Your name").fill("Ama Koroma");
  // Sierra Leone is preselected; a leading 0 is the local trunk prefix.
  await expect(page.getByLabel("Country code", { exact: true })).toHaveValue(
    "Sierra Leone",
  );
  await page
    .getByLabel("Country code", { exact: true })
    .selectOption({ label: "Ghana (+233)" });
  await page
    .getByLabel("Phone or WhatsApp (with country code)")
    .fill("024 123 4567");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Thank you.")).toBeVisible();
  expect(posts[0]?.phone).toBe("+233241234567");
});

test("typing or pasting a full international number picks the country", async ({
  page,
}) => {
  const posts = await open(page);
  await page.getByLabel("Your name").fill("Ama Koroma");
  const number = page.getByLabel("Phone or WhatsApp (with country code)");
  await number.click();
  await page.keyboard.type("+447911123456");
  await expect(page.getByLabel("Country code", { exact: true })).toHaveValue(
    "United Kingdom",
  );
  await expect(number).toHaveValue("7911123456");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Thank you.")).toBeVisible();
  expect(posts[0]?.phone).toBe("+447911123456");
});

for (const width of [320, 1280]) {
  test(`the phone field fits and is accessible (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

test("a chosen country stays chosen when it shares a code, and Italian zeros are kept", async ({
  page,
}) => {
  const posts = await open(page);
  await page.getByLabel("Your name").fill("Ama Koroma");
  const country = page.getByLabel("Country code", { exact: true });
  const number = page.getByLabel("Phone or WhatsApp (with country code)");
  await country.selectOption({ label: "Canada (+1)" });
  await number.fill("416 555 0123");
  await expect(country).toHaveValue("Canada");
  await country.selectOption({ label: "Italy (+39)" });
  await number.fill("06 1234 5678");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Thank you.")).toBeVisible();
  expect(posts[0]?.phone).toBe("+390612345678");
});

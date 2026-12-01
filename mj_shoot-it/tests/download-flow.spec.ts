import { expect, test } from "@playwright/test";

for (const width of [390, 1440]) {
  for (const permission of ["view", "view_download"]) {
    for (const released of [false, true]) {
      test(`download entry explains ${permission}, released=${released}, at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        const downloads: string[] = [];
        await page.route("**/api/**", (route) => {
          const path = new URL(route.request().url()).pathname;
          const data = path.endsWith("/download")
            ? { download_url: "/synthetic-final-file" }
            : path.endsWith("/delivery")
              ? {
                  isReleased: released,
                  items: released
                    ? [
                        {
                          id: "item",
                          photoId: "photo",
                          position: 0,
                          filename: "synthetic-final.txt",
                        },
                      ]
                    : [],
                }
              : path.endsWith("/photos")
                ? [
                    {
                      photoId: "photo",
                      position: 0,
                      thumbnail: {
                        url: "/synthetic-thumbnail.svg",
                        width: 80,
                        height: 80,
                      },
                    },
                  ]
                : path.endsWith("/selection")
                  ? { status: "submitted", items: [] }
                  : { id: "flow", name: "Portrait session", permission };
          if (path.endsWith("/download")) downloads.push(path);
          return route.fulfill({ json: { data } });
        });
        await page.route("**/synthetic-thumbnail.svg", (route) =>
          route.fulfill({
            contentType: "image/svg+xml",
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"/>',
          }),
        );
        await page.route("**/synthetic-final-file", (route) =>
          route.fulfill({
            contentType: "text/plain",
            body: "Synthetic final file",
          }),
        );
        await page.goto("/client/gallery/flow");
        const status = page.getByRole("region", {
          name: "Final photograph downloads",
        });
        await expect(status).toContainText(
          permission === "view_download"
            ? "Downloads allowed"
            : "View-only link",
        );
        await expect(status).toContainText(
          released ? "Released" : "Not released yet",
        );
        await expect(status.locator(".primary-button")).toBeInViewport();
        await page
          .getByText("Selection and retouch guidance", { exact: true })
          .click();
        await page
          .getByText("How optional photographer review works", { exact: true })
          .click();
        await expect(
          page
            .getByRole("navigation", { name: "Your gallery journey" })
            .locator('[aria-current="step"]'),
        ).toHaveText(released ? "4Final photographs" : "3Photographer review");
        await page
          .getByText("Selection and retouch guidance", { exact: true })
          .click();
        if (released) {
          const action = status.getByRole("link", {
            name:
              permission === "view_download"
                ? "Download final photos"
                : "View final photos",
            exact: true,
          });
          if (width === 390 && permission === "view_download")
            await page.screenshot({ path: "/tmp/mjstudio-download-entry.png" });
          await action.click();
          if (permission === "view_download") {
            await expect(
              page.getByRole("button", { name: "Download all", exact: true }),
            ).toBeVisible();
            const received = page.waitForEvent("download");
            await page
              .getByRole("button", {
                name: "Download photograph 1",
                exact: true,
              })
              .click();
            expect((await received).suggestedFilename()).toBe(
              "synthetic-final.txt",
            );
            await expect(page.getByLabel("Download progress")).toContainText(
              "1 of 1",
            );
            expect(downloads).toHaveLength(1);
          } else {
            await expect(
              page.getByRole("button", { name: /Download/ }),
            ).toHaveCount(0);
            await expect(
              page.getByText("This gallery link allows viewing only.", {
                exact: false,
              }),
            ).toBeVisible();
            expect(downloads).toHaveLength(0);
          }
        } else {
          if (permission === "view_download") {
            await status
              .getByRole("link", { name: "Download photos", exact: true })
              .click();
          } else {
            await expect(
              status.getByRole("button", { name: "Download final photos" }),
            ).toBeDisabled();
            await status.locator("summary").click();
            await status
              .getByRole("link", { name: "View delivery status" })
              .click();
          }
          await expect(
            page.getByRole("heading", {
              name: "Your photographs are being prepared",
            }),
          ).toBeVisible();
          expect(downloads).toHaveLength(0);
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
      });
    }
  }
}

test("checking for release reveals downloads without losing a saved favourite", async ({
  page,
}) => {
  let released = false;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/delivery")
      ? {
          isReleased: released,
          items: released
            ? [
                {
                  id: "item",
                  photoId: "photo",
                  position: 0,
                  filename: "synthetic.jpg",
                },
              ]
            : [],
        }
      : path.endsWith("/selection")
        ? route.request().method() === "PUT"
          ? { selected: true }
          : { status: "draft", items: [] }
        : path.endsWith("/photos")
          ? [
              {
                photoId: "photo",
                position: 0,
                thumbnail: {
                  url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E",
                  width: 80,
                  height: 80,
                },
              },
            ]
          : { name: "Synthetic portraits", permission: "view_download" };
    return route.fulfill({ json: { data } });
  });
  await page.goto("/client/gallery/flow");
  await page
    .getByRole("button", { name: "Select photograph 1", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Selected photograph 1", exact: true }),
  ).toBeEnabled();
  released = true;
  const status = page.getByRole("region", {
    name: "Final photograph downloads",
  });
  await status
    .getByText("Permissions and delivery details", { exact: true })
    .click();
  await status.getByRole("button", { name: "Refresh delivery status" }).click();
  await expect(
    status.getByRole("link", { name: "Download final photos", exact: true }),
  ).toBeVisible();
  await expect(status.getByRole("status")).toContainText("ready to download");
  await expect(
    page.getByRole("button", { name: "Selected photograph 1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

import { expect, test } from "@playwright/test";

test("photographer approves a selection; unselected photos are flagged and approval can be withdrawn", async ({
  page,
}) => {
  let approved = false;
  const calls: string[] = [];
  const preview = {
    url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'/%3E",
    width: 80,
    height: 80,
  };
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { data } });
    if (path === "/api/auth/me")
      return ok({ user: { userId: "owner", studioId: "studio" } });
    if (path.endsWith("/selection/approve")) {
      approved = true;
      calls.push("approve");
      return ok({
        id: "s",
        approvedAt: "2026-12-25T00:00:00Z",
        selectedCount: 1,
      });
    }
    if (path.endsWith("/selection/withdraw-approval")) {
      approved = false;
      calls.push("withdraw");
      return ok({ withdrawn: 1 });
    }
    if (path.includes("/delivery"))
      return ok({
        id: "d",
        status: "pending",
        items: [],
        approvedCount: 0,
        totalSelectedCount: 1,
      });
    if (path.endsWith("/selected-photos"))
      return ok([
        {
          photoId: "p0",
          position: 0,
          filename: "a.jpg",
          preview,
          reviewStatus: "pending",
        },
      ]);
    if (path.endsWith("/photos"))
      return ok(
        ["p0", "p1"].map((id, i) => ({
          id,
          position: i,
          filename: `${id}.jpg`,
          status: "active",
          selectionState: approved
            ? i === 0
              ? "selected"
              : "not_selected"
            : null,
        })),
      );
    if (path.endsWith("/access")) return ok([]);
    if (path.endsWith("/feedback")) return ok([]);
    return ok({
      id: "flow",
      name: "Approval gallery",
      publicationStatus: "published",
      selectionStatus: "submitted",
      selectionApprovedAt: approved ? "2026-12-25T00:00:00Z" : null,
    });
  });
  await page.goto("/photographer/galleries/flow");
  await expect(page.getByText("Not selected", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Approve selection" }).click();
  await expect(page.getByText("Selection approved")).toBeVisible();
  await expect(page.getByText("Not selected", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Withdraw approval" }).click();
  await expect(
    page.getByRole("button", { name: "Approve selection" }),
  ).toBeVisible();
  await expect(page.getByText("Not selected", { exact: true })).toHaveCount(0);
  expect(calls).toEqual(["approve", "withdraw"]);
});

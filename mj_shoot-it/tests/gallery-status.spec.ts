import { expect, test } from "@playwright/test";
import { galleryStatus } from "../src/lib/gallery-status";

test.describe("gallery status", () => {
  test("a gallery that is not published is being prepared by the photographer", () => {
    expect(galleryStatus({ status: "unpublished" })).toMatchObject({
      label: "Preparing",
      turn: "photographer",
    });
  });

  test("a published gallery waits on the client until picks arrive", () => {
    expect(galleryStatus({ status: "published" })).toMatchObject({
      label: "Waiting for client",
      turn: "client",
    });
  });

  test("submitted picks hand the turn back to the photographer", () => {
    expect(
      galleryStatus({ status: "published", selectionStatus: "submitted" }),
    ).toMatchObject({
      label: "Picks received",
      turn: "photographer",
      tone: "warning",
    });
  });

  test("a release outranks everything else", () => {
    expect(
      galleryStatus({
        status: "published",
        selectionStatus: "submitted",
        deliveredAt: "2027-01-01T10:00:00Z",
      }),
    ).toMatchObject({ label: "Released", turn: "client", tone: "success" });
  });
});

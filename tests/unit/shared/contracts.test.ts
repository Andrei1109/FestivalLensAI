import { describe, expect, it } from "vitest";
import { ImageValidationProviderError, PERMISSIONS, roleGrantsPermission } from "@/shared/contracts";
import {
  InMemoryJobService,
  InMemoryStorageService,
  MockImageValidationService,
} from "@/shared/contracts/testing";

describe("permissions", () => {
  it("grants organizer-only permissions to organizers only", () => {
    expect(roleGrantsPermission(["ORGANIZER"], "photos.moderate")).toBe(true);
    expect(roleGrantsPermission(["ARTIST", "BRAND", "FAN"], "photos.moderate")).toBe(false);
  });

  it("grants nothing to an empty role set", () => {
    for (const permission of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) {
      expect(roleGrantsPermission([], permission)).toBe(false);
    }
  });

  it("does not let artists manage festival configuration", () => {
    expect(roleGrantsPermission(["ARTIST"], "festival.manage")).toBe(false);
    expect(roleGrantsPermission(["ARTIST"], "artist.gallery.view")).toBe(true);
  });
});

describe("MockImageValidationService", () => {
  const svc = new MockImageValidationService();
  const input = (key: string) => ({
    festivalId: "f",
    imageRef: { area: "festival-photos-derived" as const, festivalId: "f", key: `festivals/f/${key}` },
    purpose: "festival_photo" as const,
    visualRules: [{ id: "r1", type: "festival_context", description: "stage visible", required: true }],
    correlationId: "c",
  });

  it("is deterministic and labelled as mock", async () => {
    const a = await svc.validateImage(input("asset-1"));
    expect(a).toMatchObject({ decision: "approved", provider: "mock" });
    expect((await svc.validateImage(input("asset-reject"))).decision).toBe("rejected");
    expect((await svc.validateImage(input("asset-review"))).decision).toBe("manual_review");
    expect(a.ruleResults).toEqual([{ ruleId: "r1", outcome: "pass", confidence: 0.9 }]);
  });

  it("does not treat a preview derivative as a manual review marker", async () => {
    expect((await svc.validateImage(input("photos/p1/preview.webp"))).decision).toBe("approved");
  });

  it("accepts an injected decision function", async () => {
    const forced = new MockImageValidationService(() => "reject");
    expect((await forced.validateImage(input("asset-1"))).ruleResults?.[0]?.outcome).toBe("fail");
  });

  it("raises classified provider errors", async () => {
    await expect(svc.validateImage(input("asset-timeout"))).rejects.toMatchObject({
      category: "timeout",
      retryable: true,
    });
    await expect(svc.validateImage(input("asset-fail"))).rejects.toBeInstanceOf(ImageValidationProviderError);
  });
});

describe("InMemoryJobService", () => {
  it("deduplicates by type + idempotency key", async () => {
    const jobs = new InMemoryJobService();
    const job = {
      type: "photo.process" as const,
      payload: { photoId: "p1" },
      idempotencyKey: "p1",
      correlationId: "c",
    };
    const first = await jobs.enqueue(job);
    const second = await jobs.enqueue(job);
    expect(first.deduplicated).toBe(false);
    expect(second).toEqual({ jobId: first.jobId, deduplicated: true });
    const other = await jobs.enqueue({ ...job, type: "photo.thumbnail.generate" });
    expect(other.jobId).not.toBe(first.jobId);
  });
});

describe("InMemoryStorageService", () => {
  it("verifies only objects that were actually uploaded", async () => {
    const storage = new InMemoryStorageService();
    const ref = {
      area: "festival-photos-original" as const,
      festivalId: "f",
      key: "festivals/f/photos/p/original",
    };
    expect(await storage.verifyUploadedObject(ref)).toBeNull();
    storage.simulateUpload(ref, new Uint8Array([1, 2, 3]), "image/jpeg");
    expect(await storage.verifyUploadedObject(ref)).toMatchObject({ sizeBytes: 3 });
    await expect(storage.readObject(ref, { maxBytes: 2 })).rejects.toThrow(/maxBytes/);
  });
});

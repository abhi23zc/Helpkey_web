import { afterEach, describe, expect, it } from "vitest";
import { publishedPropertyVideo } from "@/lib/property-video";

describe("public hotel video", () => {
  const base = process.env.PUBLIC_MEDIA_BASE_URL;
  afterEach(() => { if (base === undefined) delete process.env.PUBLIC_MEDIA_BASE_URL; else process.env.PUBLIC_MEDIA_BASE_URL = base; });
  it("exposes only the approved published generation belonging to the hotel", () => {
    process.env.PUBLIC_MEDIA_BASE_URL = "https://media.example.test";
    const checksum = "a".repeat(64), prefix = `property-videos/video1/${checksum}/generation1`;
    const asset = { kind: "property_video", propertyId: "hotel", checksum, moderationStatus: "approved", publication: { status: "published", sourceChecksum: checksum, requestId: "generation1", variants: { video: { objectKey: `${prefix}/video.mp4` }, poster: { objectKey: `${prefix}/poster.jpg` } } } };
    expect(publishedPropertyVideo("video1", "hotel", asset)).toEqual({ url: `https://media.example.test/${prefix}/video.mp4`, posterUrl: `https://media.example.test/${prefix}/poster.jpg` });
    for (const change of [{ propertyId: "other" }, { kind: "room_video" }, { deletedAt: 1 }, { moderationStatus: "pending" }, { publication: { ...asset.publication, status: "processing" } }, { checksum: "b".repeat(64) }, { publication: { ...asset.publication, variants: { ...asset.publication.variants, video: { objectKey: "room-videos/foreign/video.mp4" } } } }]) {
      expect(publishedPropertyVideo("video1", "hotel", { ...asset, ...change })).toBeNull();
    }
  });
});

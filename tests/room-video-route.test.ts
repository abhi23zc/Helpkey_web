import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ uid: "owner" as string | null, roomProperty: "hotel", writes: [] as unknown[], authorized: true }));
vi.mock("@/lib/api/handler", () => ({ withApiHandler: (handler: unknown) => handler }));
vi.mock("@/lib/api/cache", () => ({ invalidatePublic: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: async () => state.uid ? { uid: state.uid } : null }));
vi.mock("@/lib/partner/service", () => ({ propertyOwner: async () => { if (!state.authorized) throw new Error("FORBIDDEN"); } }));
vi.mock("@/lib/media-publication", () => ({ enqueuePublicationInTransaction: vi.fn() }));
vi.mock("@/lib/r2", () => ({ createPrivateUploadUrl: async () => ({ uploadUrl: "https://storage.example/upload", headers: {} }), createPrivateReadUrl: vi.fn(), copyPrivateObject: vi.fn(), deletePrivateObject: vi.fn(), verifyR2Object: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: { collection: (name: string) => ({ doc: () => name === "roomTypes" ? { get: async () => ({ exists: true, get: (field: string) => field === "propertyId" ? state.roomProperty : "active" }) } : { set: async (value: unknown) => { state.writes.push(value); } } }) } }));

import { POST } from "@/app/api/partner/properties/[propertyId]/room-types/[roomTypeId]/video/route";
const context = { params: Promise.resolve({ propertyId: "hotel", roomTypeId: "room" }) } as never;
const request = (body: unknown) => new Request("http://localhost/video", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const valid = { action: "upload", fileName: "tour.mp4", mimeType: "video/mp4", sizeBytes: 100 * 1024 * 1024, checksum: "a".repeat(64) };

describe("room video upload authorization", () => {
  beforeEach(() => { state.uid = "owner"; state.roomProperty = "hotel"; state.authorized = true; state.writes = []; });
  it("allows a room owner to authorize an MP4 at the 100 MB limit", async () => {
    const response = await POST(request(valid), context);
    expect(response.status).toBe(200);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]).toMatchObject({ kind: "room_video", propertyId: "hotel", roomTypeId: "room", ownerId: "owner" });
  });
  it.each([{ ...valid, sizeBytes: valid.sizeBytes + 1 }, { ...valid, sizeBytes: 0 }, { ...valid, mimeType: "image/png" }, { ...valid, checksum: "bad" }])("rejects invalid upload metadata", async body => {
    expect((await POST(request(body), context)).status).toBe(422);
    expect(state.writes).toHaveLength(0);
  });
  it("denies another property's room and unauthenticated or unauthorized users", async () => {
    state.roomProperty = "other"; expect((await POST(request(valid), context)).status).toBe(422);
    state.roomProperty = "hotel"; state.uid = null; expect((await POST(request(valid), context)).status).toBe(401);
    state.uid = "other"; state.authorized = false; expect((await POST(request(valid), context)).status).toBe(403);
    expect(state.writes).toHaveLength(0);
  });
});

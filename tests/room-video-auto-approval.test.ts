import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ creates: [] as unknown[], updates: [] as unknown[], publication: vi.fn(), pendingStatus: "pending", pendingRoom: false }));
vi.mock("@/lib/api/handler", () => ({ withApiHandler: (handler: unknown) => handler }));
vi.mock("@/lib/api/cache", () => ({ invalidatePublic: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: async () => ({ uid: "owner" }) }));
vi.mock("@/lib/partner/service", () => ({ propertyOwner: vi.fn() }));
vi.mock("@/lib/media-publication", () => ({ enqueuePublicationInTransaction: state.publication }));
vi.mock("@/lib/r2", () => ({ createPrivateUploadUrl: vi.fn(), createPrivateReadUrl: vi.fn(), copyPrivateObject: vi.fn(), deletePrivateObject: vi.fn(async () => {}), verifyR2Object: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => {
  const checksum = "a".repeat(64);
  const data: Record<string, Record<string, unknown>> = {
    roomTypes: { propertyId: "hotel", status: "active", pendingVideoId: "legacy" },
    properties: {}, propertyMemberships: { status: "active", role: "owner" },
    pendingUploads: { kind: "room_video", ownerId: "owner", propertyId: "hotel", roomTypeId: "room", expiresAt: Date.now() + 100000, objectKey: "upload", checksum, fileName: "tour.mp4", mimeType: "video/mp4", sizeBytes: 123 },
    mediaAssets: { kind: "room_video", propertyId: "hotel", roomTypeId: "room", moderationStatus: "pending", r2ObjectKey: "original", checksum },
  };
  const ref = (name: string, id = "new-video") => ({ name, id, get: async () => snapshot(name) });
  const snapshot = (name: string) => ({ exists: true, get: (key: string) => name === "roomTypes" && key === "pendingVideoId" && !state.pendingRoom ? null : data[name]?.[key], data: () => name === "mediaAssets" ? { ...data[name], moderationStatus: state.pendingStatus } : data[name] });
  return { adminDb: { collection: (name: string) => ({ doc: (id?: string) => ref(name, id) }), runTransaction: async (fn: (tx: unknown) => unknown) => fn({ get: async (r: { name: string }) => snapshot(r.name), create: (_r: unknown, value: unknown) => state.creates.push(value), update: (_r: unknown, value: unknown) => state.updates.push(value), delete: vi.fn() }) } };
});
import { POST } from "@/app/api/partner/properties/[propertyId]/room-types/[roomTypeId]/video/route";
const context = { params: Promise.resolve({ propertyId: "hotel", roomTypeId: "room" }) } as never;
const request = (body: unknown) => new Request("http://localhost/video", { method: "POST", body: JSON.stringify(body) });

describe("automatic room video publication", () => {
  beforeEach(() => { state.creates = []; state.updates = []; state.publication.mockReset(); state.pendingStatus = "pending"; state.pendingRoom = false; });
  it("approves a completed upload and queues publication in the same transaction", async () => {
    // The room has no in-flight replacement for this upload.
    const response = await POST(request({ action: "finalize", uploadId: "5c5d5ab8-731e-49f3-b4d2-bb7ae3151b99" }), context);
    expect(response.status).toBe(200);
    expect(state.creates[0]).toMatchObject({ kind: "room_video", moderationStatus: "approved" });
    expect(state.publication).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ operation: "publish", assetType: "room_video", assetId: "new-video" }));
  });
  it("queues an existing pending video, without re-approving a rejected one", async () => {
    state.pendingRoom = true;
    expect((await POST(request({ action: "process", id: "legacy" }), context)).status).toBe(200);
    expect(state.updates).toContainEqual(expect.objectContaining({ moderationStatus: "approved" }));
    expect(state.publication).toHaveBeenCalledTimes(1);
    state.publication.mockClear(); state.pendingStatus = "rejected";
    expect((await POST(request({ action: "process", id: "legacy" }), context)).status).toBe(200);
    expect(state.publication).not.toHaveBeenCalled();
  });
});

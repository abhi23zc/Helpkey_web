import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ creates: [] as unknown[], updates: [] as unknown[], publication: vi.fn(), role: "owner", pending: false }));
vi.mock("@/lib/api/handler", () => ({ withApiHandler: (handler: unknown) => handler }));
vi.mock("@/lib/api/cache", () => ({ invalidatePublic: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: async () => ({ uid: "owner" }) }));
vi.mock("@/lib/partner/service", () => ({ propertyOwner: vi.fn() }));
vi.mock("@/lib/media-publication", () => ({ enqueuePublicationInTransaction: state.publication }));
vi.mock("@/lib/r2", () => ({ createPrivateUploadUrl: vi.fn(), createPrivateReadUrl: vi.fn(), copyPrivateObject: vi.fn(), deletePrivateObject: vi.fn(async () => {}), verifyR2Object: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => {
  const checksum = "a".repeat(64);
  const data: Record<string, Record<string, unknown>> = {
    properties: { videoId: "old-video" }, propertyMemberships: { status: "active" },
    pendingUploads: { kind: "property_video", ownerId: "owner", propertyId: "hotel", expiresAt: Date.now() + 100000, objectKey: "upload", checksum, fileName: "hotel.mp4", mimeType: "video/mp4", sizeBytes: 123 },
  };
  const snapshot = (name: string) => ({ exists: true, get: (key: string) => name === "propertyMemberships" && key === "role" ? state.role : name === "properties" && key === "pendingVideoId" ? (state.pending ? "other-video" : null) : data[name]?.[key], data: () => data[name] });
  const ref = (name: string, id = "new-video") => ({ name, id, get: async () => snapshot(name) });
  return { adminDb: { collection: (name: string) => ({ doc: (id?: string) => ref(name, id) }), runTransaction: async (fn: (tx: unknown) => unknown) => fn({ get: async (r: { name: string }) => snapshot(r.name), create: (_r: unknown, value: unknown) => state.creates.push(value), update: (_r: unknown, value: unknown) => state.updates.push(value), delete: vi.fn() }) } };
});
import { POST } from "@/app/api/partner/properties/[propertyId]/video/route";
const context = { params: Promise.resolve({ propertyId: "hotel" }) } as never;
const request = () => new Request("http://localhost/video", { method: "POST", body: JSON.stringify({ action: "finalize", uploadId: "5c5d5ab8-731e-49f3-b4d2-bb7ae3151b99" }) });
describe("hotel video uploads", () => {
  beforeEach(() => { state.creates = []; state.updates = []; state.publication.mockReset(); state.role = "owner"; state.pending = false; });
  it("automatically approves a hotel video and keeps the existing video during processing", async () => {
    expect((await POST(request(), context)).status).toBe(200);
    expect(state.creates[0]).toMatchObject({ kind: "property_video", propertyId: "hotel", moderationStatus: "approved" });
    expect(state.updates).toContainEqual(expect.objectContaining({ pendingVideoId: "new-video" }));
    expect(state.updates.every(update => !("videoId" in (update as object)))).toBe(true);
    expect(state.publication).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ operation: "publish", assetType: "property_video" }));
  });
  it("rejects a non-owner and does not overwrite a processing replacement", async () => {
    state.role = "manager"; expect((await POST(request(), context)).status).toBe(403); expect(state.publication).not.toHaveBeenCalled();
    state.role = "owner"; state.pending = true; expect((await POST(request(), context)).status).toBe(422); expect(state.publication).not.toHaveBeenCalled();
  });
});

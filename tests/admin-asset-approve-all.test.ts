import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), admin: vi.fn(), transaction: vi.fn(), get: vi.fn(), update: vi.fn(), publication: vi.fn() }));
vi.mock("@/lib/api/handler", () => ({ withApiHandler: (handler: unknown) => handler }));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: mocks.auth }));
vi.mock("@/lib/admin/data", () => ({ requireAdmin: mocks.admin }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: {
    collection: (name: string) => ({
      name,
      doc: (id: string) => ({ name, id }),
      where: () => ({ name }),
    }),
    runTransaction: mocks.transaction,
  },
}));
vi.mock("@/lib/media-publication", () => ({ enqueuePublicationInTransaction: mocks.publication }));
import { POST } from "@/app/api/admin/properties/[propertyId]/assets/[assetType]/approve-all/route";

const context = (assetType = "media") => ({ params: Promise.resolve({ propertyId: "property", assetType }) });
const request = () => new Request("http://localhost/api/admin/properties/property/assets/media/approve-all", { method: "POST" });
const property = (exists = true) => ({ exists, data: () => ({ id: "property" }) });
const asset = (id: string, data: Record<string, unknown>) => ({ id, ref: { name: "mediaAssets", id }, data: () => ({ id, ...data }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ uid: "admin" });
  mocks.admin.mockResolvedValue({});
  mocks.transaction.mockImplementation(async callback => callback({ get: mocks.get, update: mocks.update }));
});

describe("bulk photo approval", () => {
  it("approves every eligible pending photo and queues publication", async () => {
    mocks.get.mockImplementation(async (ref: { name: string }) => {
      if (ref.name === "properties") return property();
      return {
        docs: [
          asset("pending", { kind: "property_image", moderationStatus: "pending", r2ObjectKey: "originals/pending", checksum: "a".repeat(64) }),
          asset("approved", { kind: "property_image", moderationStatus: "approved", r2ObjectKey: "originals/approved", checksum: "b".repeat(64) }),
          asset("queued", { kind: "property_image", moderationStatus: "pending", publication: { status: "queued" }, r2ObjectKey: "originals/queued", checksum: "c".repeat(64) }),
          asset("other", { kind: "review_photo", moderationStatus: "pending", r2ObjectKey: "originals/other", checksum: "d".repeat(64) }),
        ],
      };
    });

    const response = await POST(request(), context());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, approved: 1 });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ id: "pending" }), expect.objectContaining({ moderationStatus: "approved", reviewedBy: "admin", reviewReason: null }));
    expect(mocks.publication).toHaveBeenCalledTimes(1);
    expect(mocks.publication).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ operation: "publish", assetId: "pending", sourceObjectKey: "originals/pending" }));
  });

  it("requires an admin session", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await POST(request(), context())).status).toBe(401);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("only supports photo assets", async () => {
    expect((await POST(request(), context("documents"))).status).toBe(422);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("returns a recoverable response when the property is missing", async () => {
    mocks.get.mockResolvedValue(property(false));
    const response = await POST(request(), context());
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("PROPERTY_NOT_FOUND");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

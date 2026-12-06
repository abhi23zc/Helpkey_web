import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/types/auth";

const { getUser, loadShell } = vi.hoisted(() => ({ getUser: vi.fn(), loadShell: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: getUser }));
vi.mock("@/lib/services/partner-shell", () => ({ loadPartnerShell: loadShell }));
vi.mock("@/lib/partner/service", () => ({ beginOnboarding: vi.fn(), startPropertyDraft: vi.fn() }));
vi.mock("@/lib/partner/pms/route-access", () => ({ authorizePartnerRequest: vi.fn() }));

import { GET } from "@/app/api/partner/onboarding/route";

const user: AppUser = {
  uid: "new-user", fullName: "New User", email: null, phoneNumber: null,
  photoURL: null, roles: ["customer"], accountStatus: "active", isActive: true,
  emailVerified: false, phoneVerified: false, preferredLanguage: "en",
  createdAt: null, updatedAt: null, lastLoginAt: null,
};
const request = () => GET(new Request("http://localhost/api/partner/onboarding"), undefined);

describe("onboarding listings", () => {
  beforeEach(() => { vi.clearAllMocks(); getUser.mockResolvedValue(user); });

  it("returns an empty list for a new active customer", async () => {
    const response = await request();
    expect(response.status).toBe(200);
    expect((await response.json()).properties).toEqual([]);
    expect(loadShell).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("loads existing partners through the authorized shell", async () => {
    const partner = { ...user, roles: ["customer", "partner"] };
    getUser.mockResolvedValue(partner);
    loadShell.mockResolvedValue({ properties: [{ id: "draft" }] });
    const response = await request();
    expect((await response.json()).properties).toEqual([{ id: "draft" }]);
    expect(loadShell).toHaveBeenCalledWith(partner);
  });

  it("rejects unauthenticated and inactive users", async () => {
    getUser.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...user, accountStatus: "suspended", isActive: false });
    expect((await request()).status).toBe(401);
    expect((await request()).status).toBe(403);
    expect(loadShell).not.toHaveBeenCalled();
  });

  it("does not hide failures loading an existing partner's listings", async () => {
    getUser.mockResolvedValue({ ...user, roles: ["partner"] });
    loadShell.mockRejectedValue(new Error("database unavailable"));
    expect((await request()).status).toBe(500);
  });
});

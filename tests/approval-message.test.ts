import { describe, expect, it } from "vitest";
import { approvalMessage, approvalRecipient, pauseMessage } from "@/lib/partner/approval-message";

describe("property approval WhatsApp", () => {
  it("includes the approved template and partner dashboard", () => {
    const message = approvalMessage({ propertyName: "Grand Venice", city: "Kanpur", state: "Uttar Pradesh", ownerName: "Abhishek", approvedAt: "2026-12-06T10:00:00Z" }, "https://helpke.workwebify.in");
    for (const value of ["Your hotel listing has been approved", "Abhishek", "Grand Venice", "Kanpur, Uttar Pradesh", "IST", "activate bookings", "https://helpke.workwebify.in/partner/dashboard"]) expect(message).toContain(value);
  });
  it("uses the owner number, then the verification contact", () => {
    expect(approvalRecipient("+91 98765 43210", "+919999999999")).toBe("+919876543210");
    expect(approvalRecipient(null, "+919999999999")).toBe("+919999999999");
    expect(approvalRecipient("bad", null)).toBeNull();
  });
  it("rejects insecure dashboard links", () => {
    expect(() => approvalMessage({ propertyName: "Hotel", city: "", state: "", ownerName: "Partner", approvedAt: "2026-12-06T10:00:00Z" }, "http://example.com")).toThrow("ADMIN_ALERT_INVALID_BASE_URL");
  });
});

describe("property pause WhatsApp", () => {
  it("includes the pause reason and dashboard link", () => {
    const data = { propertyName: "Grand Venice", city: "Kanpur", state: "Uttar Pradesh", ownerName: "Abhishek", pausedAt: "2026-12-06T10:00:00Z", reason: "Please update the photos" };
    const message = pauseMessage(data, "https://helpke.workwebify.in");
    for (const value of ["listing has been paused", "Grand Venice", "Kanpur, Uttar Pradesh", "Abhishek", "Please update the photos", "IST", "https://helpke.workwebify.in/partner/dashboard"]) expect(message).toContain(value);
    expect(pauseMessage({ ...data, reason: "" }, "https://helpke.workwebify.in")).toContain("Reason:* Not provided");
  });
});

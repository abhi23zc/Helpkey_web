import { describe, expect, it } from "vitest";
import { adminPhone, submissionMessage } from "@/lib/partner/submission-message";

const data = { propertyId: "hotel-1", propertyName: "Grand Venice", propertyType: "hotel", city: "Kanpur", state: "Uttar Pradesh", ownerName: "Owner", phone: "+919876543210", email: "owner@example.com", submittedAt: "2026-12-06T10:00:00Z", attempt: 1 };

describe("admin submission WhatsApp", () => {
  it("formats the approved details and direct review link", () => {
    const message = submissionMessage(data, "https://example.com");
    for (const value of ["New hotel submitted for review", "Grand Venice", "Kanpur, Uttar Pradesh", "Owner", data.phone, data.email, "https://example.com/admin/properties/hotel-1", "IST"]) expect(message).toContain(value);
    expect(submissionMessage({ ...data, attempt: 2 }, "https://example.com")).toContain("Hotel resubmitted for review");
  });
  it("accepts international admin numbers and rejects invalid ones", () => {
    expect(adminPhone("+91 98765 43210")).toBe("+919876543210");
    expect(adminPhone("9876543210")).toBeNull();
    expect(adminPhone(null)).toBeNull();
  });
  it("rejects insecure public admin origins", () => {
    expect(() => submissionMessage(data, "http://example.com")).toThrow("ADMIN_ALERT_INVALID_BASE_URL");
  });
});

import { describe, expect, it } from "vitest";
import type { StayRequest } from "@/lib/stay/contracts";
import { prepareStayWhatsapp, renderStayWhatsapp, type StayWhatsappEvent } from "@/lib/stay/whatsapp";

const now = Date.parse("2026-12-07T10:00:00Z");
const expiresAt = "2026-12-08T10:00:00Z";
const request = {
  id: "aroma",
  name: "Room Aroma",
  variantName: "Lavender",
  status: "requested",
  settlement: "awaiting_customer",
  quote: { version: 2, amountPaise: 15000, status: "offered", expiresAt },
} as StayRequest;
const booking = {
  guestId: "guest",
  bookingContact: { phone: "+919876543211" },
  leadGuest: { phone: "+919876543210" },
  bookingStatus: "confirmed",
  endAt: "2026-12-09T10:00:00Z",
  propertyName: "Grand Venice",
  confirmationCode: "HK-123",
  timezone: "Asia/Kolkata",
  customizations: [request],
};
const quote: StayWhatsappEvent = { kind: "quote", requestId: request.id, version: 2 };

describe("guest request WhatsApp", () => {
  it("uses saved quote pricing and booking contact, and skips old or expired versions", () => {
    const result = prepareStayWhatsapp(booking, quote, undefined, now);
    expect(result).toMatchObject({ recipient: "+919876543211", canOpenBooking: true });
    if ("reason" in result) throw new Error(result.reason);
    expect(result.lines.join("\n")).toContain("₹150 for Room Aroma · Lavender");
    expect(result.lines.join("\n")).toContain("hotel time");
    expect(prepareStayWhatsapp(booking, { ...quote, version: 1 }, undefined, now)).toEqual({ reason: "STAY_EVENT_OBSOLETE" });
    expect(prepareStayWhatsapp(booking, quote, undefined, Date.parse(expiresAt))).toEqual({ reason: "STAY_EVENT_OBSOLETE" });
  });

  it("falls back to the lead guest and directs unlinked manual bookings to the hotel", () => {
    const manual = { ...booking, source: "manual_partner", bookingContact: { phone: "invalid" } };
    const result = prepareStayWhatsapp(manual, quote, undefined, now);
    expect(result).toMatchObject({ recipient: "+919876543210", canOpenBooking: false });
    if ("reason" in result) throw new Error(result.reason);
    expect(renderStayWhatsapp(result, "booking-id", undefined)).toContain("Contact the hotel");
    expect(prepareStayWhatsapp({ ...manual, leadGuest: { phone: "" } }, quote, undefined, now)).toEqual({ reason: "INVALID_OR_MISSING_PHONE" });
  });

  it("uses the exact capture for payment confirmation and the current refund state for a second capture", () => {
    const paid = { ...booking, stayPaymentReceipts: [{ requestId: request.id, quoteVersion: 2, paymentId: "first", orderId: "order", amountPaise: 15000, status: "paid" as const, scope: "Aroma" }] };
    const confirmation = prepareStayWhatsapp(paid, { kind: "paid", paymentId: "first", orderId: "order" }, undefined, now);
    expect(confirmation).toMatchObject({ lines: expect.arrayContaining(["Payment of ₹150 received. Your selected extras are confirmed."]) });
    const event = { kind: "refund", paymentId: "second", refundId: "refund" } as const;
    const result = prepareStayWhatsapp(paid, event, { paymentId: "second", status: "processed" }, now);
    expect(result).toMatchObject({ lines: expect.arrayContaining(["The refund for this payment has been processed."]) });
    expect(prepareStayWhatsapp(paid, { kind: "paid", paymentId: "second", orderId: "order" }, undefined, now)).toEqual({ reason: "STAY_EVENT_OBSOLETE" });
  });
});

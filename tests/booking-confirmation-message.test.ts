import { describe, expect, it } from "vitest";
import { confirmationMessage, confirmationRecipients } from "@/lib/booking/confirmation-message";

const booking = { id: "booking-1", guestId: "guest", confirmationCode: "HK-123", propertyName: "Grand Venice", roomType: { name: "Deluxe" }, leadGuest: { name: "Staying Guest", phone: "+919876543210", adultAadhaarLastFour: ["1234"] }, bookingContact: { name: "Booking Contact", phone: "+919876543211" }, startAt: "2026-12-08T08:30:00Z", endAt: "2026-12-09T05:30:00Z", timezone: "Asia/Kolkata", adults: 2, children: 1, infants: 0, currency: "INR", totalPaise: 420000, paidPaise: 200000, balanceDuePaise: 220000 };

describe("booking confirmation messages", () => {
  it("uses booking contact and the owner first, falling back to lead and reservations phones", () => {
    expect(confirmationRecipients(booking, { customerEditing: { reservationsPhone: "+919876543212" } }, { phoneNumber: "+919876543213" })).toEqual({ customer: "+919876543211", hotel: "+919876543213" });
    expect(confirmationRecipients({ ...booking, bookingContact: null }, { customerEditing: { reservationsPhone: "+919876543212" } }, { phoneNumber: "invalid" })).toEqual({ customer: "+919876543210", hotel: "+919876543212" });
    expect(confirmationRecipients({}, {}, {})).toEqual({ customer: null, hotel: null });
  });
  it("formats separate messages with correct recipient, stay, payment and secure links", () => {
    const customer = confirmationMessage(booking, "customer", "https://helpkey.example");
    const hotel = confirmationMessage(booking, "hotel", "https://helpkey.example");
    expect(customer).toContain("Hi Booking Contact");
    expect(customer).toContain("/trips/booking-1");
    expect(customer).toContain("2,200.00");
    expect(customer).toContain("8 Dec 2026");
    expect(hotel).toContain("Staying Guest");
    expect(hotel).toContain("/partner/reservations");
    expect(customer + hotel).not.toContain("1234");
  });
  it("omits customer links for unlinked manual bookings and rejects unsafe origins", () => {
    expect(confirmationMessage({ ...booking, source: "manual_partner" }, "customer", "https://helpkey.example")).not.toContain("/trips/");
    expect(() => confirmationMessage(booking, "hotel", "http://helpkey.example")).toThrow("BOOKING_CONFIRMATION_BASE_URL_INVALID");
    expect(() => confirmationMessage(booking, "hotel", undefined)).toThrow("BOOKING_CONFIRMATION_BASE_URL_REQUIRED");
  });
});

import type { DocumentData } from "firebase-admin/firestore";
import { adminPhone } from "@/lib/partner/submission-message";

type RecordData = DocumentData;
export type ConfirmationAudience = "customer" | "hotel";

export function confirmationRecipients(booking: RecordData, property: RecordData, owner: RecordData) {
  return {
    customer: adminPhone(booking.bookingContact?.phone) ?? adminPhone(booking.leadGuest?.phone),
    hotel: adminPhone(owner.phoneNumber) ?? adminPhone(property.customerEditing?.reservationsPhone),
  };
}

function origin(value: string | undefined) {
  if (!value) throw new Error("BOOKING_CONFIRMATION_BASE_URL_REQUIRED");
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error("BOOKING_CONFIRMATION_BASE_URL_INVALID"); }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))) throw new Error("BOOKING_CONFIRMATION_BASE_URL_INVALID");
  return parsed.origin;
}

function dateTime(instant: unknown, date: unknown, time: unknown, timezone: string) {
  if (typeof instant === "string" && Number.isFinite(Date.parse(instant))) {
    try { return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(instant)); } catch { /* Use the stored local date. */ }
  }
  return [typeof date === "string" ? date : "Not available", typeof time === "string" ? time : ""].filter(Boolean).join(" ");
}
function money(value: unknown, currency: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  try { return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value / 100); } catch { return `${(value / 100).toFixed(2)} ${currency}`; }
}

export function confirmationMessage(booking: RecordData, audience: ConfirmationAudience, baseUrl: string | undefined) {
  const base = origin(baseUrl);
  const hotel = booking.propertyName || "Hotel", guest = booking.leadGuest?.name || "Guest";
  const timezone = booking.timezone || "Asia/Kolkata", currency = booking.currency || "INR";
  const start = dateTime(booking.startAt, booking.checkIn, booking.arrivalTime, timezone);
  const end = dateTime(booking.endAt, booking.checkOut, booking.departureTime, timezone);
  const guests = [booking.adults, booking.children, booking.infants].reduce<number>((sum, n) => sum + (typeof n === "number" ? n : 0), 0);
  const total = money(booking.totalPaise, currency), paid = money(booking.paidPaise, currency);
  const balanceValue = typeof booking.balanceDuePaise === "number" ? booking.balanceDuePaise : typeof booking.totalPaise === "number" && typeof booking.paidPaise === "number" ? Math.max(0, booking.totalPaise - booking.paidPaise) : null;
  const balance = money(balanceValue, currency);
  const lines = audience === "customer" ? ["✅ *Booking confirmed*", "", `Hi ${booking.bookingContact?.name || guest}, your stay at *${hotel}* is confirmed.`] : ["🔔 *New booking confirmed*", "", `${hotel} has a new confirmed reservation.`];
  lines.push("", `*Booking ID:* ${booking.confirmationCode || "Not available"}`);
  if (audience === "hotel") lines.push(`*Guest:* ${guest}`);
  lines.push(`*Room:* ${booking.roomType?.name || "Room"}`, `*Check-in:* ${start}`, `*Check-out:* ${end}`);
  if (guests) lines.push(`*Guests:* ${guests}`);
  if (total) lines.push(`*Booking total:* ${total}`);
  if (paid) lines.push(`*Paid:* ${paid}`);
  if (balance) lines.push(`*Balance:* ${balance}`);
  lines.push("");
  if (audience === "hotel") lines.push(`View reservations: ${new URL("/partner/reservations", base)}`, "", "— Helpkey");
  else {
    if (booking.source !== "manual_partner" && booking.guestId && booking.id) lines.push(`View your booking: ${new URL(`/trips/${encodeURIComponent(booking.id)}`, base)}`, "");
    lines.push("Thank you for booking with Helpkey.");
  }
  return lines.join("\n");
}

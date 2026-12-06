import { adminPhone } from "./submission-message";

export function approvalRecipient(ownerPhone: unknown, verificationPhone: unknown) {
  return adminPhone(ownerPhone) ?? adminPhone(verificationPhone);
}

export function approvalMessage(data: { propertyName: string; city: string; state: string; ownerName: string; approvedAt: string }, baseUrl: string) {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname))) throw new Error("ADMIN_ALERT_INVALID_BASE_URL");
  const link = new URL("/partner/dashboard", base.origin).toString();
  const location = [data.city, data.state].filter(Boolean).join(", ") || "Not provided";
  const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(data.approvedAt));
  return `🎉 *Your hotel listing has been approved!*\n\nHello ${data.ownerName},\n\nGreat news! Your hotel has been approved by the Helpkey team.\n\n*Hotel:* ${data.propertyName}\n*Location:* ${location}\n*Approved on:* ${when} IST\n\nTo start receiving bookings, complete your booking setup and activate bookings from your partner dashboard.\n\n*Open your dashboard:* ${link}\n\nThank you for partnering with Helpkey!`;
}

export function pauseMessage(data: { propertyName: string; city: string; state: string; ownerName: string; pausedAt: string; reason: string }, baseUrl: string) {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname))) throw new Error("ADMIN_ALERT_INVALID_BASE_URL");
  const link = new URL("/partner/dashboard", base.origin).toString();
  const location = [data.city, data.state].filter(Boolean).join(", ") || "Not provided";
  const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(data.pausedAt));
  return `⏸️ *Your hotel listing has been paused*\n\nHello ${data.ownerName},\n\nYour hotel listing has been paused by the Helpkey team.\n\n*Hotel:* ${data.propertyName}\n*Location:* ${location}\n*Paused on:* ${when} IST\n*Reason:* ${data.reason || "Not provided"}\n\nWhile your listing is paused, guests cannot make new bookings at your hotel. Please check your partner dashboard for details and any steps needed to restore your listing.\n\n*Open your dashboard:* ${link}\n\nIf you need help, please contact Helpkey support.`;
}

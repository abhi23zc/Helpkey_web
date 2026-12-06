import "server-only";

import { providerFetch } from "@/lib/providers/http";
import type { MessageRequest, MessagingProvider } from "./types";

/** Compatibility adapter for the existing Dineezy-compatible endpoint. */
export const dineezyProvider: MessagingProvider = {
  async send(request: MessageRequest) {
    if (request.content.kind !== "text") throw new Error("MESSAGE_TEMPLATE_UNSUPPORTED");
    const isOtp = request.purpose === "otp";
    const key = isOtp
      ? process.env.WHATSAPP_OTP_API_KEY ?? process.env.DINEEZY_WHATSAPP_API_KEY
      : process.env.WHATSAPP_BOOKING_API_KEY;
    const base = isOtp
      ? process.env.WHATSAPP_OTP_API_URL ?? "https://api2.dineezy.in/api/v1/dev/create-message"
      : process.env.WHATSAPP_BOOKING_API_URL;
    if (!key || !base) throw new Error(isOtp ? "WHATSAPP_OTP_API_KEY is required." : "BOOKING_WHATSAPP_NOT_CONFIGURED");
    if (!isOtp && !/^\+\d{6,15}$/.test(request.recipient)) throw new Error("INVALID_RECIPIENT");
    let url: URL;
    try { url = new URL(base); } catch { throw new Error("INVALID_PROVIDER_URL"); }
    if (!isOtp && url.protocol !== "https:") throw new Error("INVALID_PROVIDER_URL");
    url.searchParams.set("apikey", key);
    url.searchParams.set("to", request.recipient);
    url.searchParams.set("message", request.content.text);

    const response = await providerFetch("whatsapp", url, { method: "GET", timeoutMs: 8000, idempotent: false });
    if (isOtp) {
      if (!response.ok) throw new Error("OTP_SEND_FAILED");
      return { status: "accepted", providerMessageId: null };
    }
    let result: { success?: unknown; status?: unknown; id?: unknown };
    try { result = await response.json(); } catch { throw new Error("BOOKING_WHATSAPP_REJECTED"); }
    if (!result || typeof result !== "object") throw new Error("BOOKING_WHATSAPP_REJECTED");
    if (!response.ok || !(result.success === true || result.status === true || result.status === "success")) {
      throw new Error("BOOKING_WHATSAPP_REJECTED");
    }
    return { status: "accepted", providerMessageId: typeof result.id === "string" ? result.id : null };
  },
};

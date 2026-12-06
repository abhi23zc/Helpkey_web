import { customerOwnsBooking } from "@/lib/booking/customer-access";
import { formatMoney } from "@/lib/customer/offer";
import { adminPhone } from "@/lib/partner/submission-message";
import type { StayPaymentReceipt, StayRequest } from "./contracts";
import type { ExtrasOffer } from "./offer-domain";

export type StayWhatsappEvent =
  | { kind: "approve_free" | "decline"; requestId: string; updatedAt: string }
  | { kind: "quote"; requestId: string; version: number }
  | { kind: "offer"; offerId: string; version: number }
  | { kind: "paid"; paymentId: string; orderId: string }
  | { kind: "refund"; paymentId: string; refundId: string };

type StayBooking = Parameters<typeof customerOwnsBooking>[0] & {
  bookingStatus?: string;
  endAt?: string;
  propertyName?: string;
  confirmationCode?: string;
  currency?: string;
  timezone?: string;
  customizations?: StayRequest[];
  extrasOffers?: ExtrasOffer[];
  stayPaymentReceipts?: StayPaymentReceipt[];
  bookingContact?: { phone?: unknown };
  leadGuest?: { phone?: unknown };
};

type Refund = { paymentId?: string; status?: string; backgroundAttention?: { refunds?: boolean } };
type Notice = { recipient: string; lines: string[]; canOpenBooking: boolean };
type Skipped = { reason: "STAY_EVENT_OBSOLETE" | "INVALID_OR_MISSING_PHONE" };

function clean(value: string, limit: number) {
  return value.replace(/[\s*_`~]+/g, " ").trim().slice(0, limit);
}

function requestName(request: StayRequest) {
  return clean([request.name, request.variantName].filter(Boolean).join(" · "), 120) || "Guest request";
}

function expiry(iso: string, timezone = "Asia/Kolkata") {
  try {
    return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString();
  }
}

export function prepareStayWhatsapp(
  booking: StayBooking | undefined,
  event: StayWhatsappEvent,
  refund?: Refund,
  now = Date.now(),
): Notice | Skipped {
  const obsolete = { reason: "STAY_EVENT_OBSOLETE" } as const;
  if (!booking) return obsolete;
  const { kind } = event;
  const requests = booking.customizations ?? [];
  const request = "requestId" in event ? requests.find(item => item.id === event.requestId) : undefined;
  const currency = /^[A-Z]{3}$/.test(booking.currency ?? "") ? booking.currency : "INR";
  const money = (paise: number) => formatMoney(paise, currency);
  const active = ["confirmed", "checked_in"].includes(booking.bookingStatus ?? "") &&
    (!booking.endAt || Date.parse(booking.endAt) > now);
  let lines: string[];
  switch (kind) {
    case "approve_free":
      if (!active || !request || request.updatedAt !== event.updatedAt ||
        request.settlement !== "included" || !["confirmed", "fulfilled"].includes(request.status)) return obsolete;
      lines = [`Your request for ${requestName(request)} is approved. No payment is required.`];
      break;
    case "decline":
      if (!active || !request || request.status !== "declined" || request.updatedAt !== event.updatedAt) return obsolete;
      lines = [`The hotel could not approve your request for ${requestName(request)}.`];
      if (request.response) lines.push(`Hotel’s explanation: ${clean(request.response, 500)}`);
      break;
    case "quote": {
      const quote = request?.quote;
      if (!active || !request || request.offerDraft || request.offerId ||
        request.status !== "requested" || request.settlement !== "awaiting_customer" ||
        quote?.version !== event.version || quote.status !== "offered" ||
        !(Date.parse(quote.expiresAt) > now)) return obsolete;
      lines = quote.amountPaise === 0
        ? [`The hotel sent a free offer for ${requestName(request)}. Review and accept it to confirm.`]
        : [`The hotel sent a quote of ${money(quote.amountPaise)} for ${requestName(request)}. Review and accept it, then pay to confirm the request.`];
      lines.push(`Expires: ${expiry(quote.expiresAt, booking.timezone)} (hotel time)`);
      break;
    }
    case "offer": {
      const offer = booking.extrasOffers?.find(item => item.id === event.offerId);
      if (!active || !offer || offer.status !== "offered" || offer.version !== event.version ||
        !offer.items.length || !(Date.parse(offer.expiresAt) > now)) return obsolete;
      const items: string[] = [];
      for (const item of offer.items) {
        const extra = requests.find(request => request.id === item.requestId);
        if (!extra || extra.offerId !== offer.id || extra.offerDraft || extra.status !== "requested" ||
          extra.settlement !== "awaiting_customer" || extra.quote?.status !== "offered" ||
          extra.quote.version !== item.quoteVersion || extra.quote.amountPaise !== item.amountPaise ||
          !(Date.parse(extra.quote.expiresAt) > now)) return obsolete;
        items.push(`• ${requestName(extra)} — ${money(item.amountPaise)}`);
      }
      lines = ["The hotel sent an offer for your extras.", ...items.slice(0, 8)];
      if (items.length > 8) lines.push(`Plus ${items.length - 8} more in your booking.`);
      lines.push(`Expires: ${expiry(offer.expiresAt, booking.timezone)} (hotel time)`,
        "Choose the extras you want, accept the offer, and pay for your selection.");
      break;
    }
    case "paid": {
      const receipts = booking.stayPaymentReceipts?.filter(receipt => receipt.paymentId === event.paymentId && receipt.orderId === event.orderId);
      if (!receipts?.length || receipts.some(receipt => receipt.status !== "paid")) return obsolete;
      const amount = receipts.reduce((total, receipt) => total + receipt.amountPaise, 0);
      const names = receipts.map(receipt => {
        const extra = requests.find(request => request.id === receipt.requestId);
        return extra ? requestName(extra) : "Guest request";
      });
      lines = [`Payment of ${money(amount)} received. Your selected extras are confirmed.`, names.slice(0, 8).join(", ")];
      if (names.length > 8) lines.push(`Plus ${names.length - 8} more in your booking.`);
      break;
    }
    case "refund":
      if (refund?.paymentId !== event.paymentId) return obsolete;
      lines = ["We couldn’t apply this payment to your extras."];
      if (refund.status === "processed") lines.push("The refund for this payment has been processed.");
      else if (!refund.backgroundAttention?.refunds && ["pending", "retry", "processing"].includes(refund.status ?? "")) {
        lines.push("The refund for this payment is pending.");
      } else lines.push("Contact Helpkey support for help with this refund.");
      break;
  }

  const recipient = adminPhone(booking.bookingContact?.phone) ?? adminPhone(booking.leadGuest?.phone);
  if (!recipient) return { reason: "INVALID_OR_MISSING_PHONE" };
  return {
    recipient,
    lines: [`*Guest request update · ${clean(booking.propertyName || "Helpkey", 120)}*`,
      `Booking: ${clean(booking.confirmationCode || "", 80)}`, "", ...lines],
    canOpenBooking: typeof booking.guestId === "string" && customerOwnsBooking(booking, booking.guestId),
  };
}

export function renderStayWhatsapp(notice: Notice, bookingId: string, baseUrl: string | undefined) {
  const lines = [...notice.lines, ""];
  if (notice.canOpenBooking) {
    let base: URL;
    try { base = new URL(baseUrl ?? ""); }
    catch { throw new Error("STAY_WHATSAPP_ORIGIN_INVALID"); }
    if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname))) {
      throw new Error("STAY_WHATSAPP_ORIGIN_INVALID");
    }
    lines.push(`View your requests: ${new URL(`/trips/${encodeURIComponent(bookingId)}#customizations`, base.origin)}`);
  } else lines.push("Contact the hotel to review your request or arrange next steps.");
  return [...lines, "— Helpkey"].join("\n");
}

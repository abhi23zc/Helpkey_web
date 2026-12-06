import "server-only";
import { randomUUID } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { sendMessage } from "@/lib/messaging/service";
import { retryDelay } from "@/lib/background/config";
import { prepareStayWhatsapp, renderStayWhatsapp, type StayWhatsappEvent } from "@/lib/stay/whatsapp";
/** Separate booking sender; OTP configuration and delivery are deliberately independent. */
export async function processBookingWhatsapp(id: string) {
  const ref = adminDb.collection("bookingNotificationOutbox").doc(id),
    lease = randomUUID();
  const event = await adminDb.runTransaction(async (tx) => {
    const e = (await tx.get(ref)).data();
    if (
      !e ||
      !["pending", "retry"].includes(e.status) ||
      e.nextAttemptAt.toMillis() > Date.now() ||
      e.leaseExpiresAt?.toMillis() > Date.now()
    )
      return null;
    if (e.purpose === "booking_confirmation") {
      const booking = (await tx.get(adminDb.collection("bookings").doc(e.bookingId))).data();
      if (!booking || ["cancelled", "expired", "payment_failed", "no_show"].includes(booking.bookingStatus)) {
        tx.update(ref, { status: "skipped", reason: "BOOKING_NO_LONGER_ACTIVE", completedAt: FieldValue.serverTimestamp() });
        return null;
      }
    }
    const stayEvent = e.purpose === "stay_request" ? e.stayEvent as StayWhatsappEvent : null;
    let notice: Parameters<typeof renderStayWhatsapp>[0] | undefined;
    if (stayEvent) {
      const booking = (await tx.get(adminDb.collection("bookings").doc(e.bookingId))).data();
      const refund = stayEvent.kind === "refund"
        ? (await tx.get(adminDb.collection("refunds").doc(stayEvent.refundId))).data()
        : undefined;
      const prepared = prepareStayWhatsapp(booking?.propertyId === e.propertyId ? booking : undefined, stayEvent, refund);
      if ("reason" in prepared) {
        tx.update(ref, { status: "skipped", reason: prepared.reason, completedAt: FieldValue.serverTimestamp() });
        return null;
      }
      notice = prepared;
    }
    tx.update(ref, {
      leaseOwner: lease,
      leaseExpiresAt: Timestamp.fromMillis(Date.now() + 60000),
    });
    return { data: e, notice };
  });
  if (!event) return;
  const { data, notice } = event;
  try {
    const result = await sendMessage({
      purpose: "booking",
      recipient: notice?.recipient ?? data.recipientPhone,
      content: { kind: "text", text: notice ? renderStayWhatsapp(notice, data.bookingId, process.env.ADMIN_ALERT_BASE_URL) : data.message },
    });
    await adminDb.runTransaction(async (tx) => {
      const e = (await tx.get(ref)).data();
      if (e?.leaseOwner === lease)
        tx.update(ref, {
          status: "completed",
          leaseOwner: null,
          leaseExpiresAt: null,
          completedAt: FieldValue.serverTimestamp(),
          providerMessageId: result.providerMessageId,
          ...(e.purpose === "stay_request" ? { lastError: FieldValue.delete() } : {}),
          ...(["property_submission", "property_approval", "property_pause", "booking_confirmation", "stay_request"].includes(e.purpose) ? { deliveryStatus: "provider_accepted" } : {}),
        });
    });
  } catch (error) {
    await adminDb.runTransaction(async (tx) => {
      const e = (await tx.get(ref)).data();
      if (e?.leaseOwner !== lease) return;
      const attempts = Number(e.attempts ?? 0) + 1;
      tx.update(ref, {
        status: attempts >= 6 ? "dead" : "retry",
        attempts,
        leaseOwner: null,
        leaseExpiresAt: null,
        nextAttemptAt: Timestamp.fromMillis(
          Date.now() + retryDelay(attempts, 30000),
        ),
        lastError: data.purpose === "stay_request"
          ? (error instanceof Error && error.message === "STAY_WHATSAPP_ORIGIN_INVALID"
            ? error.message : "STAY_WHATSAPP_SEND_FAILED")
          : error instanceof Error ? error.message : "DELIVERY_FAILED",
      });
    });
    throw new Error("BOOKING_WHATSAPP_DELIVERY_FAILED");
  }
}

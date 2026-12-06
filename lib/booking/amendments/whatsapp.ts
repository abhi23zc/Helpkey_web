import "server-only";
import { randomUUID } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { sendMessage } from "@/lib/messaging/service";
import { retryDelay } from "@/lib/background/config";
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
    tx.update(ref, {
      leaseOwner: lease,
      leaseExpiresAt: Timestamp.fromMillis(Date.now() + 60000),
    });
    return e;
  });
  if (!event) return;
  try {
    const result = await sendMessage({
      purpose: "booking",
      recipient: event.recipientPhone,
      content: { kind: "text", text: event.message },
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
          ...(["property_submission", "property_approval", "property_pause"].includes(e.purpose) ? { deliveryStatus: "provider_accepted" } : {}),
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
        lastError: error instanceof Error ? error.message : "DELIVERY_FAILED",
      });
    });
    throw new Error("BOOKING_WHATSAPP_DELIVERY_FAILED");
  }
}

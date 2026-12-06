import "server-only";
import { Timestamp, FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import type { StayWhatsappEvent } from "./whatsapp";
export function enqueueStayNotification(
  tx: FirebaseFirestore.Transaction,
  bookingId: string,
  propertyId: string,
  guestId: string,
  revision: number,
  event: string,
  whatsapp?: StayWhatsappEvent,
) {
  const outbox = adminDb.collection("bookingNotificationOutbox");
  const eventId = `${bookingId}_stay_${revision}`;
  const delivery = {
    bookingId,
    propertyId,
    status: "pending",
    attempts: 0,
    nextAttemptAt: Timestamp.now(),
    createdAt: FieldValue.serverTimestamp(),
  };
  tx.create(
    outbox.doc(eventId),
    {
      ...delivery,
      guestId: guestId ?? null,
      bookingStatus: event,
    },
  );
  if (whatsapp) tx.create(outbox.doc(`${eventId}_customer_whatsapp`), {
    ...delivery,
    channel: "whatsapp",
    purpose: "stay_request",
    recipientRole: "customer",
    stayEvent: whatsapp,
  });
}

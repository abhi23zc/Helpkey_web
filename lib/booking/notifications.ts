import { confirmationMessage, confirmationRecipients } from "./confirmation-message";
import { processBookingWhatsapp } from "./amendments/whatsapp";
import { customerOwnsBooking } from "@/lib/booking/customer-access";
import { can } from "@/lib/partner/pms/domain";
import { propertyAccess } from "@/lib/partner/pms/access";
import "server-only";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { retryDelay } from "@/lib/background/config";
import { adminPhone, submissionMessage } from "@/lib/partner/submission-message";
import { approvalMessage, approvalRecipient, pauseMessage } from "@/lib/partner/approval-message";
export function enqueueBookingNotification(tx: FirebaseFirestore.Transaction, bookingId: string, propertyId: string, guestId: string, bookingStatus: string) {
  tx.create(adminDb.collection("bookingNotificationOutbox").doc(`${bookingId}_${bookingStatus}`), { bookingId, propertyId, guestId: typeof guestId === "string" ? guestId : "", bookingStatus, confirmationRequested: bookingStatus === "confirmed", status: "pending", attempts: 0, nextAttemptAt: Timestamp.now(), createdAt: FieldValue.serverTimestamp() });
}
export async function processBookingNotifications(recordId?: string) {
  const pending = recordId ? { docs: [await adminDb.collection("bookingNotificationOutbox").doc(recordId).get()], size: 1 } : await adminDb.collection("bookingNotificationOutbox").where("status", "in", ["pending", "retry"]).where("nextAttemptAt", "<=", Timestamp.now()).orderBy("nextAttemptAt").limit(25).get();
  const failures: string[] = [];
  const eligible = pending.docs.filter(doc => !doc.get("backgroundAttention.notifications"));
  for (const document of eligible) {
    try {
      if (document.get("channel") === "whatsapp") { await processBookingWhatsapp(document.id); continue; }
      if (["property_approval_whatsapp", "property_pause_whatsapp"].includes(document.get("channel"))) {
        await adminDb.runTransaction(async tx => {
          const event = (await tx.get(document.ref)).data();
          if (!event || !["pending", "retry"].includes(event.status) || event.nextAttemptAt?.toMillis() > Date.now()) return;
          const baseUrl = process.env.ADMIN_ALERT_BASE_URL;
          if (!baseUrl) throw new Error("ADMIN_ALERT_BASE_URL_REQUIRED");
          const ownerRef = typeof event.ownerId === "string" && event.ownerId ? adminDb.collection("users").doc(event.ownerId) : null;
          const [owner, contact] = await Promise.all([
            ownerRef ? tx.get(ownerRef) : Promise.resolve(null),
            tx.get(adminDb.collection("propertyVerificationContacts").doc(event.propertyId)),
          ]);
          const phone = approvalRecipient(owner?.get("phoneNumber"), contact.get("verificationPhone"));
          if (!phone) {
            tx.update(document.ref, { status: "skipped", reason: "INVALID_OR_MISSING_OWNER_PHONE", completedAt: FieldValue.serverTimestamp() });
            return;
          }
          const details = { propertyName: event.propertyName, city: event.city, state: event.state, ownerName: owner?.get("fullName") || "Partner" };
          const isPause = event.channel === "property_pause_whatsapp";
          const message = isPause ? pauseMessage({ ...details, pausedAt: event.pausedAt.toDate().toISOString(), reason: event.reason || "" }, baseUrl) : approvalMessage({ ...details, approvedAt: event.approvedAt.toDate().toISOString() }, baseUrl);
          tx.create(adminDb.collection("bookingNotificationOutbox").doc(`${document.id}_owner`), { channel: "whatsapp", purpose: isPause ? "property_pause" : "property_approval", propertyId: event.propertyId, recipientPhone: phone, message, status: "pending", attempts: 0, nextAttemptAt: Timestamp.now(), createdAt: FieldValue.serverTimestamp() });
          tx.update(document.ref, { status: "completed", completedAt: FieldValue.serverTimestamp() });
        });
        continue;
      }
      if (document.get("channel") === "property_submission_whatsapp") {
        await adminDb.runTransaction(async tx => {
          const event = (await tx.get(document.ref)).data();
          if (!event || !["pending", "retry"].includes(event.status) || event.nextAttemptAt?.toMillis() > Date.now()) return;
          const baseUrl = process.env.ADMIN_ALERT_BASE_URL;
          if (!baseUrl) throw new Error("ADMIN_ALERT_BASE_URL_REQUIRED");
          const message = submissionMessage({ ...event, submittedAt: event.submittedAt.toDate().toISOString() } as Parameters<typeof submissionMessage>[0], baseUrl);
          const admins = await tx.get(adminDb.collection("users").where("roles", "array-contains", "admin"));
          if (admins.size > 400) throw new Error("ADMIN_ALERT_FANOUT_LIMIT");
          let queued = 0, skipped = 0;
          for (const admin of admins.docs) {
            const account = admin.data();
            if (account.accountStatus !== "active" || account.isActive === false) continue;
            const phone = adminPhone(account.phoneNumber);
            const delivery = adminDb.collection("bookingNotificationOutbox").doc(`${document.id}_${admin.id}`);
            if (!phone) {
              tx.create(delivery, { channel: "property_submission_skipped", propertyId: event.propertyId, adminId: admin.id, status: "skipped", reason: "INVALID_OR_MISSING_PHONE", createdAt: FieldValue.serverTimestamp() });
              skipped++;
            } else {
              tx.create(delivery, { channel: "whatsapp", purpose: "property_submission", propertyId: event.propertyId, adminId: admin.id, recipientPhone: phone, message, status: "pending", attempts: 0, nextAttemptAt: Timestamp.now(), createdAt: FieldValue.serverTimestamp() });
              queued++;
            }
          }
          tx.update(document.ref, { status: "completed", queued, skipped, completedAt: FieldValue.serverTimestamp() });
        });
        continue;
      }
      await adminDb.runTransaction(async tx => {
        const event = (await tx.get(document.ref)).data();
        if (!event || event.backgroundAttention?.notifications || !["pending", "retry"].includes(event.status) || event.nextAttemptAt?.toMillis() > Date.now()) return;
        const members = await tx.get(adminDb.collection("propertyMemberships").where("propertyId", "==", event.propertyId).where("status", "==", "active").limit(201));
        if (members.size > 200) throw new Error("NOTIFICATION_FANOUT_LIMIT");
        const booking = (await tx.get(adminDb.collection("bookings").doc(event.bookingId))).data();
        const permitted = await Promise.all(members.docs.filter(doc => can(doc.get("role"), "reservation.read")).map(async doc => {
          try { const access = await propertyAccess(doc.get("userId"), event.propertyId, "reservation.read", tx); return access.block ? null : doc.get("userId") as string; }
          catch (error) { if (error && typeof error === "object" && "status" in error && error.status === 403) return null; throw error; }
        }));
        const guest = customerOwnsBooking(booking, booking?.guestId) ? booking?.guestId : null;
        const recipients = [...new Set<string>([guest, ...permitted].filter((uid): uid is string => !!uid))];
        const confirmation = event.confirmationRequested === true && event.bookingStatus === "confirmed" && booking && !["cancelled", "expired", "payment_failed", "no_show"].includes(booking.bookingStatus);
        const property = confirmation || (event.message && process.env.BOOKING_WHATSAPP === "true") ? (await tx.get(adminDb.collection("properties").doc(event.propertyId))).data() : null;
        const ownerId = property?.ownerId || property?.partnerId;
        const owner = confirmation && typeof ownerId === "string" && ownerId ? (await tx.get(adminDb.collection("users").doc(ownerId))).data() : null;
        const confirmationRefs = confirmation ? ["customer", "hotel"].map(role => adminDb.collection("bookingNotificationOutbox").doc(`${document.id}_confirmation_${role}`)) : [];
        const confirmationExisting = confirmationRefs.length ? await tx.getAll(...confirmationRefs) : [];
        const recipientsByRole = confirmation ? confirmationRecipients(booking, property ?? {}, owner ?? {}) : null;
        const messages = confirmation ? [confirmationMessage({ ...booking, id: event.bookingId }, "customer", process.env.ADMIN_ALERT_BASE_URL), confirmationMessage({ ...booking, id: event.bookingId }, "hotel", process.env.ADMIN_ALERT_BASE_URL)] : [];
        const phones = event.message && process.env.BOOKING_WHATSAPP === "true" ? [...new Set([event.customerPhone, event.hotelPhone ?? property?.customerEditing?.reservationsPhone].filter((v): v is string => typeof v === "string" && /^\+\d{6,15}$/.test(v)))] : [];
        const whatsappRefs = phones.map((_, i) => adminDb.collection("bookingNotificationOutbox").doc(`${document.id}_whatsapp_${i}`));
        const whatsappExisting = whatsappRefs.length ? await tx.getAll(...whatsappRefs) : [];
        const refs = recipients.map(uid => adminDb.collection("notifications").doc(`${document.id}_${uid}`));
        const existing = refs.length ? await tx.getAll(...refs) : [];
        for (const [index, uid] of recipients.entries()) if (!existing[index].exists) tx.create(refs[index], { userId: uid, eventType: `booking.${event.bookingStatus}`, title: `Booking ${String(event.bookingStatus).replaceAll("_", " ")}`, body: "Your reservation has been updated. Open the booking to see the details.", data: { bookingId: event.bookingId, propertyId: event.propertyId }, status: "created", readAt: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), createdBy: "system:bookings", updatedBy: "system:bookings", deletedAt: null });
        confirmationRefs.forEach((ref, i) => {
          if (confirmationExisting[i].exists) return;
          const role = i === 0 ? "customer" : "hotel";
          const phone = recipientsByRole?.[role];
          tx.create(ref, phone ? { bookingId: event.bookingId, propertyId: event.propertyId, channel: "whatsapp", purpose: "booking_confirmation", recipientRole: role, recipientPhone: phone, message: messages[i], status: "pending", attempts: 0, nextAttemptAt: Timestamp.now(), createdAt: FieldValue.serverTimestamp() } : { bookingId: event.bookingId, propertyId: event.propertyId, purpose: "booking_confirmation", recipientRole: role, status: "skipped", reason: "INVALID_OR_MISSING_PHONE", createdAt: FieldValue.serverTimestamp() });
        });
        whatsappRefs.forEach((ref, i) => { if (!whatsappExisting[i].exists) tx.create(ref, { bookingId: event.bookingId, propertyId: event.propertyId, channel: "whatsapp", recipientPhone: phones[i], message: event.message, status: "pending", attempts: 0, nextAttemptAt: Timestamp.now(), createdAt: FieldValue.serverTimestamp() }); });
        tx.update(document.ref, { status: "completed", completedAt: FieldValue.serverTimestamp() });
      });
    } catch (error) {
      failures.push(document.id);
      if (document.get("channel") === "whatsapp") continue;
      await adminDb.runTransaction(async tx => {
        const current = (await tx.get(document.ref)).data();
        if (!current || current.status === "completed") return;
        const attempts = Number(current.attempts ?? 0) + 1;
        tx.set(document.ref, { attempts, status: attempts >= 10 ? "dead" : "retry", nextAttemptAt: Timestamp.fromMillis(Date.now() + retryDelay(attempts)), lastError: error instanceof Error ? error.message : "UNKNOWN" }, { merge: true });
      });
    }
  }
  return { examined: eligible.length, failures, hasMore: !recordId && eligible.length === 25 && failures.length === 0 };
}

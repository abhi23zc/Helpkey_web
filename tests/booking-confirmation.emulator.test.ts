import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/messaging/service", () => ({ sendMessage: send }));

describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)("booking confirmation outbox", () => {
  let db: typeof import("@/lib/firebase/admin").adminDb;
  let processNotifications: typeof import("@/lib/booking/notifications").processBookingNotifications;
  const prefix = `confirmation_${randomUUID()}`;
  const bookingId = `${prefix}_booking`, propertyId = `${prefix}_property`, ownerId = `${prefix}_owner`;
  beforeAll(async () => {
    process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-helpkey-confirmations";
    process.env.ADMIN_ALERT_BASE_URL = "https://helpkey.example";
    db = (await import("@/lib/firebase/admin")).adminDb;
    processNotifications = (await import("@/lib/booking/notifications")).processBookingNotifications;
    await db.collection("properties").doc(propertyId).set({ ownerId, customerEditing: { reservationsPhone: "+919876543212" } });
    await db.collection("users").doc(ownerId).set({ phoneNumber: "+919876543213" });
    await db.collection("bookings").doc(bookingId).set({ id: bookingId, propertyId, guestId: "guest", source: "website", bookingStatus: "confirmed", confirmationCode: "HK-123", propertyName: "Hotel", roomType: { name: "Room" }, leadGuest: { name: "Guest", phone: "+919876543210" }, totalPaise: 10000, paidPaise: 0 });
  });
  afterAll(async () => {
    for (const name of ["bookingNotificationOutbox", "notifications"]) {
      const docs = await db.collection(name).where(name === "notifications" ? "data.propertyId" : "propertyId", "==", propertyId).get();
      for (const doc of docs.docs) await doc.ref.delete();
    }
    await Promise.all([db.collection("properties").doc(propertyId).delete(), db.collection("users").doc(ownerId).delete(), db.collection("bookings").doc(bookingId).delete()]);
    delete process.env.ADMIN_ALERT_BASE_URL;
  });
  it("requests confirmation automatically only for confirmed booking events", async () => {
    const { enqueueBookingNotification } = await import("@/lib/booking/notifications");
    const id = `${prefix}_automatic`;
    await db.runTransaction(async tx => {
      enqueueBookingNotification(tx, id, propertyId, "guest", "confirmed");
      enqueueBookingNotification(tx, id, propertyId, "guest", "pending_payment");
    });
    expect((await db.collection("bookingNotificationOutbox").doc(`${id}_confirmed`).get()).get("confirmationRequested")).toBe(true);
    expect((await db.collection("bookingNotificationOutbox").doc(`${id}_pending_payment`).get()).get("confirmationRequested")).toBe(false);
  });
  it("fans out independent deliveries once and contains provider failures", async () => {
    const id = `${prefix}_confirmed`, ref = db.collection("bookingNotificationOutbox").doc(id);
    await ref.set({ bookingId, propertyId, bookingStatus: "confirmed", confirmationRequested: true, status: "pending", attempts: 0, nextAttemptAt: Timestamp.now() });
    expect((await processNotifications(id)).failures).toEqual([]);
    const customer = db.collection("bookingNotificationOutbox").doc(`${id}_confirmation_customer`), hotel = db.collection("bookingNotificationOutbox").doc(`${id}_confirmation_hotel`);
    expect((await customer.get()).get("recipientPhone")).toBe("+919876543210");
    expect((await hotel.get()).get("recipientPhone")).toBe("+919876543213");
    await ref.update({ status: "pending", nextAttemptAt: Timestamp.now() });
    await processNotifications(id);
    send.mockRejectedValueOnce(new Error("PROVIDER_ERROR"));
    expect((await processNotifications(customer.id)).failures).toEqual([customer.id]);
    expect((await customer.get()).get("status")).toBe("retry");
    send.mockResolvedValueOnce({ status: "accepted", providerMessageId: "test-id" });
    await processNotifications(hotel.id);
    expect((await hotel.get()).get("deliveryStatus")).toBe("provider_accepted");
    expect((await db.collection("bookings").doc(bookingId).get()).get("bookingStatus")).toBe("confirmed");
  });
  it("does not backfill older events or send for cancelled bookings", async () => {
    const disabled = `${prefix}_disabled`;
    await db.collection("bookingNotificationOutbox").doc(disabled).set({ bookingId, propertyId, bookingStatus: "confirmed", status: "pending", nextAttemptAt: Timestamp.now() });
    await processNotifications(disabled);
    expect((await db.collection("bookingNotificationOutbox").doc(`${disabled}_confirmation_customer`).get()).exists).toBe(false);
    const cancelled = `${prefix}_cancelled`;
    await db.collection("bookings").doc(bookingId).update({ bookingStatus: "cancelled" });
    await db.collection("bookingNotificationOutbox").doc(cancelled).set({ bookingId, propertyId, bookingStatus: "confirmed", confirmationRequested: true, status: "pending", nextAttemptAt: Timestamp.now() });
    await processNotifications(cancelled);
    expect((await db.collection("bookingNotificationOutbox").doc(`${cancelled}_confirmation_hotel`).get()).exists).toBe(false);
    await db.collection("bookings").doc(bookingId).update({ bookingStatus: "confirmed" });
  });
  it("records missing recipients without creating send jobs", async () => {
    const id = `${prefix}_missing`;
    await db.collection("bookings").doc(bookingId).update({ leadGuest: { name: "Guest" } });
    await db.collection("users").doc(ownerId).update({ phoneNumber: "" });
    await db.collection("properties").doc(propertyId).update({ customerEditing: {} });
    await db.collection("bookingNotificationOutbox").doc(id).set({ bookingId, propertyId, bookingStatus: "confirmed", confirmationRequested: true, status: "pending", nextAttemptAt: Timestamp.now() });
    await processNotifications(id);
    for (const role of ["customer", "hotel"]) expect((await db.collection("bookingNotificationOutbox").doc(`${id}_confirmation_${role}`).get()).get("reason")).toBe("INVALID_OR_MISSING_PHONE");
  });
});

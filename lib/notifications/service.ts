import { customerOwnsBooking } from "@/lib/booking/customer-access";
import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { decodeCursor, encodeCursor } from "@/lib/api/pagination";

/**
 * In-app notifications (notifications/{id}) per HELPKEY_DATABASE_SPEC.
 * Delivery channels (email/sms/whatsapp) are a documented follow-up; this
 * module writes only in-app notification documents.
 *
 * All creation paths are best-effort side effects: callers invoke them AFTER
 * their core transaction commits and must not let a notification failure roll
 * back or block the primary action.
 */

interface NotificationInput {
  userId: string;
  eventType: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  actorId?: string;
}

const iso = (value: unknown) =>
  typeof (value as { toDate?: unknown })?.toDate === "function"
    ? (value as { toDate: () => Date }).toDate().toISOString()
    : null;

function notificationDoc(input: NotificationInput) {
  const now = FieldValue.serverTimestamp();
  const actor = input.actorId ?? "system";
  return {
    userId: input.userId,
    eventType: input.eventType,
    title: input.title,
    body: input.body,
    data: input.data ?? {},
    readAt: null,
    status: "created" as const,
    createdAt: now,
    updatedAt: now,
    createdBy: actor,
    updatedBy: actor,
    deletedAt: null,
  };
}

/** Creates a single in-app notification. */
export async function createNotification(input: NotificationInput): Promise<void> {
  await adminDb.collection("notifications").add(notificationDoc(input));
}

/** Fan-out cap: beyond this, prefer an admin-scoped feed over per-admin docs. */
const ADMIN_FANOUT_CAP = 50;

/** Creates one notification per active admin (batched). */
export async function notifyAdmins(input: Omit<NotificationInput, "userId">): Promise<void> {
  const admins = await adminDb
    .collection("users")
    .where("roles", "array-contains", "admin")
    .limit(ADMIN_FANOUT_CAP)
    .get();

  const active = admins.docs.filter(
    (doc) => doc.data().accountStatus !== "suspended" && doc.data().isActive !== false,
  );
  if (!active.length) return;

  const batch = adminDb.batch();
  for (const admin of active) {
    const ref = adminDb.collection("notifications").doc();
    batch.set(ref, notificationDoc({ ...input, userId: admin.id }));
  }
  await batch.commit();
}

/** Partner-facing notification for a submitted property (fans out to admins). */
export async function notifyPropertySubmitted(params: {
  propertyId: string;
  propertyName: string;
  actorId: string;
  stage?: "preliminary" | "final";
}): Promise<void> {
  await notifyAdmins({
    eventType: "property.submitted",
    title: params.stage === "preliminary" ? "Property setup started" : "Property ready for review",
    body: params.stage === "preliminary" ? `${params.propertyName} was submitted for preliminary review; dashboard setup is still required.` : `${params.propertyName} is ready for final review.`,
    data: { propertyId: params.propertyId },
    actorId: params.actorId,
  });
}

/** Partner-facing notification for an admin review decision. */
export async function notifyPropertyDecision(params: {
  ownerId: string;
  propertyId: string;
  propertyName: string;
  approvalStatus: string;
  reason?: string | null;
  actorId: string;
}): Promise<void> {
  const map: Record<string, { eventType: string; title: string; body: string }> = {
    approved: {
      eventType: "property.approved",
      title: "Listing approved",
      body: `${params.propertyName} is approved. Complete booking setup and activate bookings to receive guests.`,
    },
    changes_requested: {
      eventType: "property.changes_requested",
      title: "Changes requested",
      body: `${params.propertyName} needs changes: ${params.reason ?? "see review notes"}.`,
    },
    rejected: {
      eventType: "property.rejected",
      title: "Listing rejected",
      body: `${params.propertyName} was rejected: ${params.reason ?? "see review notes"}.`,
    },
  };
  const template = map[params.approvalStatus];
  if (!template) return;

  await createNotification({
    userId: params.ownerId,
    eventType: template.eventType,
    title: template.title,
    body: template.body,
    data: { propertyId: params.propertyId, approvalStatus: params.approvalStatus },
    actorId: params.actorId,
  });
}

export interface NotificationDto {
  id: string;
  eventType: string;
  title: string;
  body: string;
  data: Record<string, string>;
  readAt: string | null;
  createdAt: string | null;
}

/** Recheck property access at read time: retained notifications are not retained authorization. */
async function visibleNotification(userId: string, notification: { data?: Record<string, string>; eventType?: string }) {
  const propertyId = notification.data?.propertyId;
  if (!propertyId) return true;
  const user = (await adminDb.collection("users").doc(userId).get()).data();
  if (!user || user.isActive === false || ["suspended", "disabled", "deleted"].includes(user.accountStatus)) return false;
  if (user.roles?.includes("admin")) return true;
  if (notification.data?.bookingId) {
    const b = (await adminDb.collection("bookings").doc(notification.data.bookingId).get()).data();
    if (customerOwnsBooking(b, userId) && b?.propertyId === propertyId) return true;
  }
  const { propertyAccess } = await import("@/lib/partner/pms/access");
  try {
    if (notification.eventType?.startsWith("dues_report.")) {
      const access = await propertyAccess(userId, propertyId, "property.manage");
      const ownerId = access.property.ownerId || access.property.partnerId;
      return access.role === "owner" && ownerId === userId;
    }
    const access = await propertyAccess(userId, propertyId, notification.eventType?.startsWith("booking.") ? "reservation.read" : "listing.manage");
    return !access.block;
  }
  catch (error) { if (error && typeof error === "object" && "status" in error && error.status === 403) return false; throw error; }
}

/** Lists a user's notifications, newest-first, with an unread count. */
export async function listNotifications(
  userId: string,
  options?: { unreadOnly?: boolean; limit?: number; cursor?: string },
): Promise<{ notifications: NotificationDto[]; unreadCount: number; nextCursor: string | null; hasMore: boolean }> {
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 50);
  let query: FirebaseFirestore.Query = adminDb.collection("notifications").where("userId", "==", userId);
  if (options?.unreadOnly) query = query.where("readAt", "==", null);
  query = query.orderBy("createdAt", "desc").orderBy("__name__", "desc");
  if (options?.cursor) {
    const cursor = decodeCursor(options.cursor);
    const createdAt = cursor.values[0];
    if (typeof createdAt !== "number") throw new Error("INVALID_CURSOR");
    query = query.startAfter(new Date(createdAt), cursor.id);
  }
  const ownedSnap = await query.limit(limit + 1).get();

  const hasMore = ownedSnap.size > limit;
  const rows = ownedSnap.docs.slice(0, limit).map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        eventType: String(d.eventType ?? ""),
        title: String(d.title ?? ""),
        body: String(d.body ?? ""),
        data: (d.data ?? {}) as Record<string, string>,
        readAt: iso(d.readAt),
        readAtRaw: d.readAt ?? null,
        createdAtMs: (d.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0,
        createdAt: iso(d.createdAt),
      };
    });
  const visible = await Promise.all(rows.map(row => visibleNotification(userId, row)));
  const allowedRows = rows.filter((_row, i) => visible[i]);
  const notifications: NotificationDto[] = allowedRows.map(({ id, eventType, title, body, data, readAt, createdAt }) => ({
    id,
    eventType,
    title,
    body,
    data,
    readAt,
    createdAt,
  }));

  const unreadCount = allowedRows.filter(n => n.readAtRaw == null).length;
  const last = rows.at(-1);
  return { notifications, unreadCount, hasMore, nextCursor: hasMore && last ? encodeCursor({ values: [last.createdAtMs], id: last.id }) : null };
}

/** Marks the given notifications read; only affects docs owned by `userId`. */
export async function markNotificationsRead(userId: string, ids: string[]): Promise<number> {
  const unique = [...new Set(ids)].slice(0, 50);
  if (!unique.length) return 0;

  const refs = unique.map((id) => adminDb.collection("notifications").doc(id));
  const snaps = await adminDb.getAll(...refs);
  const now = FieldValue.serverTimestamp();
  const batch = adminDb.batch();
  let updated = 0;
  for (const snap of snaps) {
    const data = snap.data();
    if (!data || data.userId !== userId || data.readAt != null || !await visibleNotification(userId, data)) continue;
    batch.update(snap.ref, { readAt: now, status: "completed", updatedAt: now, updatedBy: userId });
    updated += 1;
  }
  if (updated) await batch.commit();
  return updated;
}

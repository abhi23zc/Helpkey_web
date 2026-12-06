import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { localParts } from "@/lib/booking/domain";
const safe = /^(127\.0\.0\.1|localhost):\d+$/.test(
  process.env.FIRESTORE_EMULATOR_HOST || "",
);
describe.skipIf(!safe)(
  "cashier shifts",
  { timeout: 30000 },
  () => {
    let db: typeof import("@/lib/firebase/admin").adminDb;
    let shifts: typeof import("@/lib/partner/closing/shifts");
    let ops: typeof import("@/lib/partner/reservations/operations");
    const hotel = `closing-${crypto.randomUUID()}`,
      owner = `${hotel}-owner`,
      cashier = `${hotel}-cashier`,
      other = `${hotel}-other`;
    let sequence = 0;
    const key = () => `key-${sequence++}`;
    const date = localParts(Date.now(), "Asia/Kolkata").date;
    beforeAll(async () => {
      process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-helpkey-pms";
      delete process.env.PARTNER_CASHIER_SHIFTS;
      process.env.PARTNER_RESERVATIONS_PAYMENTS = "true";
      process.env.BACKGROUND_MODE = "legacy";
      delete process.env.REDIS_URL;
      db = (await import("@/lib/firebase/admin")).adminDb;
      shifts = await import("@/lib/partner/closing/shifts");
      ops = await import("@/lib/partner/reservations/operations");
      for (const [uid, role] of [
        [owner, "owner"],
        [cashier, "cashier"],
        [other, "owner"],
      ]) {
        await db
          .collection("users")
          .doc(uid)
          .set({ roles: ["partner"], isActive: true, accountStatus: "active" });
        await db
          .collection("propertyMemberships")
          .doc(`${uid === other ? hotel + "other" : hotel}_${uid}`)
          .set({
            propertyId: uid === other ? hotel + "other" : hotel,
            role,
            status: "active",
          });
      }
      await db.collection("properties").doc(hotel).set({
        ownerId: owner,
        timezone: "Asia/Kolkata",
        status: "active",
        approvalStatus: "approved",
        isBookable: true,
      });
    });
    afterAll(async () => {
      for (const c of [
        "bookings",
        "propertyPayments",
        "paymentAttempts",
        "refunds",
        "cashierShifts",
        "cashierActiveShifts",
        "cashierShiftRequests",
        "propertyMemberships",
      ]) {
        const docs = await db
          .collection(c)
          .where("propertyId", "==", hotel)
          .get();
        for (const d of docs.docs) await db.recursiveDelete(d.ref);
      }
      await db
        .collection("propertyMemberships")
        .doc(`${hotel}other_${other}`)
        .delete();
      await shifts.stateRef(hotel).delete();
      await db.collection("properties").doc(hotel).delete();
      for (const uid of [owner, cashier, other])
        await db.collection("users").doc(uid).delete();
      await db.terminate();
    });
    async function booking() {
      const id = `${hotel}-${sequence++}`;
      await db
        .collection("bookings")
        .doc(id)
        .set({
          propertyId: hotel,
          bookingStatus: "confirmed",
          totalPaise: 10000,
          paidPaise: 0,
          checkIn: date,
          checkOut: "2099-01-01",
          startAt: `${date}T12:00:00+05:30`,
          endAt: "2099-01-01T12:00:00+05:30",
          timezone: "Asia/Kolkata",
        });
      return id;
    }
    const collect = (amountPaise = 3000, method = "cash") => ({
      action: "collect",
      amountPaise,
      method,
      reference: method === "cash" ? "" : "terminal-1",
      reason: "Collected at desk",
    });
    async function close(
      uid: string,
      id: string,
      countedPaise?: number,
      reason = "",
    ) {
      const detail = await shifts.readShifts(uid, hotel, id);
      return shifts.commandShift(
        uid,
        hotel,
        {
          action: "close",
          shiftId: id,
          revision: detail.shift!.revision,
          countedPaise: countedPaise ?? detail.review!.expectedPaise,
          reason,
        },
        key(),
      );
    }
    it("requires a cash shift but leaves noncash independent; enforces hotel scope and one active shift", async () => {
      const b = await booking();
      await expect(
        ops.performOperation(owner, b, collect(), key()),
      ).rejects.toMatchObject({ code: "OPEN_SHIFT_REQUIRED" });
      await ops.performOperation(owner, b, collect(1000, "upi"), key());
      await expect(
        shifts.commandShift(
          other,
          hotel,
          { action: "open", openingPaise: 1000 },
          key(),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const results = await Promise.allSettled([
        shifts.commandShift(
          owner,
          hotel,
          { action: "open", openingPaise: 500 },
          key(),
        ),
        shifts.commandShift(
          owner,
          hotel,
          { action: "open", openingPaise: 500 },
          key(),
        ),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const active = (await shifts.readShifts(owner, hotel)).activeId!;
      await close(owner, active);
    });
    it("keeps closed summaries immutable and historical reversals have zero cash effect; exact replay needs no new shift", async () => {
      const first = await shifts.commandShift(
        owner,
        hotel,
        { action: "open", openingPaise: 1000 },
        key(),
      );
      const b = await booking(),
        collectionKey = key(),
        receipt = await ops.performOperation(
          owner,
          b,
          collect(),
          collectionKey,
        );
      const stale = await shifts.readShifts(owner, hotel, first.id);
      const secondB = await booking();
      await ops.performOperation(owner, secondB, collect(1000), key());
      await expect(
        shifts.commandShift(
          owner,
          hotel,
          {
            action: "close",
            shiftId: first.id,
            revision: stale.shift!.revision,
            countedPaise: 4000,
            reason: "",
          },
          key(),
        ),
      ).rejects.toMatchObject({ code: "REVIEW_CHANGED" });
      await expect(close(owner, first.id, 4900)).rejects.toMatchObject({
        code: "REASON_REQUIRED",
      });
      await close(owner, first.id, 4900, "Counted shortage");
      const frozen = (await shifts.readShifts(owner, hotel, first.id)).review;
      expect(frozen!.differencePaise).toBe(-100);
      await expect(
        ops.performOperation(owner, b, collect(), collectionKey),
      ).resolves.toEqual(receipt);
      const second = await shifts.commandShift(
        owner,
        hotel,
        { action: "open", openingPaise: 500 },
        key(),
      );
      await ops.performOperation(
        owner,
        b,
        {
          action: "reverse",
          receiptId: receipt.id,
          reason: "Incorrect historical receipt",
        },
        key(),
      );
      const later = await shifts.readShifts(owner, hotel, second.id);
      expect(later.review!.expectedPaise).toBe(500);
      expect(later.review!.correctionsPaise).toBe(3000);
      expect((await shifts.readShifts(owner, hotel, first.id)).review).toEqual(
        frozen,
      );
      await close(owner, second.id);
    });
    it("same-open-shift reversals reduce cash once; physical refunds remain separate", async () => {
      const s = await shifts.commandShift(
          owner,
          hotel,
          { action: "open", openingPaise: 100 },
          key(),
        ),
        b = await booking();
      const r = await ops.performOperation(owner, b, collect(), key());
      const body = {
          action: "reverse",
          receiptId: r.id,
          reason: "Receipt entered incorrectly",
        },
        k = key();
      await ops.performOperation(owner, b, body, k);
      await ops.performOperation(owner, b, body, k);
      expect(
        (await shifts.readShifts(owner, hotel, s.id)).review!.expectedPaise,
      ).toBe(100);
      const r2 = await ops.performOperation(owner, b, collect(), key());
      await ops.performOperation(
        owner,
        b,
        {
          action: "refund",
          receiptId: r2.id,
          amountPaise: 500,
          reason: "Guest return",
          reference: "Cash handed back",
        },
        key(),
      );
      const review = (await shifts.readShifts(owner, hotel, s.id)).review!;
      expect(review.returnedPaise).toBe(500);
      expect(review.expectedPaise).toBe(2600);
      await close(owner, s.id);
    });
    it("allows only the opener to close and rejects projection corruption", async () => {
      const s = await shifts.commandShift(
        owner,
        hotel,
        { action: "open", openingPaise: 0 },
        key(),
      );
      await expect(
        shifts.commandShift(
          cashier,
          hotel,
          {
            action: "close",
            shiftId: s.id,
            revision: 0,
            countedPaise: 0,
            reason: "",
          },
          key(),
        ),
      ).rejects.toMatchObject({ code: "PMS_SETUP_REQUIRED" });
      await db
        .collection("propertyMemberships")
        .doc(`${hotel}_${other}`)
        .set({ propertyId: hotel, role: "owner", status: "active" });
      await expect(
        shifts.commandShift(
          other,
          hotel,
          {
            action: "close",
            shiftId: s.id,
            revision: 0,
            countedPaise: 0,
            reason: "",
          },
          key(),
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await db
        .collection("propertyMemberships")
        .doc(`${hotel}_${other}`)
        .delete();
      await db
        .collection("cashierShifts")
        .doc(s.id)
        .update({ collectedPaise: 1 });
      await expect(close(owner, s.id)).rejects.toMatchObject({
        code: "REVIEW_UNAVAILABLE",
      });
      await db
        .collection("cashierShifts")
        .doc(s.id)
        .update({ collectedPaise: 0 });
      await close(owner, s.id);
    });
    it("serializes payment/shift closure races", async () => {
      const s = await shifts.commandShift(
          owner,
          hotel,
          { action: "open", openingPaise: 0 },
          key(),
        ),
        b = await booking();
      const results = await Promise.allSettled([
        ops.performOperation(owner, b, collect(), key()),
        shifts.commandShift(
          owner,
          hotel,
          {
            action: "close",
            shiftId: s.id,
            revision: 0,
            countedPaise: 0,
            reason: "",
          },
          key(),
        ),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      if (
        (await shifts.readShifts(owner, hotel, s.id)).shift!.status === "open"
      )
        await close(owner, s.id);
    });
    it("keeps a cross-midnight shift together while dating its opening and closing separately", async () => {
      const yesterday = new Date(Date.parse(`${date}T00:00:00Z`) - 86400000)
        .toISOString()
        .slice(0, 10);
      const s = await shifts.commandShift(
        owner,
        hotel,
        { action: "open", openingPaise: 500 },
        key(),
      );
      const { Timestamp } = await import("firebase-admin/firestore");
      await db
        .collection("cashierShifts")
        .doc(s.id)
        .update({
          openedDate: yesterday,
          openedAt: Timestamp.fromDate(new Date(`${yesterday}T23:55:00+05:30`)),
        });
      const b = await booking();
      await ops.performOperation(owner, b, collect(1000), key());
      await close(owner, s.id, 1490, "Midnight count shortage");
      const after = await shifts.readShifts(owner, hotel, s.id);
      expect(after.shift).toMatchObject({
        openedDate: yesterday,
        closedDate: date,
      });
      expect(after.review!.differencePaise).toBe(-10);
      await expect(shifts.readShifts(other, hotel)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
  },
);

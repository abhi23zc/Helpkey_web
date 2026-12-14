import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { localParts } from "@/lib/booking/domain";
import { reservationHandler } from "@/lib/partner/reservations/handler";
import { authorize } from "@/lib/partner/reservations/access";

export const GET = reservationHandler(
  "/api/partner/bookings/today-arrivals",
  false,
  async (request, _context, uid) => {
    const propertyId = z.string().min(1).max(180).parse(new URL(request.url).searchParams.get("propertyId"));
    const access = await authorize(uid, propertyId);
    const date = localParts(Date.now(), access.property.timezone || "Asia/Kolkata").date;
    const result = await adminDb.collection("bookings")
      .where("propertyId", "==", propertyId)
      .where("bookingStatus", "==", "confirmed")
      .where("checkIn", "==", date)
      .count().get();
    return Response.json({ date, count: result.data().count });
  },
);

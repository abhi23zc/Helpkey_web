import { z } from "zod";

export const guestIdName = z.string().trim().min(2).max(120);
export const guestIdReference = z.uuid();
export const guestIdSelections = z.object({
  authorized: z.literal(true),
  adults: z.array(z.object({
    pairId: guestIdReference,
    source: z.enum(["upload", "saved"]),
    save: z.boolean().optional(),
  }).strict().nullable()).max(12),
}).strict();

export type GuestIdSelection = z.infer<typeof guestIdSelections>["adults"][number];
export const guestIdSideLimit = 5 * 1024 * 1024;

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiException, toApiException } from "@/lib/api/errors";

describe("API errors", () => {
  it("preserves known domain errors", () => { const error = new ApiException("FORBIDDEN", 403); expect(toApiException(error)).toBe(error); });
  it("maps validation failures without leaking input", () => { const result = z.object({ value: z.string() }).safeParse({ value: 2 }); expect(result.success).toBe(false); if (!result.success) { const mapped = toApiException(result.error); expect(mapped.code).toBe("VALIDATION_ERROR"); expect(mapped.message).not.toBe("The request is invalid."); expect(mapped.message.length).toBeGreaterThan(0); } });
  it("keeps form-level and field-level validation messages visible", () => {
    const result = z.object({ email: z.email() }).superRefine((_, ctx) => {
      ctx.addIssue({ code: "custom", message: "Accountant confirmation is required." });
    }).safeParse({ email: "bad" });
    expect(result.success).toBe(false);
    if (result.success) return;
    const mapped = toApiException(result.error);
    expect(mapped.message).toContain("Accountant confirmation is required.");
    expect(mapped.fieldErrors).toHaveProperty("email");
  });
  it("maps infrastructure failures to 500", () => { expect(toApiException(new Error("database credentials"))).toMatchObject({ code: "INTERNAL_ERROR", status: 500 }); });
});

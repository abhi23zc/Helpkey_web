import { ZodError } from "zod";

export class ApiException extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message = code,
    public readonly fieldErrors?: Record<string, string[]>,
    public readonly eligibility?: import("@/lib/partner/reservations/eligibility").ActionEligibility,
  ) {
    super(message);
    this.name = "ApiException";
  }
}

export function toApiException(error: unknown): ApiException {
  if (error instanceof ApiException) return error;
  if (error instanceof ZodError) {
    const flat = error.flatten();
    const fieldErrors = Object.fromEntries(
      Object.entries(flat.fieldErrors).filter(
        ([, messages]) => Array.isArray(messages) && messages.length > 0,
      ),
    ) as Record<string, string[]>;
    const messages = [...new Set([
      ...flat.formErrors,
      ...Object.values(fieldErrors).flat(),
    ].filter((message) => message.length > 0))];
    return new ApiException(
      "VALIDATION_ERROR",
      422,
      messages.length ? messages.join(" ") : "The request is invalid.",
      fieldErrors,
    );
  }
  if (error instanceof SyntaxError) return new ApiException("INVALID_JSON", 400, "The request body is not valid JSON.");
  return new ApiException("INTERNAL_ERROR", 500, "The service could not complete the request.");
}

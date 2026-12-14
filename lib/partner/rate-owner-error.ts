import { ZodError } from "zod";

export function rateOwnerError(error: unknown) {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    if (issue?.code === "unrecognized_keys" && issue.keys.some(key => key === "gstClassification" || key === "taxBasisPoints")) return "Room GST rates and categories are managed by Admin.";
    const field = String(issue?.path[0] ?? "");
    const messages: Record<string, string> = {
      name: "Enter a price option name with 2–140 characters.",
      basePricePaise: "Enter a room price greater than ₹0, with up to two decimal places.",
      durationPrices: "Add unique durations from 1–24 hours, each with a total price greater than ₹0.",
      cancellationPolicyId: "Choose a cancellation policy.",
      gstPriceTreatment: "Choose Tax included or Tax extra.",
      customerFeePaise: "Enter an additional charge of ₹0 or more.",
      depositBasisPoints: "Enter a payment percentage from 0 to 100.",
    };
    return messages[field] ?? "Check the price option details and stay rules, then try again.";
  }
  const messages: Record<string, string> = {
    PRICING_REQUIRES_APPROVAL: "You can add room prices after Helpkey approves your hotel.",
    DUPLICATE_STAY_TYPE: "A price for this stay type already exists. Edit or resume the existing price.",
    HOURLY_NOT_ENABLED: "Enable hourly stays for this hotel and room to save this price.",
    TAX_CLASSIFICATION_REQUIRES_REVIEW: "Ask Admin to review the GST setup for this room price.",
    ROOM_GST_CATEGORY_REQUIRES_REVIEW: "Ask Admin to approve one room GST category for this stay type.",
    TAX_BAND_REQUIRES_REVIEW: "This price is outside the approved GST bands. Change the price or ask Admin to review the GST setup.",
    HOTEL_PAYMENT_OPTION_NOT_AVAILABLE: "This payment option is forbidden by hotel Guest payments settings. Choose a permitted option or ask an administrator to update the hotel settings.",
    HOTEL_ADVANCE_MANAGED: "The guest advance is set in hotel Guest payments settings and cannot be changed for this room.",
    STAY_TYPE_FIXED: "The type of stay cannot be changed. Create another price option for a different stay type.",
    INVALID_POLICY: "Choose a cancellation policy belonging to this property.",
    INVALID_ROOM_TYPE: "Choose a room belonging to this property.",
    INVALID_ARRIVAL_WINDOW: "The latest check-in time must be after the earliest check-in time.",
    MAXIMUM_NIGHTS_TOO_LOW: "Maximum nights must be at least the minimum nights.",
    MAXIMUM_DURATION_TOO_LOW: "Maximum stay duration must be at least the minimum duration.",
    RATE_PLAN_NOT_FOUND: "This price option is no longer available. Refresh and try again.",
    RATE_PLAN_ARCHIVED: "This price option has been archived. Create another price option.",
    FORBIDDEN: "You do not have permission to change prices for this property.",
  };
  return messages[error instanceof Error ? error.message : ""] ?? "Could not save the price option. Your changes are still here; please try again.";
}

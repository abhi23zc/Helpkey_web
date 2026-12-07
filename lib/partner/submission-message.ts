export type SubmissionMessage = {
  propertyId: string; propertyName: string; propertyType: string;
  city: string; state: string; ownerName: string; phone: string; email: string;
  submittedAt: string; attempt: number;
  reviewStage?: "preliminary" | "final";
};

export function submissionMessage(data: SubmissionMessage, baseUrl: string): string {
  const base = new URL(baseUrl);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname))) throw new Error("ADMIN_ALERT_INVALID_BASE_URL");
  const link = new URL(`/admin/properties/${encodeURIComponent(data.propertyId)}`, base.origin).toString();
  const location = [data.city, data.state].filter(Boolean).join(", ") || "Not provided";
  const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(data.submittedAt));
  const heading = data.reviewStage === "preliminary" ? "Preliminary submission — dashboard setup pending" : data.reviewStage === "final" ? "Hotel ready for final review" : data.attempt > 1 ? "Hotel resubmitted for review" : "New hotel submitted for review";
  return `🏨 *${heading}*\n\n*Hotel:* ${data.propertyName}\n*Property type:* ${data.propertyType}\n*Location:* ${location}\n*Owner:* ${data.ownerName}\n*Verification phone:* ${data.phone}\n*Verification email:* ${data.email}\n*Submitted:* ${when} IST\n\nPlease review the listing in the Helpkey admin dashboard:\n${link}`;
}

export function adminPhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const phone = value.trim().replace(/[\s()-]/g, "");
  return /^\+\d{6,15}$/.test(phone) ? phone : null;
}

# Helpkey messaging service

Server-side features call `sendMessage` from `lib/messaging/service` with a purpose (`otp` or `booking`), recipient, and text or template content. The response indicates provider acceptance, not delivery. No public messaging endpoint is exposed.

`MESSAGING_OTP_PROVIDER` and `MESSAGING_BOOKING_PROVIDER` select the adapter independently. Both default to `dineezy`, the only implemented adapter. Unsupported names fail closed; there is no automatic fallback. Set the variables in both the web and booking worker environments when overriding defaults.

The existing OTP settings remain `WHATSAPP_OTP_API_KEY` (or legacy `DINEEZY_WHATSAPP_API_KEY`) and optional `WHATSAPP_OTP_API_URL`. Booking uses `WHATSAPP_BOOKING_API_KEY`, `WHATSAPP_BOOKING_API_URL` and the existing `BOOKING_WHATSAPP` flag. The two purposes keep separate credentials. The existing endpoint receives credentials and message content in the URL; protect infrastructure and provider logs accordingly.

OTP remains synchronous and the existing provider contract considers an HTTP success accepted without inspecting the response body. Booking preserves its existing response checks, outbox, leases and retry policy. Neither path proves delivery. A timeout can result in a duplicate booking message when retried. Before enabling booking WhatsApp, verify the actual provider contract and delivery with a designated test recipient.

To add a provider, implement `MessagingProvider`, translate supported message content and provider responses into the shared types, register it in `service.ts`, and add contract tests. The template type is a future-facing representation; the current adapter rejects templates. A Meta adapter, approved templates, and delivery webhooks are not implemented. Do not send OTP values, credentials, recipient numbers, or message bodies to logs.

## Hotel submission alerts

New submissions and resubmissions automatically enqueue admin alerts; approving a listing also enqueues an owner alert. There is no separate enable switch. Set `ADMIN_ALERT_BASE_URL` to the public HTTPS origin of the site in the web application environment. The web application also needs `WHATSAPP_BOOKING_API_URL`, `WHATSAPP_BOOKING_API_KEY`, and any `MESSAGING_BOOKING_PROVIDER` override: the booking worker invokes the web application to process the messages. The separate `BOOKING_WHATSAPP` switch only controls booking-change alerts and does not affect these alerts. Approval messages use the owner's valid account phone, falling back to the property's verification phone; missing valid numbers are recorded as skipped. Provider acceptance does not confirm WhatsApp delivery.

Each active admin with an E.164 phone receives a separate job; missing or invalid numbers are recorded as skipped. Provider acceptance is recorded separately from delivery, which is not verified. Test the provider contract and receipt with designated test recipients. No historical submissions are backfilled.

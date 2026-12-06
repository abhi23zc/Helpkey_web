import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/providers/http", () => ({ providerFetch: vi.fn() }));
import { providerFetch } from "@/lib/providers/http";
import { sendMessage } from "@/lib/messaging/service";

const fetchMock = vi.mocked(providerFetch);
const otp = { purpose: "otp", recipient: "+919876543210", content: { kind: "text", text: "code" } } as const;
const booking = { purpose: "booking", recipient: "+919876543210", content: { kind: "text", text: "updated" } } as const;

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe("messaging service", () => {
  it("defaults to the existing OTP endpoint and preserves its HTTP-only success contract", async () => {
    vi.stubEnv("WHATSAPP_OTP_API_KEY", "otp-key");
    vi.stubEnv("WHATSAPP_OTP_API_URL", "https://otp.example/send");
    fetchMock.mockResolvedValue(new Response('{"success":false}', { status: 200 }));
    expect(await sendMessage(otp)).toEqual({ status: "accepted", providerMessageId: null });
    const [provider, url, options] = fetchMock.mock.calls[0];
    expect(provider).toBe("whatsapp");
    expect((url as URL).searchParams.get("apikey")).toBe("otp-key");
    expect((url as URL).searchParams.get("to")).toBe(otp.recipient);
    expect((url as URL).searchParams.get("message")).toBe("code");
    expect(options).toMatchObject({ method: "GET", idempotent: false });
  });

  it("uses independent booking credentials and normalizes acceptance", async () => {
    vi.stubEnv("WHATSAPP_BOOKING_API_KEY", "booking-key");
    vi.stubEnv("WHATSAPP_BOOKING_API_URL", "https://booking.example/send");
    fetchMock.mockResolvedValue(Response.json({ success: true, id: "message-1" }));
    expect(await sendMessage(booking)).toEqual({ status: "accepted", providerMessageId: "message-1" });
    expect((fetchMock.mock.calls[0][1] as URL).searchParams.get("apikey")).toBe("booking-key");
  });

  it("rejects unsupported selection independently by purpose without calling a provider", async () => {
    vi.stubEnv("MESSAGING_BOOKING_PROVIDER", "meta");
    await expect(sendMessage(booking)).rejects.toThrow("MESSAGING_PROVIDER_UNSUPPORTED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects booking failures, insecure URLs, and unsupported templates", async () => {
    vi.stubEnv("WHATSAPP_BOOKING_API_KEY", "key");
    vi.stubEnv("WHATSAPP_BOOKING_API_URL", "https://booking.example/send");
    fetchMock.mockResolvedValue(Response.json({ success: false }));
    await expect(sendMessage(booking)).rejects.toThrow("BOOKING_WHATSAPP_REJECTED");
    vi.stubEnv("WHATSAPP_BOOKING_API_URL", "http://booking.example/send");
    await expect(sendMessage(booking)).rejects.toThrow("INVALID_PROVIDER_URL");
    await expect(sendMessage({ ...otp, content: { kind: "template", name: "notice", language: "en", parameters: [] } })).rejects.toThrow("MESSAGE_TEMPLATE_UNSUPPORTED");
  });
});

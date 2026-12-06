import "server-only";

import { dineezyProvider } from "./dineezy";
import type { MessageAcceptance, MessageRequest, MessagingProvider } from "./types";

export type { MessageAcceptance, MessageContent, MessagePurpose, MessageRequest, MessagingProvider } from "./types";

export async function sendMessage(request: MessageRequest): Promise<MessageAcceptance> {
  const providerName = (request.purpose === "otp" ? process.env.MESSAGING_OTP_PROVIDER : process.env.MESSAGING_BOOKING_PROVIDER) ?? "dineezy";
  const providers: Record<string, MessagingProvider> = { dineezy: dineezyProvider };
  if (!Object.hasOwn(providers, providerName)) throw new Error("MESSAGING_PROVIDER_UNSUPPORTED");
  return providers[providerName].send(request);
}

export type MessagePurpose = "otp" | "booking";

export type MessageContent =
  | { kind: "text"; text: string }
  | { kind: "template"; name: string; language: string; parameters: string[] };

export type MessageRequest = {
  purpose: MessagePurpose;
  recipient: string;
  content: MessageContent;
};

/** Provider acceptance is not proof of delivery. */
export type MessageAcceptance = { status: "accepted"; providerMessageId: string | null };

export interface MessagingProvider {
  send(request: MessageRequest): Promise<MessageAcceptance>;
}

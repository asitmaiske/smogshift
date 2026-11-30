import type { ChatContext } from "./chat";

export function localChatReply(
  message: string,
  context: ChatContext,
): { mode: "demo"; reply: string };

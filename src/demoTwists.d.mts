import type { ChatContext, ChatProposal } from "./chat";

export type PresetTwist =
  | "The milk shop is closed"
  | "The scooter is unavailable"
  | "I have no extra time after pickup";

export function isPresetTwist(twist: string): twist is PresetTwist;
export function scriptedTwist(
  twist: PresetTwist,
  context: ChatContext,
): { mode: "demo"; reply: string; proposal: ChatProposal };

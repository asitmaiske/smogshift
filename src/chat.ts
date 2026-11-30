import type { Activity, Swap } from "./planner.js";

export type MilkConfirmations = {
  shopOpen: boolean;
  onRoute: boolean;
  scooterAvailable: boolean;
};

export type ChatContext = {
  city: string;
  aqi: {
    status: "available" | "unavailable";
    value?: number;
    scale?: string;
    station?: string;
    readingTime?: string;
    source?: string;
  };
  timeline: Activity[];
  lockedCommitments: Array<{ id: string; title: string; start: string }>;
  acceptedSwaps: string[];
  receipt: {
    outdoorPeakMinutes: number;
    minutesReduced: number;
    scooterTripsAvoided: number;
  };
  confirmations: MilkConfirmations;
};

export type ActivityUpdate = {
  id: string;
  start?: string;
  durationMin?: number;
  note?: string;
};

export type ChatProposal = {
  updates: ActivityUpdate[];
  removeActivityIds: string[];
  swapUpdates: Array<{ id: Swap["id"]; accepted: boolean }>;
  highlightedIds: string[];
  atRiskIds: string[];
  followUp: string | null;
  confirmations?: Partial<MilkConfirmations>;
};

export type ChatReply = {
  mode: "demo" | "gemini";
  reply: string;
  proposal?: ChatProposal;
};

export type ReceiptValues = {
  outdoorPeakMinutes: number;
  minutesReduced: number;
  scooterTripsAvoided: number;
};

export type ProjectedScenario = {
  beforeTimeline: Activity[];
  afterTimeline: Activity[];
  beforeReceipt: ReceiptValues;
  afterReceipt: ReceiptValues;
};

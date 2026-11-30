export type ActivityKind = "walk" | "school" | "groceries" | "milk" | "indoor";

export type Activity = {
  id: string;
  title: string;
  start: string;
  durationMin: number;
  outdoor: boolean;
  fixed: boolean;
  kind: ActivityKind;
  note?: string;
};

export type Swap = {
  id: "walk" | "groceries" | "milk";
  title: string;
  reason: string;
  accepted: boolean;
};

export type Plan = {
  activities: Activity[];
  fixedCommitments: string[];
  swaps: Swap[];
  source: "demo" | "gemini";
};

export const demoAqiHourly = [
  { hour: 6, aqi: 198 },
  { hour: 7, aqi: 260 },
  { hour: 8, aqi: 260 },
  { hour: 9, aqi: 238 },
  { hour: 10, aqi: 211 },
  { hour: 11, aqi: 195 },
  { hour: 12, aqi: 182 },
];

export const demoActivities: Activity[] = [
  {
    id: "grandma-walk",
    title: "Grandma’s walk",
    start: "07:00",
    durationMin: 30,
    outdoor: true,
    fixed: false,
    kind: "walk",
  },
  {
    id: "school-dropoff",
    title: "School drop-off",
    start: "08:00",
    durationMin: 30,
    outdoor: true,
    fixed: true,
    kind: "school",
    note: "Fixed · one scooter",
  },
  {
    id: "milk-stop",
    title: "Milk stop",
    start: "11:30",
    durationMin: 15,
    outdoor: true,
    fixed: false,
    kind: "milk",
    note: "Separate scooter errand",
  },
  {
    id: "groceries",
    title: "Pick up groceries",
    start: "11:00",
    durationMin: 30,
    outdoor: true,
    fixed: false,
    kind: "groceries",
    note: "Separate scooter outing",
  },
  {
    id: "school-pickup",
    title: "2 PM pickup",
    start: "14:00",
    durationMin: 30,
    outdoor: true,
    fixed: true,
    kind: "school",
    note: "Fixed · family commitment",
  },
];

export const demoSwaps: Swap[] = [
  {
    id: "walk",
    title: "Shorten Grandma’s outdoor walk",
    reason:
      "The demo’s highest-AQI window overlaps her 7 AM walk. Keep 10 minutes outdoors and replace the remaining 20 with gentle indoor movement.",
    accepted: true,
  },
  {
    id: "groceries",
    title: "Combine groceries with the school run",
    reason:
      "If the shop is on your route and pickup is available, collect groceries after drop-off instead of making a separate scooter outing.",
    accepted: false,
  },
  {
    id: "milk",
    title: "Add the milk stop to the pickup route",
    reason:
      "Delhi demo: the milk shop is open and on the route. Stop after the locked 2 PM pickup to avoid one separate scooter trip.",
    accepted: false,
  },
];

export const demoPlan: Plan = {
  activities: demoActivities,
  fixedCommitments: ["School drop-off at 8 AM", "2 PM pickup"],
  swaps: demoSwaps,
  source: "demo",
};

export function makeDemoPlan(message: string): Plan {
  const text = message.toLowerCase();
  const activities = demoActivities.map((activity) => ({ ...activity }));
  const schoolMatch = text.match(/school.{0,30}?(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
  const walkMatch = text.match(/(?:walk|walks|walking).{0,30}?(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);

  if (schoolMatch) {
    const hour = normalizeHour(Number(schoolMatch[1]), schoolMatch[3]);
    activities.find((activity) => activity.id === "school-dropoff")!.start =
      `${String(hour).padStart(2, "0")}:${schoolMatch[2] ?? "00"}`;
  }
  const pickupMatch = text.match(
    /(?:pickup.{0,30}?(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)|(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s+(?:school\s+)?pickup)/,
  );
  if (pickupMatch) {
    const rawHour = pickupMatch[1] ?? pickupMatch[4];
    const minutes = pickupMatch[2] ?? pickupMatch[5] ?? "00";
    const meridiem = pickupMatch[3] ?? pickupMatch[6];
    const hour = normalizeHour(Number(rawHour), meridiem);
    activities.find((activity) => activity.id === "school-pickup")!.start =
      `${String(hour).padStart(2, "0")}:${minutes}`;
  }
  if (walkMatch) {
    const hour = normalizeHour(Number(walkMatch[1]), walkMatch[3]);
    activities.find((activity) => activity.id === "grandma-walk")!.start =
      `${String(hour).padStart(2, "0")}:${walkMatch[2] ?? "00"}`;
  }

  return {
    ...demoPlan,
    activities,
    fixedCommitments: activities
      .filter((activity) => activity.fixed)
      .map((activity) => `${activity.title} at ${formatTime(activity.start)}`),
    swaps: demoSwaps.map((swap) => ({ ...swap, accepted: swap.id === "walk" })),
    source: "demo",
  };
}

function normalizeHour(hour: number, meridiem?: string): number {
  if (meridiem?.toLowerCase() === "pm" && hour < 12) return hour + 12;
  if (meridiem?.toLowerCase() === "am" && hour === 12) return 0;
  return hour;
}

export function formatTime(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const hour = hours % 12 || 12;
  return `${hour}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function applySwaps(plan: Plan, swaps: Swap[]): Activity[] {
  const accepted = new Set(swaps.filter((swap) => swap.accepted).map((swap) => swap.id));
  const activities: Activity[] = [];

  for (const activity of plan.activities) {
    if (activity.id === "grandma-walk" && accepted.has("walk")) {
      activities.push({ ...activity, durationMin: 10 });
      activities.push({
        id: "indoor-movement",
        title: "Gentle movement at home",
        start: addMinutes(activity.start, 10),
        durationMin: 20,
        outdoor: false,
        fixed: false,
        kind: "indoor",
      });
    } else if (activity.id === "groceries" && accepted.has("groceries")) {
      activities.push({
        ...activity,
        start: addMinutes(
          plan.activities.find((item) => item.id === "school-dropoff")?.start ?? "08:00",
          75,
        ),
        note: "Combined with school run · route assumption",
      });
    } else if (activity.id === "milk-stop" && accepted.has("milk")) {
      const pickup = plan.activities.find((item) => item.id === "school-pickup");
      activities.push({
        ...activity,
        start: addMinutes(pickup?.start ?? "14:00", pickup?.durationMin ?? 30),
        note: "On the confirmed route after pickup",
      });
    } else {
      activities.push({ ...activity });
    }
  }

  return activities.sort((a, b) => a.start.localeCompare(b.start));
}

function addMinutes(time: string, minutes: number): string {
  const [hours, mins] = time.split(":").map(Number);
  const total = hours * 60 + mins + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function outdoorMinutesDuringPeak(activities: Activity[]): number {
  const peakWindows = highestAqiWindows();

  return activities.reduce((total, activity) => {
    if (!activity.outdoor) return total;
    const [hours, minutes] = activity.start.split(":").map(Number);
    const start = hours * 60 + minutes;
    const end = start + activity.durationMin;
    const overlap = peakWindows.reduce(
      (minutesInPeak, window) =>
        minutesInPeak + Math.max(0, Math.min(end, window.end) - Math.max(start, window.start)),
      0,
    );
    return total + overlap;
  }, 0);
}

export function highestAqiWindows(): Array<{ start: number; end: number }> {
  const maxAqi = Math.max(...demoAqiHourly.map((entry) => entry.aqi));
  const peakHours = demoAqiHourly
    .filter((entry) => entry.aqi === maxAqi)
    .map((entry) => entry.hour)
    .sort((a, b) => a - b);
  const windows: Array<{ start: number; end: number }> = [];
  for (const hour of peakHours) {
    const previous = windows.at(-1);
    if (previous && previous.end === hour * 60) {
      previous.end += 60;
    } else {
      windows.push({ start: hour * 60, end: (hour + 1) * 60 });
    }
  }
  return windows;
}

export function separateTripsAvoided(swaps: Swap[]): number {
  return swaps.filter(
    (swap) => (swap.id === "groceries" || swap.id === "milk") && swap.accepted,
  ).length;
}

export function scooterTripAvoidanceText(count: number): string {
  return count === 1
    ? "1 separate scooter trip avoided if you follow this plan."
    : `${count} separate scooter trips avoided with the current plan.`;
}

export function communityEstimate(households: number): {
  sharedVehicles: number;
  tripsAvoided: number;
} {
  const sharedVehicles = Math.ceil(households / 2);
  return { sharedVehicles, tripsAvoided: households - sharedVehicles };
}

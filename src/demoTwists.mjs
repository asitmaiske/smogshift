const presetTwists = new Set([
  "The milk shop is closed",
  "The scooter is unavailable",
  "I have no extra time after pickup",
]);

export function isPresetTwist(twist) {
  return presetTwists.has(twist);
}

export function scriptedTwist(twist, context) {
  const hasActivity = (id) => context.timeline.some((activity) => activity.id === id);
  if (twist === "The milk shop is closed") {
    return {
      mode: "demo",
      reply:
        "Demo Mode: The milk shop is closed. I’ll remove just the milk stop; your locked 2 PM pickup stays in place. Do you need milk tonight, or can it wait until tomorrow’s grocery trip?",
      proposal: {
        updates: [],
        removeActivityIds: hasActivity("milk-stop") ? ["milk-stop"] : [],
        swapUpdates: [{ id: "milk", accepted: false }],
        highlightedIds: ["milk-stop", "school-pickup"].filter(hasActivity),
        atRiskIds: [],
        followUp: null,
        confirmations: { shopOpen: false },
      },
    };
  }
  if (twist === "The scooter is unavailable") {
    return {
      mode: "demo",
      reply: "Demo Mode: The scooter is unavailable. I’ll pause scooter errands and flag the school rides for you to sort out. Locked times stay untouched.",
      proposal: {
        updates: [],
        removeActivityIds: ["groceries", "milk-stop"].filter(hasActivity),
        swapUpdates: [
          { id: "groceries", accepted: false },
          { id: "milk", accepted: false },
        ],
        highlightedIds: [
          "school-dropoff",
          "school-pickup",
          "groceries",
          "milk-stop",
        ].filter(hasActivity),
        atRiskIds: ["school-dropoff", "school-pickup"].filter(hasActivity),
        followUp: "Can someone else cover the 8 AM drop-off and 2 PM pickup, or do they need another ride?",
        confirmations: { scooterAvailable: false },
      },
    };
  }
  if (twist === "I have no extra time after pickup") {
    const milk = context.timeline.find((activity) => activity.id === "milk-stop");
    const canMoveMilk =
      milk &&
      context.confirmations.shopOpen &&
      context.confirmations.onRoute &&
      context.confirmations.scooterAvailable;
    return {
      mode: "demo",
      reply: canMoveMilk
        ? "Demo Mode: There’s no time after pickup, so I’ve moved the milk stop before the locked 2 PM pickup."
        : "Demo Mode: There’s no extra time after pickup. I won’t assume the shop is open or on your route.",
      proposal: {
        updates: canMoveMilk
          ? [{ id: "milk-stop", start: "13:15", durationMin: 15, note: "Moved before the locked 2 PM pickup" }]
          : [],
        removeActivityIds: [],
        swapUpdates: [],
        highlightedIds: ["milk-stop", "school-pickup"].filter(hasActivity),
        atRiskIds: [],
        followUp: canMoveMilk
          ? null
          : "Is the milk shop open and on your route before the 2 PM pickup?",
      },
    };
  }
  throw new Error(`Unknown scripted twist: ${twist}`);
}

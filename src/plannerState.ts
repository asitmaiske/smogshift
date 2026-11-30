import {
  applySwaps,
  demoPlan,
  outdoorMinutesDuringPeak,
  separateTripsAvoided,
  type Activity,
  type Plan,
  type Swap,
} from "./planner.js";
import type { ChatProposal, MilkConfirmations, ProjectedScenario } from "./chat.js";

export type SuggestedEdits = Record<
  string,
  Partial<Pick<Activity, "start" | "durationMin" | "note">> & { removed?: boolean }
>;

export type PlannerState = {
  swaps: Swap[];
  edits: SuggestedEdits;
  confirmations: MilkConfirmations;
};

export function initialPlannerState(plan: Plan = demoPlan): PlannerState {
  return {
    swaps: plan.swaps,
    edits: {},
    confirmations: {
      shopOpen: false,
      onRoute: false,
      scooterAvailable: true,
    },
  };
}

export function togglePlannerSwap(
  state: PlannerState,
  id: Swap["id"],
): PlannerState {
  if (id === "milk") {
    const { shopOpen, onRoute, scooterAvailable } = state.confirmations;
    if (!shopOpen || !onRoute || !scooterAvailable) return state;
  }
  return {
    ...state,
    swaps: state.swaps.map((swap) =>
      swap.id === id ? { ...swap, accepted: !swap.accepted } : swap,
    ),
  };
}

export function projectPlannerProposal(
  state: PlannerState,
  proposal: ChatProposal,
  plan: Plan = demoPlan,
): ProjectedScenario {
  const projected = applyPlannerProposal(state, proposal, plan);
  const before = materializePlan(state, plan);
  const after = materializePlan(projected, plan);
  const originalPeak = outdoorMinutesDuringPeak(plan.activities);
  const beforePeak = outdoorMinutesDuringPeak(before);
  const afterPeak = outdoorMinutesDuringPeak(after);
  return {
    beforeTimeline: before,
    afterTimeline: after,
    beforeReceipt: {
      outdoorPeakMinutes: beforePeak,
      minutesReduced: Math.max(0, originalPeak - beforePeak),
      scooterTripsAvoided: separateTripsAvoided(state.swaps),
    },
    afterReceipt: {
      outdoorPeakMinutes: afterPeak,
      minutesReduced: Math.max(0, originalPeak - afterPeak),
      scooterTripsAvoided: separateTripsAvoided(projected.swaps),
    },
  };
}

export function applyPlannerProposal(
  state: PlannerState,
  proposal: ChatProposal,
  plan: Plan = demoPlan,
): PlannerState {
  const activityById = new Map(plan.activities.map((activity) => [activity.id, activity]));
  const next: PlannerState = {
    swaps: state.swaps.map((swap) => {
      const update = proposal.swapUpdates.find((item) => item.id === swap.id);
      if (!update) return swap;
      if (
        update.id === "milk" &&
        update.accepted &&
        !(
          (proposal.confirmations?.shopOpen ?? state.confirmations.shopOpen) &&
          (proposal.confirmations?.onRoute ?? state.confirmations.onRoute) &&
          (proposal.confirmations?.scooterAvailable ?? state.confirmations.scooterAvailable)
        )
      ) {
        throw new Error("Cannot accept the milk stop without confirming its assumptions.");
      }
      return { ...swap, accepted: update.accepted };
    }),
    edits: { ...state.edits },
    confirmations: { ...state.confirmations, ...proposal.confirmations },
  };

  for (const update of proposal.updates) {
    const activity = activityById.get(update.id);
    if (!activity) throw new Error(`Proposal references unknown activity ${update.id}.`);
    if (
      activity.fixed &&
      (update.start !== undefined || update.durationMin !== undefined)
    ) {
      throw new Error(`Proposal cannot change locked activity ${update.id}.`);
    }
    next.edits[update.id] = { ...next.edits[update.id], ...update };
  }

  for (const id of proposal.removeActivityIds) {
    const activity = activityById.get(id);
    if (!activity) throw new Error(`Proposal references unknown activity ${id}.`);
    if (activity.fixed) throw new Error(`Proposal cannot remove locked activity ${id}.`);
    next.edits[id] = { ...next.edits[id], removed: true };
  }
  return next;
}

export function restorePlannerState(snapshot: PlannerState): PlannerState {
  return {
    swaps: snapshot.swaps.map((swap) => ({ ...swap })),
    edits: Object.fromEntries(
      Object.entries(snapshot.edits).map(([id, edit]) => [id, { ...edit }]),
    ),
    confirmations: { ...snapshot.confirmations },
  };
}

export function materializePlan(state: PlannerState, plan: Plan = demoPlan) {
  return applySwaps(plan, state.swaps)
    .map((activity) => ({ ...activity, ...state.edits[activity.id] }))
    .filter((activity) => !activity.removed);
}

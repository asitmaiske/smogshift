import assert from "node:assert/strict";
import test from "node:test";
import { isPresetTwist, scriptedTwist } from "../src/demoTwists.mjs";
import {
  applyPlannerProposal,
  initialPlannerState,
  materializePlan,
  restorePlannerState,
  togglePlannerSwap,
} from "../node_modules/.cache/smogshift-tests/plannerState.js";
import {
  outdoorMinutesDuringPeak,
  separateTripsAvoided,
  scooterTripAvoidanceText,
} from "../node_modules/.cache/smogshift-tests/planner.js";
import {
  delhiDemoDurations,
  isWithinDetourLimit,
} from "../node_modules/.cache/smogshift-tests/routes.js";

function milkConfirmedState() {
  const initial = initialPlannerState();
  const confirmed = {
    ...initial,
    confirmations: {
      shopOpen: true,
      onRoute: true,
      scooterAvailable: true,
    },
  };
  return togglePlannerSwap(confirmed, "milk");
}

test("accepting the confirmed milk stop shows one scooter trip avoided", () => {
  const state = milkConfirmedState();

  assert.equal(separateTripsAvoided(state.swaps), 1);
  assert.equal(scooterTripAvoidanceText(separateTripsAvoided(state.swaps)), "1 separate scooter trip avoided if you follow this plan.");
  assert.equal(materializePlan(state).find((activity) => activity.id === "milk-stop")?.start, "14:30");
});

test("the key-free milk-closed twist removes the stop and keeps pickup locked", () => {
  const state = milkConfirmedState();
  const context = {
    timeline: materializePlan(state),
    confirmations: state.confirmations,
  };

  assert.equal(isPresetTwist("The milk shop is closed"), true);
  const twist = scriptedTwist("The milk shop is closed", context);
  assert.match(twist.reply, /Demo Mode/);
  assert.match(twist.reply, /Do you need milk tonight, or can it wait until tomorrow’s grocery trip\?/);

  const applied = applyPlannerProposal(state, twist.proposal);
  assert.equal(separateTripsAvoided(applied.swaps), 0);
  assert.equal(materializePlan(applied).some((activity) => activity.id === "milk-stop"), false);
  const pickup = materializePlan(applied).find((activity) => activity.id === "school-pickup");
  assert.equal(pickup?.start, "14:00");
  assert.equal(pickup?.fixed, true);
});

test("undo restores the accepted milk stop and its calculated receipt", () => {
  const previous = milkConfirmedState();
  const twist = scriptedTwist("The milk shop is closed", {
    timeline: materializePlan(previous),
    confirmations: previous.confirmations,
  });
  const applied = applyPlannerProposal(previous, twist.proposal);
  const restored = restorePlannerState(previous);

  assert.equal(separateTripsAvoided(applied.swaps), 0);
  assert.equal(separateTripsAvoided(restored.swaps), 1);
  assert.equal(materializePlan(restored).some((activity) => activity.id === "milk-stop"), true);
  assert.equal(
    outdoorMinutesDuringPeak(materializePlan(restored)),
    outdoorMinutesDuringPeak(materializePlan(previous)),
  );
});

test("Delhi route detour is excluded at 3 minutes and eligible at 5", () => {
  const extraMinutes = delhiDemoDurations.lowerAqiRouteMin - delhiDemoDurations.baselineMin;

  assert.equal(extraMinutes, 4);
  assert.equal(isWithinDetourLimit(
    delhiDemoDurations.lowerAqiRouteMin,
    delhiDemoDurations.baselineMin,
    3,
  ), false);
  assert.equal(isWithinDetourLimit(
    delhiDemoDurations.lowerAqiRouteMin,
    delhiDemoDurations.baselineMin,
    5,
  ), true);
});

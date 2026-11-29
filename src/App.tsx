import { useEffect, useMemo, useState } from "react";
import AirQualityPanel, { type AirQualityContext } from "./AirQualityPanel";
import AskSmogShift from "./AskSmogShift";
import RouteComparison from "./RouteComparison";
import type {
  ChatContext,
  ChatProposal,
  MilkConfirmations,
  ProjectedScenario,
} from "./chat";
import type { SharedLocation, TemperatureResult } from "./routes";
import {
  applySwaps,
  communityEstimate,
  demoAqiHourly,
  demoPlan,
  formatTime,
  highestAqiWindows,
  makeDemoPlan,
  outdoorMinutesDuringPeak,
  separateTripsAvoided,
  type Activity,
  type Plan,
  type Swap,
} from "./planner";

const initialPrompt =
  "School drop-off is fixed at 8 AM, I have a fixed 2 PM pickup, Grandma walks at 7, and I need groceries and milk. We have one scooter and no air purifier.";

type SuggestedEdits = Record<string, Partial<Activity> & { removed?: boolean }>;

type AppliedSnapshot = {
  swaps: Swap[];
  edits: SuggestedEdits;
  confirmations: MilkConfirmations;
};

type ReceiptHighlight = "outdoor" | "trips";

function aqiCategory(value: number) {
  if (value <= 50) return { label: "Good", tone: "good" };
  if (value <= 100) return { label: "Moderate", tone: "moderate" };
  if (value <= 150) return { label: "Unhealthy for sensitive groups", tone: "elevated" };
  if (value <= 200) return { label: "Unhealthy", tone: "unhealthy" };
  if (value <= 300) return { label: "Very unhealthy", tone: "very-unhealthy" };
  return { label: "Hazardous", tone: "hazardous" };
}

function App() {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [plan, setPlan] = useState<Plan>(demoPlan);
  const [swaps, setSwaps] = useState<Swap[]>(demoPlan.swaps);
  const [suggestedEdits, setSuggestedEdits] = useState<SuggestedEdits>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Demo planner ready");
  const [households, setHouseholds] = useState(10);
  const [startLocation, setStartLocation] = useState<SharedLocation | null>(null);
  const [demoModeKey, setDemoModeKey] = useState(0);
  const [temperature, setTemperature] = useState<TemperatureResult>({
    status: "available",
    mode: "demo",
    city: "Delhi",
    celsius: 16,
    source: "SmogShift demo data",
    updatedAt: "Demo sample · not a live update",
  });
  const [airQuality, setAirQuality] = useState<AirQualityContext>({
    status: "available",
    mode: "demo",
    city: "Delhi",
    value: 260,
    scale: "Illustrative AQI · US EPA-style scale",
    station: "Central Delhi · demo station",
    readingTime: "Demo sample · not a live timestamp",
    source: "SmogShift demo data",
  });
  const [milkConfirmations, setMilkConfirmations] = useState<MilkConfirmations>({
    shopOpen: false,
    onRoute: false,
    scooterAvailable: true,
  });
  const [pickupTime, setPickupTime] = useState("14:00");
  const [transportMode, setTransportMode] = useState("one-scooter");
  const [householdBudget, setHouseholdBudget] = useState("no-extra-spend");
  const [purifierAvailability, setPurifierAvailability] = useState("none");
  const [askOpen, setAskOpen] = useState(false);
  const [highlightedActivityIds, setHighlightedActivityIds] = useState<string[]>([]);
  const [atRiskActivityIds, setAtRiskActivityIds] = useState<string[]>([]);
  const [receiptHighlights, setReceiptHighlights] = useState<ReceiptHighlight[]>([]);
  const [undoSnapshot, setUndoSnapshot] = useState<AppliedSnapshot | null>(null);

  const original = useMemo(() => plan.activities, [plan]);
  const suggested = useMemo(
    () =>
      applySwaps(plan, swaps).map((activity) => ({
        ...activity,
        ...suggestedEdits[activity.id],
      })).filter((activity) => !activity.removed),
    [plan, swaps, suggestedEdits],
  );
  const originalPeak = outdoorMinutesDuringPeak(original);
  const suggestedPeak = outdoorMinutesDuringPeak(suggested);
  const minutesReduced = Math.max(0, originalPeak - suggestedPeak);
  const tripsAvoided = separateTripsAvoided(swaps);
  const community = communityEstimate(households);
  const peakWindows = highestAqiWindows();
  const peakLabel = peakWindows
    .map((window) => `${formatTime(`${String(Math.floor(window.start / 60)).padStart(2, "0")}:00`).replace(":00", "")}–${formatTime(`${String(Math.floor(window.end / 60) % 24).padStart(2, "0")}:00`).replace(":00", "")}`)
    .join(", ");
  const peakAqi = Math.max(...demoAqiHourly.map((entry) => entry.aqi));
  const lowestDemoAqi = Math.min(...demoAqiHourly.map((entry) => entry.aqi));
  const currentAqiCategory = airQuality.value === undefined
    ? null
    : aqiCategory(airQuality.value);
  const indoorSuggestion = purifierAvailability === "available"
    ? {
        title: "Use your air purifier",
        detail: "Run the purifier in the room your family uses most and follow its filter instructions.",
        basis: "Existing equipment",
      }
    : householdBudget === "some-flexibility"
      ? {
          title: "Keep dust from lifting",
          detail: "A damp cloth can trap settled dust; avoid dry sweeping. Skip incense smoke indoors.",
          basis: "No purifier needed",
        }
      : {
          title: "Skip indoor incense today",
          detail: "Incense adds particles indoors. Use your kitchen exhaust while cooking if available.",
          basis: "No-cost action",
        };
  const currentReceipt = {
    outdoorPeakMinutes: suggestedPeak,
    minutesReduced,
    scooterTripsAvoided: tripsAvoided,
  };
  const chatContext: ChatContext = {
    city: airQuality.city,
    aqi: airQuality,
    timeline: suggested,
    lockedCommitments: suggested
      .filter((activity) => activity.fixed)
      .map(({ id, title, start }) => ({ id, title, start })),
    acceptedSwaps: swaps.filter((swap) => swap.accepted).map((swap) => swap.id),
    receipt: currentReceipt,
    confirmations: milkConfirmations,
  };

  useEffect(() => {
    if (!highlightedActivityIds.length && !atRiskActivityIds.length && !receiptHighlights.length) return;
    const timeout = window.setTimeout(() => {
      setHighlightedActivityIds([]);
      setAtRiskActivityIds([]);
      setReceiptHighlights([]);
    }, 2400);
    return () => window.clearTimeout(timeout);
  }, [highlightedActivityIds, atRiskActivityIds, receiptHighlights]);

  function resetTwistState() {
    setUndoSnapshot(null);
    setHighlightedActivityIds([]);
    setAtRiskActivityIds([]);
    setReceiptHighlights([]);
    setMilkConfirmations({ shopOpen: false, onRoute: false, scooterAvailable: true });
  }

  function loadDelhiDemo() {
    setPrompt(initialPrompt);
    setPlan(demoPlan);
    setSwaps(demoPlan.swaps.map((swap) => ({ ...swap })));
    setSuggestedEdits({});
    setPickupTime("14:00");
    setTransportMode("one-scooter");
    setHouseholdBudget("no-extra-spend");
    setPurifierAvailability("none");
    setStartLocation(null);
    setDemoModeKey((current) => current + 1);
    resetTwistState();
    setNotice("Delhi demo routine loaded");
  }

  function changePickupTime(value: string) {
    setPickupTime(value);
    setPlan((current) => ({
      ...current,
      activities: current.activities.map((activity) =>
        activity.id === "school-pickup" ? { ...activity, start: value } : activity,
      ),
    }));
  }

  async function generatePlan() {
    setBusy(true);
    setNotice("Reading your routine…");
    const fallback = makeDemoPlan(prompt);
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: prompt }),
      });
      if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errorBody.error ?? `Planner service returned ${response.status}`);
      }
      const result = (await response.json()) as { plan?: Plan; source?: string; message?: string };
      if (result.source === "demo") {
        setPlan(fallback);
        setSwaps(fallback.swaps);
        setSuggestedEdits({});
        resetTwistState();
        setNotice(`Demo planner · ${result.message ?? "local demo parser active"}`);
        return;
      }
      if (!result.plan || !Array.isArray(result.plan.activities) || !Array.isArray(result.plan.swaps)) {
        throw new Error("Planner service returned an invalid plan");
      }
      const nextPlan: Plan = {
        ...result.plan,
        source: result.source === "gemini" ? "gemini" : "demo",
      };
      setPlan(nextPlan);
      setSwaps(nextPlan.swaps);
      setSuggestedEdits({});
      resetTwistState();
      setNotice(
        nextPlan.source === "gemini"
          ? "Gemini interpreted your routine"
          : "Demo planner · add a Gemini key to enable GenAI",
      );
    } catch (error) {
      setPlan(fallback);
      setSwaps(fallback.swaps);
      setSuggestedEdits({});
      resetTwistState();
      const errorMessage = error instanceof Error ? error.message : "API unavailable";
      const explanation = errorMessage.includes("502")
        ? "API server is not running; start npm run dev:api for Gemini"
        : errorMessage.includes("not configured")
          ? "Gemini key not configured; using the local demo planner"
          : errorMessage;
      setNotice(`Demo planner · ${explanation}`);
    } finally {
      setBusy(false);
    }
  }

  function toggleSwap(id: Swap["id"]) {
    if (
      id === "milk" &&
      (!milkConfirmations.shopOpen ||
        !milkConfirmations.onRoute ||
        !milkConfirmations.scooterAvailable)
    ) {
      return;
    }
    setSwaps((current) =>
      current.map((swap) => (swap.id === id ? { ...swap, accepted: !swap.accepted } : swap)),
    );
  }

  function updateMilkConfirmation(key: keyof MilkConfirmations, value: boolean) {
    setMilkConfirmations((current) => ({ ...current, [key]: value }));
    if (!value) {
      setSwaps((current) =>
        current.map((swap) =>
          swap.id === "milk" ? { ...swap, accepted: false } : swap,
        ),
      );
    }
  }

  function editActivity(
    list: "original" | "suggested",
    activityId: string,
    changes: Partial<Pick<Activity, "start" | "durationMin">>,
  ) {
    if (list === "original") {
      setPlan((current) => ({
        ...current,
        activities: current.activities.map((activity) =>
          activity.id === activityId && !activity.fixed
            ? { ...activity, ...changes }
            : activity,
        ),
      }));
      return;
    }
    if (activityId === "grandma-walk" && changes.durationMin !== undefined) {
      setSuggestedEdits((current) => ({
        ...current,
        [activityId]: { ...current[activityId], durationMin: changes.durationMin },
      }));
      return;
    }
    setSuggestedEdits((current) => ({
      ...current,
      [activityId]: { ...current[activityId], ...changes },
    }));
  }

  function projectProposal(proposal: ChatProposal): ProjectedScenario {
    const projectedSwaps = swaps.map((swap) => {
      const update = proposal.swapUpdates.find((item) => item.id === swap.id);
      return update ? { ...swap, accepted: update.accepted } : swap;
    });
    const projectedEdits = { ...suggestedEdits };
    for (const update of proposal.updates) {
      projectedEdits[update.id] = { ...projectedEdits[update.id], ...update };
    }
    for (const id of proposal.removeActivityIds) {
      projectedEdits[id] = { ...projectedEdits[id], removed: true };
    }
    const afterTimeline = applySwaps(plan, projectedSwaps)
      .map((activity) => ({ ...activity, ...projectedEdits[activity.id] }))
      .filter((activity) => !activity.removed);
    const afterPeak = outdoorMinutesDuringPeak(afterTimeline);
    return {
      beforeTimeline: suggested,
      afterTimeline,
      beforeReceipt: currentReceipt,
      afterReceipt: {
        outdoorPeakMinutes: afterPeak,
        minutesReduced: Math.max(0, originalPeak - afterPeak),
        scooterTripsAvoided: separateTripsAvoided(projectedSwaps),
      },
    };
  }

  function applyChatProposal(proposal: ChatProposal) {
    const projected = projectProposal(proposal);
    setReceiptHighlights([
      ...(projected.beforeReceipt.outdoorPeakMinutes !== projected.afterReceipt.outdoorPeakMinutes
        ? ["outdoor" as const]
        : []),
      ...(projected.beforeReceipt.scooterTripsAvoided !== projected.afterReceipt.scooterTripsAvoided
        ? ["trips" as const]
        : []),
    ]);
    setUndoSnapshot({ swaps, edits: suggestedEdits, confirmations: milkConfirmations });
    setSwaps((current) =>
      current.map((swap) => {
        const update = proposal.swapUpdates.find((item) => item.id === swap.id);
        return update ? { ...swap, accepted: update.accepted } : swap;
      }),
    );
    setSuggestedEdits((current) => {
      const next = { ...current };
      for (const update of proposal.updates) {
        next[update.id] = { ...next[update.id], ...update };
      }
      for (const id of proposal.removeActivityIds) {
        next[id] = { ...next[id], removed: true };
      }
      return next;
    });
    if (proposal.confirmations) {
      setMilkConfirmations((current) => ({ ...current, ...proposal.confirmations }));
    }
    setHighlightedActivityIds(proposal.highlightedIds);
    setAtRiskActivityIds(proposal.atRiskIds);
  }

  function undoChatProposal() {
    if (!undoSnapshot) return;
    setSwaps(undoSnapshot.swaps);
    setSuggestedEdits(undoSnapshot.edits);
    setMilkConfirmations(undoSnapshot.confirmations);
    setUndoSnapshot(null);
    setHighlightedActivityIds([]);
    setAtRiskActivityIds([]);
    setReceiptHighlights([]);
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#overview" aria-label="SmogShift home">
          <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
          <span>smogshift</span>
        </a>
        <nav className="primary-nav" aria-label="Main navigation">
          <a href="#overview">Overview</a>
          <a href="#day-planner">Day Planner</a>
          <a href="#routes">Routes</a>
          <a href="#community">Community</a>
        </nav>
        <div className="topbar-right">
          <div className="header-conditions" aria-label="Selected location conditions">
            <span className="header-location">{airQuality.city}</span>
            {currentAqiCategory && airQuality.value !== undefined ? (
              <span className={`header-aqi ${currentAqiCategory.tone}`}>
                AQI {airQuality.value} · {currentAqiCategory.label}
              </span>
            ) : (
              <span className="header-aqi unavailable">AQI unavailable</span>
            )}
            {temperature.status === "available" && (
              <span className="header-temperature">{temperature.celsius.toFixed(1)}°C</span>
            )}
            {airQuality.mode === "demo" && <span className="header-demo-tag">DEMO</span>}
          </div>
        </div>
      </header>

      <main className="dashboard-main">
        <section id="overview" className="overview-section" aria-labelledby="overview-title">
          <div className="overview-heading">
            <div>
              <div className="eyebrow">WINTER AIR · FAMILY PLANNING</div>
              <h1 id="overview-title">Air quality overview</h1>
              <p>See local conditions, then make the day work around your household.</p>
            </div>
            {airQuality.mode === "demo" && <span className="demo-badge">● Demo data</span>}
          </div>

          <AirQualityPanel
            onResultChange={setAirQuality}
            onTemperatureChange={setTemperature}
            onLocationSelected={setStartLocation}
            demoModeKey={demoModeKey}
            onLoadDemo={loadDelhiDemo}
          />

          <section className="hourly-aqi-card" aria-labelledby="hourly-aqi-title">
            <div className="hourly-heading">
              <div>
                <div className="eyebrow">DEMO · SAMPLE VALUES</div>
                <h2 id="hourly-aqi-title">Hourly AQI</h2>
              </div>
              <span>Illustrative sample · not a live forecast</span>
            </div>
            <div className="hourly-strip">
              {demoAqiHourly.map((entry) => {
                const category = aqiCategory(entry.aqi);
                const isLower = entry.aqi === lowestDemoAqi;
                return (
                  <article className={`hourly-aqi-item ${isLower ? "lower-period" : ""}`} key={entry.hour}>
                    <span className="hourly-time">{formatTime(`${String(entry.hour).padStart(2, "0")}:00`).replace(":00", "")}</span>
                    <strong>{entry.aqi}</strong>
                    <span className={`aqi-category-pill ${category.tone}`}>{category.label}</span>
                    {isLower && <span className="lower-period-label">Lower AQI in this period</span>}
                  </article>
                );
              })}
            </div>
            <p className="hourly-note">The lower value is only relative to this sample period. AQI remains elevated; no hour is presented as clean air.</p>
          </section>
        </section>

        <section id="day-planner" className="day-planner-section" aria-labelledby="day-planner-title">
          <div className="section-title-row planner-section-heading">
            <div>
              <div className="eyebrow">MAKE A PLAN THAT FITS</div>
              <h2 id="day-planner-title">Day Planner</h2>
            </div>
            <span className="edit-hint">Fixed commitments stay locked</span>
          </div>

          <section className="planner-card" aria-label="Describe your routine">
            <div className="planner-heading">
              <div className="section-icon">✳</div>
              <div>
                <h2>Your day, in your words</h2>
                <p>Tell us what is fixed and what can move.</p>
              </div>
              <span className="ai-badge"><span /> WHAT-IF PLANNER</span>
            </div>
            <label className="sr-only" htmlFor="routine-input">Describe your family routine</label>
            <textarea
              id="routine-input"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={2}
            />
            <div className="planner-footer">
              <span className="privacy-note"><span className="lock-icon">⌑</span> {plan.source === "gemini" ? "Routine is sent to Gemini through your local API server." : "Routine stays on this device in demo mode."}</span>
              <button className="primary-button" onClick={generatePlan} disabled={busy || !prompt.trim()}>
                {busy ? "Planning…" : "Plan my day"} <span aria-hidden="true">↗</span>
              </button>
            </div>
            <div className={`planner-status ${plan.source === "gemini" ? "is-live" : ""}`} role="status">
              <span className="status-dot" /> {notice}
              <span className="status-separator">·</span>
              <span className="fixed-note">School drop-off stays fixed</span>
            </div>
          </section>

          <section className="household-settings" aria-labelledby="household-settings-title">
            <div className="settings-heading">
              <div>
                <div className="eyebrow">TAILOR THE SUGGESTIONS</div>
                <h3 id="household-settings-title">Household settings</h3>
              </div>
              <span>Used to keep your plan practical</span>
            </div>
            <div className="settings-grid">
              <label>
                <span>School pickup</span>
                <input type="time" value={pickupTime} onChange={(event) => changePickupTime(event.target.value)} />
              </label>
              <label>
                <span>Transport</span>
                <select
                  value={transportMode}
                  onChange={(event) => {
                    const nextMode = event.target.value;
                    setTransportMode(nextMode);
                    updateMilkConfirmation("scooterAvailable", nextMode !== "public-transit");
                  }}
                >
                  <option value="one-scooter">One scooter</option>
                  <option value="two-scooters">Two scooters</option>
                  <option value="public-transit">Public transport / walking</option>
                </select>
              </label>
              <label>
                <span>Budget for changes</span>
                <select value={householdBudget} onChange={(event) => setHouseholdBudget(event.target.value)}>
                  <option value="no-extra-spend">No extra spend</option>
                  <option value="some-flexibility">Some flexibility</option>
                </select>
              </label>
              <label>
                <span>Air purifier</span>
                <select value={purifierAvailability} onChange={(event) => setPurifierAvailability(event.target.value)}>
                  <option value="none">No purifier</option>
                  <option value="available">Available</option>
                </select>
              </label>
            </div>
            <p className="settings-note">Pickup time stays locked in the timeline. Transport controls scooter assumptions; indoor guidance only uses equipment you have.</p>
          </section>

          <section className="day-section" aria-labelledby="day-section-title">
            <div className="section-title-row">
              <div>
                <div className="eyebrow">YOUR DAY · SIDE BY SIDE</div>
                <h2 id="day-section-title">Original Day <span>↔</span> Suggested Day</h2>
              </div>
              <span className="edit-hint">Times and durations editable</span>
            </div>
            <div className="day-grid">
              <ScheduleColumn
                title="Original Day"
                caption="Your routine · durations estimated"
                activities={original}
                swaps={[]}
                mode="original"
                onEdit={editActivity}
                onToggleSwap={toggleSwap}
                highlightedIds={[]}
                atRiskIds={[]}
                confirmations={milkConfirmations}
                onConfirm={updateMilkConfirmation}
              />
              <ScheduleColumn
                title="Suggested Day"
                caption="Review each proposed change"
                activities={suggested}
                swaps={swaps}
                mode="suggested"
                onEdit={editActivity}
                onToggleSwap={toggleSwap}
                highlightedIds={highlightedActivityIds}
                atRiskIds={atRiskActivityIds}
                confirmations={milkConfirmations}
                onConfirm={updateMilkConfirmation}
              />
            </div>
          </section>
        </section>

        <section id="impact-receipt" className="impact-section" aria-labelledby="impact-title">
          <div className="impact-heading">
            <div>
              <div className="eyebrow">CALCULATED FROM YOUR TIMELINE</div>
              <h2 id="impact-title">Impact Receipt</h2>
            </div>
            <span className="data-source"><span className="status-dot" /> Demo AQI · peak {peakLabel} · {peakAqi}</span>
          </div>
          <div className="impact-grid">
            <article className={`impact-card exposure-card ${receiptHighlights.includes("outdoor") ? "receipt-pulse" : ""}`}>
              <div className="impact-icon lavender">◷</div>
              <div className="impact-label">SCHEDULED OUTDOOR TIME</div>
              <div className="impact-number" aria-live="polite">{minutesReduced}<span> min</span></div>
              <p>fewer scheduled during the demo’s highest-AQI period</p>
              <div className="comparison-line"><span>{originalPeak} min original</span><i /><b>{suggestedPeak} min suggested</b></div>
            </article>
            <article className={`impact-card travel-card ${receiptHighlights.includes("trips") ? "receipt-pulse" : ""}`}>
              <div className="impact-icon mint">↗</div>
              <div className="impact-label">SCOOTER TRIPS</div>
              <div className="impact-number" aria-live="polite">{tripsAvoided}<span> avoided</span></div>
              <p>{tripsAvoided === 1
                ? "1 separate scooter trip avoided if you follow this plan."
                : `${tripsAvoided} separate scooter trips avoided with the current plan.`}</p>
              <div className="comparison-line"><span>Trip count only</span><i /><b>No emissions estimate</b></div>
            </article>
            <article className="impact-card home-card">
              <div className="impact-icon peach">⌂</div>
              <div className="impact-label">AT HOME · {purifierAvailability === "available" ? "PURIFIER AVAILABLE" : "NO PURIFIER"}</div>
              <div className="home-tip">{indoorSuggestion.title}</div>
              <p>{indoorSuggestion.detail}</p>
              <div className="comparison-line"><span>Based on your setup</span><i /><b>{indoorSuggestion.basis}</b></div>
            </article>
          </div>
          <p className="calculation-note">Outdoor minutes are counted from scheduled activities overlapping {peakLabel} in this sample dataset. This is a planning calculation, not a health-risk score.</p>
        </section>

        <section id="routes" className="dashboard-section" aria-label="Route comparison">
          <RouteComparison sharedLocation={startLocation} onLoadDemo={loadDelhiDemo} />
        </section>

        <section id="community" className="community-card" aria-labelledby="community-title">
          <div className="community-copy">
            <div className="community-kicker"><span>✳</span> FOR YOUR SCHOOL OR SOCIETY</div>
            <h2 id="community-title">Try it together.</h2>
            <p>Preview shared school rides for 5, 10, or 20 households. No sign-ups, just a what-if.</p>
            <div className="community-disclaimer"><span>ⓘ</span> Hypothetical demo. No households are participating.</div>
          </div>
          <div className="community-tool">
            <label htmlFor="household-count">Households joining in</label>
            <div className="count-options" id="household-count">
              {[5, 10, 20].map((count) => (
                <button
                  key={count}
                  className={households === count ? "count-option active" : "count-option"}
                  onClick={() => setHouseholds(count)}
                  aria-pressed={households === count}
                >
                  {count}
                </button>
              ))}
            </div>
            <div className="community-result">
              <div><strong>{community.tripsAvoided}</strong><span>school trips avoided</span></div>
              <div className="result-divider" />
              <div><strong>{community.sharedVehicles}</strong><span>shared rides assumed</span></div>
            </div>
            <p className="assumptions">Assumes 2 households per ride, all households start with one school trip, and perfect matching. Counts one-way trips; no emissions estimate.</p>
          </div>
        </section>

        <footer className="page-footer">
          <a className="brand footer-brand" href="#overview"><span className="brand-mark"><span /><span /><span /></span><span>smogshift</span></a>
          <span>Made for real-life days. Not a substitute for official AQI or health guidance.</span>
          <span className="footer-demo">DEMO · INDIA</span>
        </footer>
      </main>
      <div className={`assistant-dock ${askOpen ? "is-open" : ""}`}>
        <div
          className={`floating-chat-panel ${askOpen ? "visible" : ""}`}
          aria-hidden={!askOpen}
        >
          <AskSmogShift
            key={demoModeKey}
            context={chatContext}
            projectProposal={projectProposal}
            onApply={applyChatProposal}
            onUndo={undoChatProposal}
            canUndo={Boolean(undoSnapshot)}
            onClose={() => setAskOpen(false)}
            onPreview={(highlighted, atRisk) => {
              setHighlightedActivityIds(highlighted);
              setAtRiskActivityIds(atRisk);
            }}
            onClearPreview={() => {
              setHighlightedActivityIds([]);
              setAtRiskActivityIds([]);
            }}
          />
        </div>
        <button
          type="button"
          className="assistant-launcher"
          onClick={() => setAskOpen((current) => !current)}
          aria-label={askOpen ? "Close Ask SmogShift" : "Open Ask SmogShift"}
          aria-expanded={askOpen}
          aria-controls="ask-panel"
        >
          <span className="assistant-launcher-icon" aria-hidden="true">{askOpen ? "×" : "✳"}</span>
          <span>{askOpen ? "Close chat" : "Ask SmogShift"}</span>
        </button>
      </div>
    </div>
  );
}

type ScheduleColumnProps = {
  title: string;
  caption: string;
  activities: Activity[];
  swaps: Swap[];
  mode: "original" | "suggested";
  onEdit: (
    list: "original" | "suggested",
    activityId: string,
    changes: Partial<Pick<Activity, "start" | "durationMin">>,
  ) => void;
  onToggleSwap: (id: Swap["id"]) => void;
  highlightedIds: string[];
  atRiskIds: string[];
  confirmations: MilkConfirmations;
  onConfirm: (key: keyof MilkConfirmations, value: boolean) => void;
};

function ScheduleColumn({
  title,
  caption,
  activities,
  swaps,
  mode,
  onEdit,
  onToggleSwap,
  highlightedIds,
  atRiskIds,
  confirmations,
  onConfirm,
}: ScheduleColumnProps) {
  const suggested = mode === "suggested";
  return (
    <article className={`schedule-panel ${suggested ? "suggested-panel" : ""}`}>
      <div className="schedule-header">
        <div className={`schedule-bullet ${suggested ? "green-bullet" : ""}`} />
        <div><h3>{title}</h3><span>{caption}</span></div>
        {suggested && <span className="suggested-label">SMOGSHIFT</span>}
      </div>
      <div className="schedule-list">
        {activities.map((activity) => (
          <div
            className={[
              "activity-row",
              activity.kind === "indoor" ? "indoor-row" : "",
              highlightedIds.includes(activity.id) ? "twist-highlight" : "",
              atRiskIds.includes(activity.id) ? "twist-at-risk" : "",
            ].filter(Boolean).join(" ")}
            key={activity.id}
          >
            <div className="activity-time">
              <label className="sr-only" htmlFor={`${mode}-${activity.id}-time`}>{activity.title} start time</label>
              <input
                id={`${mode}-${activity.id}-time`}
                type="time"
                value={activity.start}
                disabled={activity.fixed}
                onChange={(event) => onEdit(mode, activity.id, { start: event.target.value })}
              />
            </div>
            <div className="timeline-rail"><span className={`activity-dot ${activity.outdoor ? "outdoor-dot" : "indoor-dot"}`} /></div>
            <div className="activity-details">
              <div className="activity-title">{activity.title}{activity.fixed && <span className="fixed-lock">LOCKED</span>}</div>
              <div className="activity-subtitle">{activity.note ?? (activity.outdoor ? "Outdoors" : "Indoors")}</div>
            </div>
            <label className="duration-edit">
              <span className="sr-only">{activity.title} duration in minutes</span>
              <input
                type="number"
                min={5}
                max={180}
                value={activity.durationMin}
                disabled={activity.fixed}
                onChange={(event) =>
                  onEdit(mode, activity.id, { durationMin: Number(event.target.value) || 5 })
                }
              />
              <span>min</span>
            </label>
          </div>
        ))}
      </div>
      <div className="swap-list">
        {suggested && swaps.map((swap) => (
          <SwapControl
            key={swap.id}
            swap={swap}
            onToggle={() => onToggleSwap(swap.id)}
            confirmations={confirmations}
            onConfirm={onConfirm}
          />
        ))}
        {!suggested && <div className="original-footnote"><span>↳</span> Flexible activities can move around your fixed plans.</div>}
      </div>
    </article>
  );
}

function SwapControl({
  swap,
  onToggle,
  confirmations,
  onConfirm,
}: {
  swap: Swap;
  onToggle: () => void;
  confirmations: MilkConfirmations;
  onConfirm: (key: keyof MilkConfirmations, value: boolean) => void;
}) {
  const milkReady =
    swap.id !== "milk" ||
    (confirmations.shopOpen && confirmations.onRoute && confirmations.scooterAvailable);
  return (
    <div className="swap-row">
      <div className={`swap-check ${swap.accepted ? "checked" : ""}`}>{swap.accepted ? "✓" : "↗"}</div>
      <div className="swap-copy">
        <strong>{swap.title}</strong>
        <p>{swap.reason}</p>
        {swap.id === "milk" && (
          <div className="milk-confirmations" aria-label="Confirm milk stop assumptions">
            <label>
              <input
                type="checkbox"
                checked={confirmations.shopOpen}
                onChange={(event) => onConfirm("shopOpen", event.target.checked)}
              />
              Shop open
            </label>
            <label>
              <input
                type="checkbox"
                checked={confirmations.onRoute}
                onChange={(event) => onConfirm("onRoute", event.target.checked)}
              />
              On pickup route
            </label>
          </div>
        )}
      </div>
      <button className="text-button" onClick={onToggle} disabled={!milkReady}>
        {swap.accepted ? "Undo" : "Accept"}
      </button>
    </div>
  );
}

export default App;
